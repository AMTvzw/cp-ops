import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';
import { assertAccessible, assertFits, assertTranslated, DESKTOP, launchBrowser, openPage, PHONE } from '../helpers/browser.ts';

const LONG = 'Persoon gevallen aan de achterkant van het hoofdpodium naast de drankenstand';

test('elk scherm past, is leesbaar en toegankelijk', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  await s.intervention(LONG, { location: 'Podium Main, links vooraan bij de nooduitgang', description: 'Info', urgency: 'T1', team_ids: [s.alfa, s.charlie] });
  const closed = await s.intervention('Wespensteek', { urgency: 'T3', team_ids: [s.bravo] });
  await app.root.ok('PATCH', `/api/interventions/${closed}/teams/${s.bravo}`, { status_id: s.status.atPost });
  await app.root.ok('POST', `/api/interventions/${closed}/messages`, { message: 'Bericht' });
  for (const [service, state] of [['police', 'requested'], ['ems112', 'on_scene']]) await app.root.ok('PUT', `/api/interventions/${closed - 1}/services/${service}`, { state });
  for (const message of ['Kort', `${LONG}. `.repeat(4), 'Nog een']) await app.root.ok('POST', `/api/interventions/${closed - 1}/messages`, { message });
  await s.intervention('Wacht nog');
  await app.root.ok('POST', `/api/teams/${s.alfa}/members`, { name: 'Testpersoon met een lange naam', role: 'Ploegleider' });
  await app.root.ok('PATCH', `/api/teams/${s.bravo}`, { is_deployed: false });

  const browser = await launchBrowser();
  t.after(() => browser.close());
  const event = `/event/${s.eventId}`;
  const screens: Array<[string, string, typeof s.admin]> = [
    ['startscherm', '', s.admin],
    ['live bord', `${event}?tab=live`, s.operator],
    ['interventies', `${event}?tab=interventions`, s.operator],
    ['dossier open', `${event}?tab=interventions&i=${closed - 1}`, s.admin],
    ['dossier gesloten', `${event}?tab=interventions&i=${closed}`, s.admin],
    ['ploegen', `${event}?tab=teams`, s.operator],
    ['logboek', `${event}?tab=logs`, s.operator],
    ['statistieken', `${event}?tab=statistics`, s.operator],
    ['evenement voor operator', `${event}?tab=event`, s.operator],
    ...['info', 'access', 'types', 'statuses', 'export', 'delete'].map((x): [string, string, typeof s.admin] => [`evenement ${x}`, `${event}?tab=event&section=${x}`, s.admin]),
    ['viewer', event, s.viewer],
  ];

  for (const [viewport, device] of [[DESKTOP, 'pc'], [PHONE, 'gsm']] as const) {
    for (const [name, url, client] of screens) {
      await t.test(`${name} (${device})`, async () => {
        const { page, context, errors, goto } = await openPage(browser, app.baseUrl, client, viewport);
        await goto(`/nl${url}`);
        await page.locator('main').waitFor();
        await page.waitForLoadState('networkidle').catch(() => undefined);
        await assertFits(page, name);
        await assertTranslated(page, name);
        await assertAccessible(page, name);
        if (url.startsWith('/event')) {
          await page.evaluate(() => localStorage.setItem('cp-ops-night', '1'));
          await page.reload();
          await page.locator('main').waitFor();
          await page.waitForTimeout(200);
          await assertAccessible(page, `${name}, nachtweergave`);
        }
        assert.deepEqual(errors, [], name);
        await context.close();
      });
    }
  }

  await t.test('in het Engels blijft er geen Nederlands staan', async () => {
    const { page, goto } = await openPage(browser, app.baseUrl, s.admin);
    const dutch = /\b(Ploeg|ploeg|Ploegen|Hulppost|Opslaan|Verwijderen|Annuleren|Gesloten|Nieuwe|Bezig|Vrij|Logboek|Evenement|Wat|Waar)\b/;
    for (const url of [`${event}?tab=live`, `${event}?tab=teams`, `${event}?tab=event&section=types`, `${event}?tab=statistics`]) {
      await goto(`/en${url}`);
      await page.locator('main h1, main h2, main button').first().waitFor();
      await page.getByRole('link', { name: 'Statistics' }).waitFor();
      const labels = await page.locator('main button, main th, main label, nav a').allInnerTexts();
      assert.deepEqual(labels.filter((text) => dutch.test(text)), [], url);
    }
  });
});
