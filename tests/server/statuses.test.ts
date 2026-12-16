import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

test('statussen beheren', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const { admin } = s;
  const statuses = async (): Promise<any[]> => app.root.ok('GET', `${s.event}/statuses`);
  const one = async (id: number) => (await s.interventions()).find((i) => i.id === id);

  await t.test('toevoegen en aanpassen', async () => {
    const { id } = await admin.ok('POST', `${s.event}/statuses`, { name: 'Pauze', color: '#123456', is_start: true });
    await admin.ok('PATCH', `/api/statuses/${id}`, { name: 'In pauze', color: '#654321' });
    const found = (await statuses()).find((x) => x.id === id);
    assert.deepEqual([found.name, found.color, Number(found.is_start)], ['In pauze', '#654321', 1]);
    assert.equal((await admin.post(`${s.event}/statuses`, { name: 'X', color: '#000000', is_start: true, is_busy: true })).status, 400);
    assert.equal((await admin.post(`${s.event}/statuses`, { color: '#000000' })).status, 400, 'zonder naam');
    assert.equal((await admin.patch(`/api/statuses/${id}`, {})).status, 400);
    assert.equal((await admin.patch(`/api/statuses/${id}`, { is_busy: true })).status, 400, 'begin en bezig tegelijk');
    await admin.ok('DELETE', `/api/statuses/${id}`);
  });

  await t.test('een status in gebruik verwijderen vraagt een vervanger', async () => {
    const id = await s.intervention('Bezig', { team_ids: [s.alfa], status_id: s.status.toPost });
    const remove = (body = {}) => admin.del(`/api/statuses/${s.status.toPost}`, body);
    const refused = await remove();
    assert.deepEqual([refused.status, refused.data.code], [400, 'STATUS_LINKED']);
    assert.equal((await remove({ action: 'reassign', reassign_to_status_id: s.status.toPost })).status, 400);
    assert.equal((await remove({ action: 'reassign', reassign_to_status_id: s.status.arrived })).status, 200);
    const now = await one(id);
    assert.equal(Number(now.teams[0].status_id), s.status.arrived);
    assert.equal(now.team_history[0].status_name, 'Aangekomen op interventie', 'ook het verloop blijft leesbaar');
    assert.equal((await s.teams()).find((x) => x.id === s.alfa).current_status_name, 'Aangekomen op interventie');
    await app.root.ok('DELETE', `/api/interventions/${id}/teams/${s.alfa}`, { action: 'ovtz' });
  });

  await t.test('een status die enkel nog in het verloop staat, vraagt ook een vervanger', async () => {
    const id = await s.intervention('Voorbij', { team_ids: [s.alfa], status_id: s.status.left });
    await app.root.ok('DELETE', `/api/interventions/${id}/teams/${s.alfa}`, { action: 'ovtz' });
    const refused = await admin.del(`/api/statuses/${s.status.left}`);
    assert.deepEqual([refused.status, refused.data.code], [400, 'STATUS_LINKED']);
    await admin.ok('DELETE', `/api/statuses/${s.status.left}`, { action: 'reassign', reassign_to_status_id: s.status.arrived });
    const now = await one(id);
    assert.ok(now.closed_at, 'een gesloten interventie blijft gesloten');
    assert.equal(now.team_history[0].status_name, 'Aangekomen op interventie');
  });

  await t.test('er blijft altijd een beginstatus over', async () => {
    await admin.ok('DELETE', `/api/statuses/${s.status.atPost}`, { action: 'reassign', reassign_to_status_id: s.status.free });
    await admin.ok('DELETE', `/api/statuses/${s.status.radio}`, { action: 'reassign', reassign_to_status_id: s.status.free });
    assert.equal((await admin.del(`/api/statuses/${s.status.free}`, { action: 'reassign', reassign_to_status_id: s.status.arrived })).status, 400);
    assert.equal((await admin.patch(`/api/statuses/${s.status.free}`, { is_start: false })).status, 400);
  });
});
