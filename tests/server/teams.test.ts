import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

test('ploegen, hulpposten en ploegsoorten', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const { operator, admin } = s;
  const team = async (id: number) => (await s.teams()).find((x) => x.id === id);

  await t.test('een nieuwe ploeg is ingezet en vrij', async () => {
    const { id } = await operator.ok('POST', `${s.event}/teams`, { name: '  Delta ', type: 'NDPA', aid_post_id: null });
    const created = await team(id);
    assert.deepEqual([created.name, created.type, Number(created.is_deployed), created.current_status_name], ['Delta', 'NDPA', 1, 'Beschikbaar in hulppost']);
    const add = async (body: object) => (await operator.post(`${s.event}/teams`, { name: 'X', type: 'Terrein', ...body })).status;
    assert.equal(await add({ name: ' ' }), 400);
    assert.equal(await add({ name: undefined }), 400);
    assert.equal(await add({ type: 'Bestaat niet' }), 400);
    assert.equal(await add({ aid_post_id: 99999 }), 400);
  });

  await t.test('ploeg aanpassen', async () => {
    await operator.ok('PATCH', `/api/teams/${s.alfa}`, { name: 'Alfa 1', type: 'DGH', aid_post_id: s.south, is_deployed: false });
    const changed = await team(s.alfa);
    assert.deepEqual([changed.name, changed.type, changed.aid_post_name, Number(changed.is_deployed)], ['Alfa 1', 'DGH', 'Zuid', 0]);
    for (const body of [{}, { name: ' ' }, { type: 'Bestaat niet' }, { aid_post_id: 99999 }]) {
      assert.equal((await operator.patch(`/api/teams/${s.alfa}`, body)).status, 400, JSON.stringify(body));
    }
    await operator.ok('PATCH', `/api/teams/${s.alfa}`, { is_deployed: true });
  });

  await t.test('leden toevoegen en verwijderen', async () => {
    const { id } = await operator.ok('POST', `/api/teams/${s.alfa}/members`, { name: ' Testpersoon ', role: 'Ploegleider' });
    assert.deepEqual((await team(s.alfa)).members.map((m: any) => [m.name, m.role]), [['Testpersoon', 'Ploegleider']]);
    for (const body of [{}, { name: ' ' }, { name: 5 }]) assert.equal((await operator.post(`/api/teams/${s.alfa}/members`, body)).status, 400);
    await operator.ok('DELETE', `/api/members/${id}`);
    assert.equal((await team(s.alfa)).members.length, 0);
    assert.equal((await operator.del(`/api/members/${id}`)).status, 404);
  });

  await t.test('status van een vrije ploeg, maar niet buiten een lopende interventie om', async () => {
    await operator.ok('PATCH', `/api/teams/${s.bravo}/status`, { status_id: s.status.radio });
    assert.equal((await team(s.bravo)).current_status_name, 'Radiofonisch op het terrein');
    assert.equal((await operator.patch(`/api/teams/${s.bravo}/status`, {})).status, 400);
    assert.equal((await operator.patch(`/api/teams/${s.bravo}/status`, { status_id: 99999 })).status, 404);
    await s.intervention('Bezig', { team_ids: [s.bravo] });
    assert.match((await operator.patch(`/api/teams/${s.bravo}/status`, { status_id: s.status.free })).data.error, /Bezig/);
  });

  await t.test('hulpposten', async () => {
    const { id } = await operator.ok('POST', `${s.event}/aid-posts`, { name: 'Oost' });
    await operator.ok('PATCH', `/api/aid-posts/${id}`, { name: 'Oost 2', location: 'Poort 4' });
    assert.equal((await operator.post(`${s.event}/aid-posts`, { name: 'Noord' })).status, 400, 'naam bestaat al');
    assert.equal((await operator.patch(`/api/aid-posts/${id}`, { name: 'Noord' })).status, 400);
    assert.equal((await operator.patch(`/api/aid-posts/${id}`, { name: ' ' })).status, 400);
    assert.equal((await operator.patch(`/api/aid-posts/${id}`, {})).status, 400);
  });

  await t.test('ploegsoort hernoemen past de ploegen aan; in gebruik vraagt een vervanger', async () => {
    const types = await app.root.ok('GET', `${s.event}/team-types`);
    const id = (name: string) => types.find((x: any) => x.name === name).id;
    await admin.ok('PATCH', `/api/team-types/${id('Terrein')}`, { name: 'Veld' });
    assert.equal((await team(s.bravo)).type, 'Veld');
    assert.equal((await admin.post(`${s.event}/team-types`, { name: 'Veld' })).status, 400);
    const refused = await admin.del(`/api/team-types/${id('Terrein')}`);
    assert.deepEqual([refused.status, refused.data.code], [400, 'TEAM_TYPE_LINKED']);
    const replace = (to: number) => admin.del(`/api/team-types/${id('Terrein')}`, { action: 'reassign', reassign_to_type_id: to });
    assert.equal((await replace(id('Terrein'))).status, 400);
    assert.equal((await replace(id('DGH'))).status, 200);
    assert.equal((await team(s.bravo)).type, 'DGH');
  });

  await t.test('ploeg verwijderen kan enkel een beheerder', async () => {
    await admin.ok('DELETE', `/api/teams/${s.charlie}`);
    assert.equal(await team(s.charlie), undefined);
    assert.equal((await admin.del(`/api/teams/${s.charlie}`)).status, 404);
  });
});
