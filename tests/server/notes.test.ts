import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

test('opmerkingen op het live bord', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const note = (id: number, body: Record<string, unknown>) => s.operator.post(`/api/interventions/${id}/messages`, body);
  const find = async (id: number, client = s.operator) => (await s.interventions(client)).find((i) => i.id === id);

  await t.test('de lijst geeft de laatste twee mee en het aantal', async () => {
    const id = await s.intervention('Druk', { team_ids: [s.alfa] });
    const quiet = await s.intervention('Rustig');
    for (const message of ['Een', 'Twee', 'Drie']) assert.equal((await note(id, { message })).status, 200);
    const i = await find(id);
    assert.deepEqual(i.notes.map((n: any) => [n.message, n.actor_username]), [['Drie', 'operator'], ['Twee', 'operator']]);
    assert.equal(i.note_count, 3);
    assert.ok(Math.abs(Date.parse(i.notes[0].created_at) - Date.now()) < 60_000);
    assert.deepEqual(Object.keys(i.notes[0]).sort(), ['actor_username', 'created_at', 'id', 'message']);
    const other = await find(quiet);
    assert.deepEqual([other.notes, other.note_count], [[], 0]);
  });

  await t.test('een viewer krijgt ze niet in de lijst', async () => {
    const [i] = await s.interventions(s.viewer);
    assert.equal(i.notes, undefined);
    assert.equal(i.note_count, undefined);
  });

  await t.test('opnieuw versturen na een weggevallen antwoord geeft geen dubbele opmerking', async () => {
    const id = await s.intervention('Wankel net');
    const first = (await note(id, { message: 'Bloeddruk 120/80' })).data.id;
    assert.equal((await note(id, { message: 'Bloeddruk 120/80', retry_since_ms: 3000 })).data.id, first);
    assert.equal((await find(id)).note_count, 1);
    const logs = await s.logs(`&intervention_id=${id}`);
    assert.equal(logs.filter((l) => l.message.includes('Bloeddruk')).length, 1);
    // Was de eerste poging nooit aangekomen, dan wordt ze nu gewoon bewaard.
    await note(id, { message: 'Nieuw', retry_since_ms: 3000 });
    // Bewust twee keer hetzelfde typen mag wel.
    await note(id, { message: 'Bloeddruk 120/80' });
    // Van iemand anders is het een andere opmerking.
    await s.admin.ok('POST', `/api/interventions/${id}/messages`, { message: 'Nieuw', retry_since_ms: 3000 });
    assert.equal((await find(id)).note_count, 4);
    for (const retry_since_ms of ['x', -5, {}, 1e15]) assert.equal((await note(id, { message: `Vreemd ${retry_since_ms}`, retry_since_ms })).status, 200);
  });

  await t.test('veel interventies kosten niet meer databasevragen', async () => {
    const count = async () => {
      let queries = 0;
      const listener = () => { queries += 1; };
      app.db.on('query', listener);
      await s.interventions(s.operator);
      app.db.removeListener('query', listener);
      return queries;
    };
    const before = await count();
    for (let k = 0; k < 5; k += 1) await s.intervention(`Extra ${k}`);
    assert.equal(await count(), before);
  });
});
