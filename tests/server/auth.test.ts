import assert from 'node:assert/strict';
import test from 'node:test';
import { PASSWORD, ROOT, startApp } from '../helpers/app.ts';

test('aanmelden, sessies en beveiliging', async (t) => {
  const app = await startApp(t);
  const { root, login, addUser, anonymous } = app;

  await t.test('juist wachtwoord geeft een sessie, zonder het wachtwoord terug te sturen', async () => {
    const reply = await anonymous().post('/api/login', ROOT);
    assert.equal(reply.status, 200);
    assert.deepEqual(Object.keys(reply.data).sort(), ['id', 'language_code', 'role', 'username']);
    assert.match(reply.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax/i);
  });

  await t.test('fout wachtwoord en onbekende naam geven hetzelfde antwoord', async () => {
    const wrong = await anonymous().post('/api/login', { username: 'root', password: 'fout' });
    const unknown = await anonymous().post('/api/login', { username: 'bestaatniet', password: 'fout' });
    assert.equal(wrong.status, 401);
    assert.deepEqual([wrong.status, wrong.data], [unknown.status, unknown.data]);
    for (const body of [{}, { username: 1, password: {} }, { username: ' ', password: 'x' }]) {
      assert.equal((await anonymous().post('/api/login', body)).status, 400);
    }
  });

  await t.test('na tien pogingen op dezelfde naam is het even gedaan', async () => {
    const codes = [];
    for (let i = 0; i < 11; i += 1) codes.push((await anonymous().post('/api/login', { username: 'doelwit', password: 'x' })).status);
    assert.deepEqual(codes, [...Array(10).fill(401), 429]);
  });

  await t.test('aanmelden geeft altijd een nieuwe sessie-id', async () => {
    const client = await login(ROOT.username, ROOT.password);
    const before = client.cookie();
    await client.ok('POST', '/api/login', ROOT);
    assert.notEqual(client.cookie(), before);
    const old = anonymous();
    old.setCookie(before);
    assert.equal((await old.get('/api/me')).status, 401, 'de oude sessie werkt niet meer');
  });

  await t.test('afmelden maakt de sessie ook op de server ongeldig', async () => {
    const client = await login(ROOT.username, ROOT.password);
    const cookie = client.cookie();
    await client.ok('POST', '/api/logout', {});
    const replay = anonymous();
    replay.setCookie(cookie);
    assert.equal((await replay.get('/api/me')).status, 401);
  });

  await t.test('een verwijderde gebruiker is meteen buiten', async () => {
    const user = await addUser('tijdelijk', 'ADMIN');
    const client = await login(user.username);
    await root.ok('DELETE', `/api/users/${user.id}`);
    assert.equal((await client.get('/api/me')).status, 401);
    assert.equal((await client.get('/api/users')).status, 403);
  });

  await t.test('een andere rol geldt meteen', async () => {
    const user = await addUser('wisselrol', 'ADMIN');
    const client = await login(user.username);
    assert.equal((await client.get('/api/users')).status, 200);
    await root.ok('PATCH', `/api/users/${user.id}`, { role: 'OPERATOR' });
    assert.equal((await client.get('/api/users')).status, 403);
    assert.equal((await client.get('/api/me')).data.role, 'OPERATOR');
  });

  await t.test('eigen wachtwoord wijzigen vraagt het oude', async () => {
    const user = await addUser('wachtwoord', 'OPERATOR');
    const client = await login(user.username);
    const other = await login(user.username);
    const change = (old_password: unknown, new_password: unknown) => client.post('/api/users/me/password', { old_password, new_password });
    assert.equal((await change('fout', 'Nieuw-wachtwoord')).status, 400);
    assert.equal((await change(PASSWORD, 'kort')).status, 400);
    assert.equal((await change(PASSWORD, 'Nieuw-wachtwoord')).status, 200);
    assert.equal((await anonymous().post('/api/login', { username: user.username, password: PASSWORD })).status, 401);
    await login(user.username, 'Nieuw-wachtwoord');
    assert.equal((await other.get('/api/me')).status, 401, 'andere sessies zijn afgemeld');
    assert.equal((await client.get('/api/me')).status, 200, 'de eigen sessie niet');
  });

  await t.test('een andere website kan niets wijzigen', async () => {
    const send = (headers: Record<string, string>) => root.request('POST', '/api/announcements', { message: '', bg_color: '#000000' }, headers);
    assert.equal((await send({ Origin: 'https://kwaad.example' })).status, 403);
    assert.equal((await send({ Origin: '', Referer: 'https://kwaad.example/x' })).status, 403);
    assert.equal((await send({ Origin: '' })).status, 403, 'zonder herkomst');
    assert.equal((await send({})).status, 200);
  });

  await t.test('beveiligingsheaders staan aan en gegevens worden niet bewaard', async () => {
    const { headers } = await root.get('/api/me');
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('x-powered-by'), null);
    assert.equal((await root.get('/api/bestaat-niet')).status, 404);
  });

  await t.test('een fout in een route geeft een antwoord en legt de server niet plat', async () => {
    await app.db.schema.renameTable('settings', 'settings_weg');
    const reply = await anonymous().get('/api/settings');
    await app.db.schema.renameTable('settings_weg', 'settings');
    assert.equal(reply.status, 500);
    assert.doesNotMatch(reply.text, /settings|select/i, 'geen details van de database');
    assert.equal((await root.get('/api/settings')).status, 200);
    const broken = await fetch(`${app.baseUrl}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{kapot' });
    assert.equal(broken.status, 400);
    assert.deepEqual(await broken.json(), { error: 'Ongeldig verzoek' });
  });
});
