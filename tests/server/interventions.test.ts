import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

test('interventies van melding tot sluiting', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const { operator, db } = { operator: s.operator, db: app.db };
  const one = async (id: number) => (await s.interventions()).find((i) => i.id === id);
  const teamStatus = async (id: number) => Number((await s.teams()).find((x) => x.id === id).current_status_id);
  const setStatus = (id: number, team: number, status_id: number, body = {}) => operator.patch(`/api/interventions/${id}/teams/${team}`, { status_id, ...body });
  const free = async (...teams: number[]) => {
    for (const i of await s.interventions()) {
      for (const x of i.teams) if (!i.closed_at && teams.includes(x.id)) await operator.ok('DELETE', `/api/interventions/${i.id}/teams/${x.id}`, {});
    }
  };

  await t.test('aanmaken: enkel een titel is verplicht, urgentie mag later', async () => {
    assert.equal((await operator.post(`${s.event}/interventions`, { title: ' ' })).status, 400);
    assert.equal((await operator.post(`${s.event}/interventions`, { title: 'X', urgency: 'T9' })).status, 400);
    const first = await one(await s.intervention('  Wespensteek  '));
    const second = await one(await s.intervention('Snijwonde', { urgency: 'T2' }));
    assert.equal(first.title, 'Wespensteek');
    assert.equal(first.urgency, null);
    assert.equal(first.closed_at, null);
    assert.equal(second.urgency, 'T2');
    assert.equal(second.intervention_number, first.intervention_number + 1);
  });

  await t.test('de gekozen beginstatus geldt voor alle ploegen', async () => {
    const id = await s.intervention('Met ploegen', { status_id: s.status.arrived, team_ids: [s.alfa, s.bravo] });
    assert.deepEqual((await one(id)).teams.map((x: any) => Number(x.status_id)), [s.status.arrived, s.status.arrived]);
    assert.equal(await teamStatus(s.alfa), s.status.arrived);
    await free(s.alfa, s.bravo);
  });

  await t.test('een ploeg die bezig of niet ingezet is, kan niet gestuurd worden', async () => {
    const busy = await s.intervention('Eerste', { team_ids: [s.alfa] });
    const next = await s.intervention('Tweede');
    const add = (team: number, id = next) => operator.patch(`/api/interventions/${id}`, { add_team_ids: [team] });
    assert.match((await add(s.alfa)).data.error, /Alfa \(Vertrokken op interventie\)/);
    assert.match((await add(s.alfa, busy)).data.error, /al gekoppeld/);
    await operator.ok('PATCH', `/api/teams/${s.bravo}`, { is_deployed: false });
    assert.equal((await add(s.bravo)).status, 400);
    assert.equal((await operator.post(`${s.event}/interventions`, { title: 'X', team_ids: [s.bravo] })).status, 400);
    await operator.ok('PATCH', `/api/teams/${s.bravo}`, { is_deployed: true });
    await free(s.alfa);
  });

  await t.test('titel, plaats, info en urgentie aanpassen sluit een wachtende interventie niet', async () => {
    const id = await s.intervention('Wacht', { urgency: 'T3' });
    await operator.ok('PATCH', `/api/interventions/${id}`, { title: 'Wacht nog', location: 'Poort 3', description: 'Extra' });
    let now = await one(id);
    assert.deepEqual([now.title, now.location, now.description, now.urgency, now.closed_at], ['Wacht nog', 'Poort 3', 'Extra', 'T3', null]);
    await operator.ok('PATCH', `/api/interventions/${id}`, { urgency: null });
    now = await one(id);
    assert.equal(now.urgency, null);
    assert.equal((await operator.patch(`/api/interventions/${id}`, { title: ' ' })).status, 400);
    assert.equal((await operator.patch(`/api/interventions/${id}`, { urgency: { a: 1 } })).status, 400);
  });

  await t.test('statussen mogen in elke volgorde en dezelfde status herstart de klok', async () => {
    const id = await s.intervention('Volgorde', { team_ids: [s.alfa] });
    for (const next of [s.status.toPost, s.status.left, s.status.left]) assert.equal((await setStatus(id, s.alfa, next)).status, 200);
    const now = await one(id);
    assert.equal(now.team_history.length, 4);
    assert.equal(now.team_history.filter((h: any) => !h.ended_at).length, 1);
    assert.ok(now.teams[0].status_duration_seconds <= 5);
    await free(s.alfa);
  });

  await t.test('radiofonisch op het terrein: ploeg vrij, interventie blijft open', async () => {
    const id = await s.intervention('Terrein', { team_ids: [s.alfa, s.bravo] });
    await setStatus(id, s.alfa, s.status.radio);
    assert.deepEqual((await one(id)).teams.map((x: any) => x.id), [s.bravo]);
    await setStatus(id, s.bravo, s.status.radio);
    assert.deepEqual([(await one(id)).teams.length, (await one(id)).closed_at], [0, null]);
    assert.equal(await teamStatus(s.bravo), s.status.radio);
    await operator.ok('PATCH', `/api/interventions/${id}/close-empty`);
    const closedAt = (await one(id)).closed_at;
    assert.ok(Math.abs(Date.parse(closedAt) - Date.now()) < 10_000, `sluitingsuur klopt niet: ${closedAt}`);
  });

  await t.test('de laatste ploeg in de hulppost sluit de interventie', async () => {
    const id = await s.intervention('Naar de post', { team_ids: [s.alfa, s.bravo] });
    await setStatus(id, s.alfa, s.status.atPost);
    assert.equal((await one(id)).closed_at, null);
    await setStatus(id, s.bravo, s.status.atPost, { aid_post_id: s.south });
    assert.ok((await one(id)).closed_at);
    assert.equal((await s.teams()).find((x) => x.id === s.bravo).aid_post_id, s.south);
    await operator.ok('PATCH', `/api/teams/${s.bravo}`, { aid_post_id: s.north });
  });

  await t.test('OVTZ sluit, ontkoppelen met "release" laat open', async () => {
    const ovtz = await s.intervention('OVTZ', { team_ids: [s.alfa] });
    await operator.ok('DELETE', `/api/interventions/${ovtz}/teams/${s.alfa}`, { action: 'ovtz' });
    assert.ok((await one(ovtz)).closed_at);
    const release = await s.intervention('Release', { team_ids: [s.alfa] });
    await operator.ok('DELETE', `/api/interventions/${release}/teams/${s.alfa}`, { action: 'release' });
    assert.equal((await one(release)).closed_at, null);
    assert.equal((await operator.del(`/api/interventions/${release}/teams/${s.alfa}`)).status, 400, 'niet meer gekoppeld');
  });

  await t.test('sluiten kan enkel zonder ploeg', async () => {
    const id = await s.intervention('Bezig', { team_ids: [s.alfa] });
    assert.equal((await operator.patch(`/api/interventions/${id}/close-empty`)).status, 400);
    await free(s.alfa);
  });

  await t.test('andere diensten vragen, aankomst melden en afmelden', async () => {
    const id = await s.intervention('Vechtpartij');
    const service = (name: string, state: unknown) => operator.put(`/api/interventions/${id}/services/${name}`, { state });
    assert.equal((await service('police', 'requested')).status, 200);
    assert.equal((await service('police', 'on_scene')).status, 200);
    assert.equal((await service('fire', 'requested')).status, 200);
    assert.equal((await service('fire', null)).status, 200);
    for (const [name, state] of [['pizza', 'requested'], ['constructor', 'requested'], ['police', 'hacked']]) {
      assert.equal((await service(name, state)).status, 400);
    }
    const together = await Promise.all([service('security', 'requested'), service('security', 'requested')]);
    assert.deepEqual(together.map((r) => r.status), [200, 200], 'twee dispatchers tegelijk');
    assert.deepEqual((await one(id)).services.map((x: any) => [x.service, x.state]).sort(), [['police', 'on_scene'], ['security', 'requested']]);
  });

  await t.test('berichten: nieuwste eerst, leeg wordt geweigerd', async () => {
    const id = await s.intervention('Berichten');
    for (const message of ['Eerste', 'Tweede']) await operator.ok('POST', `/api/interventions/${id}/messages`, { message });
    assert.equal((await operator.post(`/api/interventions/${id}/messages`, { message: '  ' })).status, 400);
    const messages = (await operator.get(`/api/interventions/${id}/messages`)).data;
    assert.deepEqual(messages.map((m: any) => [m.message, m.actor_username]), [['Tweede', 'operator'], ['Eerste', 'operator']]);
  });

  await t.test('verwijderen geeft de ploeg vrij, tenzij ze elders bezig is', async () => {
    const kept = await s.intervention('Blijft', { team_ids: [s.alfa] });
    const removed = await s.intervention('Weg', { team_ids: [s.bravo] });
    await operator.ok('PUT', `/api/interventions/${removed}/services/police`, { state: 'requested' });
    await db('intervention_teams').insert({ intervention_id: kept, team_id: s.bravo, status_id: s.status.arrived });
    await s.admin.ok('DELETE', `/api/interventions/${removed}`);
    assert.equal(await teamStatus(s.bravo), s.status.arrived, 'nog bezig op de andere interventie');
    await s.admin.ok('DELETE', `/api/interventions/${kept}`);
    assert.equal(await teamStatus(s.alfa), s.status.free);
    assert.equal(await teamStatus(s.bravo), s.status.free);
    assert.equal((await db('intervention_services').where({ intervention_id: removed })).length, 0);
    assert.equal((await s.admin.del(`/api/interventions/${kept}`)).status, 404);
  });

  await t.test('ploeg en status moeten bij hetzelfde evenement horen', async () => {
    const other = await app.root.ok('POST', '/api/events', { name: 'Ander', date: '2026-01-01' });
    const [foreignStatus] = await app.root.ok('GET', `/api/events/${other.id}/statuses`);
    const foreignTeam = await app.root.ok('POST', `/api/events/${other.id}/teams`, { name: 'Vreemd', type: 'Terrein' });
    const id = await s.intervention('Grens', { team_ids: [s.alfa, foreignTeam.id] });
    assert.deepEqual((await one(id)).teams.map((x: any) => x.id), [s.alfa]);
    assert.equal((await setStatus(id, s.alfa, foreignStatus.id)).status, 400);
    assert.equal((await setStatus(id, foreignTeam.id, s.status.left)).status, 400);
    assert.equal((await setStatus(id, s.bravo, s.status.left)).status, 400, 'niet gekoppeld');
    await free(s.alfa);
  });

  await t.test('tijden komen van de app, niet van de databaseklok', async () => {
    const id = await s.intervention('Klok', { team_ids: [s.alfa] });
    const ahead = '2035-01-01 00:00:00';
    await db('interventions').where({ id }).update({ created_at: ahead });
    assert.ok((await one(id)).open_seconds < 60);
    // Oude rij zonder eigen tijdstip: dan telt de eerste status.
    const start = Date.now() - 10 * 60_000;
    await db('interventions').where({ id }).update({ created_at_ms: null });
    await db('intervention_status_history').where({ intervention_id: id }).update({ started_at_ms: start });
    const seconds = (await one(id)).open_seconds;
    assert.ok(seconds >= 595 && seconds <= 660, `was ${seconds}`);
    await free(s.alfa);
  });
});
