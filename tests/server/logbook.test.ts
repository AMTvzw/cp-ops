import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

test('logboek en export', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const interventionId = await s.intervention('Val van trap', { team_ids: [s.alfa] });
  const note = (message: unknown, body = {}) => s.operator.post(`${s.event}/logs`, { message, ...body });
  const search = async (query: string) => (await s.operator.ok('GET', `${s.event}/logs?limit=100&${query}`)).items.map((l: any) => l.message);

  await t.test('notitie toevoegen, met of zonder koppeling', async () => {
    assert.equal((await note('  Poort 3 is dicht ')).status, 200);
    assert.equal((await note('Extra water', { team_id: s.alfa, intervention_id: interventionId })).status, 200);
    const [latest, general] = await s.logs();
    assert.deepEqual([latest.message, latest.team_id, latest.intervention_id, latest.actor_username], ['Extra water', s.alfa, interventionId, 'operator']);
    assert.deepEqual([general.message, general.team_id], ['Poort 3 is dicht', null]);
  });

  await t.test('een lege of foute notitie wordt geweigerd', async () => {
    for (const message of [undefined, null, '', '   ', 5, {}, 'x'.repeat(2001)]) assert.equal((await note(message)).status, 400);
  });

  await t.test('koppelen kan enkel binnen het evenement', async () => {
    const other = await app.root.ok('POST', '/api/events', { name: 'Ander', date: '2026-01-01' });
    const foreign = await app.root.ok('POST', `/api/events/${other.id}/teams`, { name: 'Vreemd', type: 'Terrein' });
    assert.equal((await note('X', { team_id: foreign.id })).status, 400);
    assert.equal((await note('X', { intervention_id: 99999 })).status, 400);
  });

  await t.test('zoeken in tekst, los van hoofdletters', async () => {
    assert.deepEqual(await search('q=poort'), ['Poort 3 is dicht']);
    assert.deepEqual(await search('q=bestaatniet'), []);
    assert.ok((await search('q=alfa')).includes('Extra water'), 'ook op naam van de gekoppelde ploeg');
    assert.ok((await search('q=VAN%20TRAP')).includes('Extra water'), 'ook op titel van de interventie');
    await note('Batterij op 50% van de radio');
    await note('Batterij op 500 volt');
    assert.deepEqual(await search(`q=${encodeURIComponent('50%')}`), ['Batterij op 50% van de radio'], '% is geen jokerteken');
    assert.deepEqual(await search('q=_____________________________________________________________'), []);
  });

  await t.test('filteren op ploeg, interventie en gebruiker', async () => {
    assert.ok((await search(`team_id=${s.alfa}`)).includes('Extra water'));
    assert.deepEqual(await search(`team_id=${s.charlie}`), ['Ploeg aangemaakt: Charlie (Terrein) - hulppost Zuid']);
    assert.ok(!(await search(`intervention_id=${interventionId}`)).includes('Poort 3 is dicht'));
    assert.ok(!(await search(`user_id=${s.users.operator.id}`)).some((m: string) => m.startsWith('Ploeg aangemaakt')));
    const users = await s.operator.ok('GET', `${s.event}/log-users`);
    assert.deepEqual(users.map((u: any) => u.username), ['operator', 'root']);
  });

  await t.test('bladeren: nieuwste eerst, niets dubbel', async () => {
    const page = async (n: number) => s.operator.ok('GET', `${s.event}/logs?limit=10&page=${n}`);
    for (let i = 0; i < 12; i += 1) await note(`Regel ${i}`);
    const [first, second] = [await page(1), await page(2)];
    assert.equal(first.items[0].message, 'Regel 11');
    assert.equal(first.hasMore, true);
    const ids = [...first.items, ...second.items].map((l: any) => l.id);
    assert.equal(new Set(ids).size, 20);
    assert.equal((await page(99)).hasMore, false);
  });

  await t.test('uren komen van de app, niet van de databaseklok', async () => {
    await app.db('logs').where({ event_id: s.eventId }).update({ created_at: '2035-01-01 00:00:00' });
    assert.ok((await s.logs()).every((l) => Date.parse(l.created_at) <= Date.now()));
  });

  await t.test('export in JSON, CSV en Excel', async () => {
    const json = await s.admin.ok('GET', `${s.event}/export`);
    assert.deepEqual([json.teams.length, json.interventions.length], [3, 1]);
    for (const dataset of ['logs', 'teams', 'interventions', 'all']) {
      const csv = await s.admin.get(`${s.event}/export?format=csv&dataset=${dataset}`);
      assert.equal(csv.status, 200);
      assert.match(csv.headers.get('content-disposition')!, new RegExp(`filename="Testfestival_${dataset}_[\\d-]+\\.csv"`));
      assert.ok(csv.text.split('\n').length > 1);
    }
    assert.equal((await s.admin.get('/api/events/99999/export')).status, 404);
  });

  await t.test('tekst uit het logboek wordt geen formule of HTML in een rekenblad', async () => {
    await note('=HYPERLINK("https://kwaad.example";"klik")');
    await note('<script>alert(1)</script>, "tekst"');
    const csv = (await s.admin.get(`${s.event}/export?format=csv&dataset=logs`)).text;
    assert.match(csv, /"'=HYPERLINK\(""https/);
    assert.match(csv, /"<script>alert\(1\)<\/script>, ""tekst"""/);
    const excel = (await s.admin.get(`${s.event}/export?format=excel&dataset=logs`)).text;
    assert.doesNotMatch(excel, /<script>|<td>=/);
  });
});
