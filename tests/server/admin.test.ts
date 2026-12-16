import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from '../helpers/app.ts';

test('instellingen, huisstijl en talen', async (t) => {
  const { root, anonymous, db } = await startApp(t);

  await t.test('instellingen bewaren; onbekende sleutels komen er niet bij', async () => {
    await root.ok('POST', '/api/settings', { app_name: 'AMT CP', timezone: 'Europe/Brussels', hack: 'x' });
    const settings = (await anonymous().get('/api/settings')).data;
    assert.equal(settings.app_name, 'AMT CP');
    assert.equal(settings.hack, undefined);
    assert.equal((await root.post('/api/settings', { app_name: 'Half', timezone: 'Mars/Olympus' })).status, 400);
    assert.equal((await root.get('/api/settings')).data.app_name, 'AMT CP', 'een fout bewaart niets half');
  });

  await t.test('logo uploaden: enkel gewone afbeeldingen', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const { url } = await root.ok('POST', '/api/settings/logo-upload', { data_url: png, filename: '../../x/Logo AMT.png' });
    assert.match(url, /^\/uploads\/branding\/[a-z0-9-]+\.png$/);
    const image = await anonymous().get(url);
    assert.equal(image.headers.get('content-type'), 'image/png');
    const upload = async (data_url: unknown) => (await root.post('/api/settings/logo-upload', { data_url })).status;
    assert.equal(await upload('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), 400);
    assert.equal(await upload('https://example.com/x.png'), 400);
    assert.equal(await upload(undefined), 400);
    assert.equal(await upload(`data:image/png;base64,${'A'.repeat(7_200_000)}`), 400, 'groter dan 5 MB');
  });

  await t.test('talen en eigen vertalingen', async () => {
    await root.ok('POST', '/api/admin/languages', { code: 'fr', name: 'Français' });
    assert.equal((await root.post('/api/admin/languages', { code: 'fr', name: 'Dubbel' })).status, 400);
    assert.equal((await root.post('/api/admin/languages', { code: '../x', name: 'X' })).status, 400);
    await root.ok('PUT', '/api/admin/translations/fr', { translations: { 'common.save': 'Enregistrer' } });
    assert.equal((await root.get('/api/translations?lang=fr')).data.translations['common.save'], 'Enregistrer');
    await root.ok('PUT', '/api/admin/translations/fr', { translations: { 'common.save': '' } });
    assert.deepEqual((await root.get('/api/translations?lang=fr')).data.translations, {});
    assert.equal((await root.put('/api/admin/translations/en', { translations: {} })).status, 400);
    await root.ok('POST', '/api/users/me/language', { language_code: 'fr' });
    await root.ok('PATCH', '/api/admin/languages/fr', { is_active: false });
    assert.equal((await root.post('/api/users/me/language', { language_code: 'fr' })).status, 400);
  });

  await t.test('teksten uit de broncode verzamelen voor vertaling', async () => {
    const reply = await root.get('/api/admin/translations/extract-literals');
    assert.equal(reply.status, 200);
    assert.ok(reply.data.count > 10);
  });

  await t.test('globale melding', async () => {
    await root.ok('POST', '/api/announcements', { message: 'Test', bg_color: '#000000', is_active: true });
    assert.deepEqual({ ...(await root.get('/api/announcements')).data, id: 0 }, { id: 0, message: 'Test', bg_color: '#000000', is_active: 1 });
    assert.equal((await root.post('/api/announcements', { message: 1, bg_color: '#000000' })).status, 400);
    assert.equal((await db('announcements')).length, 1);
  });
});
