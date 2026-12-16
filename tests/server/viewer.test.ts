import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

test('een viewer volgt enkel de ploegen van de eigen hulppost', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const own = await s.intervention('Val van trap', { team_ids: [s.alfa], description: 'Info voor Noord' });
  const other = await s.intervention('Pijn op de borst', { team_ids: [s.charlie], description: 'Gevoelig, enkel Zuid' });
  const waiting = await s.intervention('Nog geen ploeg');
  const shared = await s.intervention('Vechtpartij', { team_ids: [s.bravo] });
  await app.root.ok('PATCH', `/api/interventions/${other}/teams/${s.charlie}`, { status_id: s.status.atPost });
  await app.root.ok('PATCH', `/api/interventions/${shared}`, { add_team_ids: [s.charlie] });

  await t.test('ziet enkel de eigen ploegen, met hun status', async () => {
    const teams = await s.teams(s.viewer);
    assert.deepEqual(teams.map((x) => x.name).sort(), ['Alfa', 'Bravo']);
    assert.equal(teams.find((x) => x.name === 'Alfa').current_status_name, 'Vertrokken op interventie');
  });

  await t.test('krijgt geen interventies van andere hulpposten, ook niet via de API', async () => {
    const reply = await s.viewer.get(`${s.event}/interventions`);
    assert.deepEqual(reply.data.map((i: any) => i.id).sort(), [own, shared]);
    assert.doesNotMatch(reply.text, /Gevoelig|Nog geen ploeg/);
    const mixed = reply.data.find((i: any) => i.id === shared);
    assert.deepEqual(mixed.teams.map((x: any) => x.name), ['Bravo']);
    assert.deepEqual([...new Set(mixed.team_history.map((x: any) => x.team_name))], ['Bravo']);
  });

  await t.test('blijft een interventie zien nadat de ploeg weer vrij is', async () => {
    await app.root.ok('PATCH', `/api/interventions/${own}/teams/${s.alfa}`, { status_id: s.status.atPost });
    const found = (await s.interventions(s.viewer)).find((i) => i.id === own);
    assert.ok(found?.closed_at);
    assert.equal(found.team_history.length, 1);
  });

  await t.test('leest enkel berichten van die interventies', async () => {
    for (const id of [own, other]) await app.root.ok('POST', `/api/interventions/${id}/messages`, { message: 'Bericht' });
    assert.equal((await s.viewer.get(`/api/interventions/${own}/messages`)).data.length, 1);
    assert.equal((await s.viewer.get(`/api/interventions/${other}/messages`)).status, 403);
    assert.equal((await s.viewer.get(`/api/interventions/${waiting}/messages`)).status, 403);
  });

  await t.test('ziet het evenement in de lijst, zonder totalen', async () => {
    const events = await s.viewer.ok('GET', '/api/events');
    assert.equal(events.length, 1);
    assert.equal(events[0].counts, undefined);
  });

  await t.test('volgt een ploeg die naar de eigen hulppost verhuist', async () => {
    await app.root.ok('PATCH', `/api/teams/${s.charlie}`, { aid_post_id: s.north });
    assert.deepEqual((await s.teams(s.viewer)).map((x) => x.name).sort(), ['Alfa', 'Bravo', 'Charlie']);
  });

  await t.test('zonder hulppost is er niets te zien', async () => {
    await app.db('event_user_access').where({ user_id: s.users.viewer.id }).update({ aid_post_id: null });
    assert.deepEqual(await s.teams(s.viewer), []);
    assert.deepEqual(await s.interventions(s.viewer), []);
  });
});
