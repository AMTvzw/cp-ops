import assert from 'node:assert/strict';
import test from 'node:test';
import { PASSWORD, startApp } from '../helpers/app.ts';

test('gebruikersbeheer', async (t) => {
  const { root, login, addUser } = await startApp(t);
  const rootId = (await root.ok('GET', '/api/me')).id;
  const adminUser = await addUser('beheerder', 'ADMIN');
  const admin = await login(adminUser.username);

  await t.test('wachtwoorden komen nooit mee in de lijst', async () => {
    const users = await root.ok('GET', '/api/users');
    for (const user of users) assert.deepEqual(Object.keys(user).sort(), ['id', 'language_code', 'role', 'username']);
  });

  await t.test('ongeldige gebruikers worden geweigerd', async () => {
    const add = async (body: object) => (await root.post('/api/users', { username: 'x', password: PASSWORD, role: 'VIEWER', ...body })).status;
    assert.equal(await add({ username: ' ' }), 400);
    assert.equal(await add({ username: 'a'.repeat(65) }), 400);
    assert.equal(await add({ password: 'kort' }), 400);
    assert.equal(await add({ role: 'BAAS' }), 400);
    assert.equal(await add({ username: 'beheerder' }), 400, 'naam bestaat al');
  });

  await t.test('een ADMIN raakt niet aan ROOT en maakt zichzelf niet machtiger', async () => {
    assert.equal((await admin.post('/api/users', { username: 'r2', password: PASSWORD, role: 'ROOT' })).status, 403);
    assert.equal((await admin.patch(`/api/users/${rootId}`, { username: 'gekaapt' })).status, 403);
    assert.equal((await admin.del(`/api/users/${rootId}`)).status, 403);
    assert.equal((await admin.patch(`/api/users/${adminUser.id}`, { role: 'ROOT' })).status, 403);
  });

  await t.test('er blijft altijd één ROOT over', async () => {
    assert.equal((await root.patch(`/api/users/${rootId}`, { role: 'ADMIN' })).status, 400);
    assert.equal((await root.del(`/api/users/${rootId}`)).status, 400);
    assert.equal((await root.get('/api/me')).data.role, 'ROOT');
  });

  await t.test('gebruiker aanpassen en verwijderen', async () => {
    const user = await addUser('jan', 'VIEWER');
    const updated = await admin.ok('PATCH', `/api/users/${user.id}`, { username: 'jan2', role: 'OPERATOR', password: 'Ander-wachtwoord', language_code: 'en' });
    assert.deepEqual(updated, { id: user.id, username: 'jan2', role: 'OPERATOR', language_code: 'en' });
    await login('jan2', 'Ander-wachtwoord');
    assert.equal((await admin.patch(`/api/users/${user.id}`, {})).status, 400);
    assert.equal((await admin.patch(`/api/users/${user.id}`, { language_code: 'xx' })).status, 400);
    await admin.ok('DELETE', `/api/users/${user.id}`);
    assert.equal((await admin.del(`/api/users/${user.id}`)).status, 404);
  });
});
