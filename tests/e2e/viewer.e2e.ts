import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';
import { assertFits, launchBrowser, openPage, PHONE, refreshNow } from '../helpers/browser.ts';

test('de viewer volgt de ploegen van de eigen hulppost', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const id = await s.intervention('Val van trap', { location: 'Podium', description: 'Man 24 j', urgency: 'T2', team_ids: [s.bravo] });
  await s.intervention('Geheim voor Noord', { team_ids: [s.charlie] });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const { page, errors, goto } = await openPage(browser, app.baseUrl, s.viewer);
  const team = (name: string) => page.getByRole('listitem', { name, exact: true });

  await t.test('ziet in één oogopslag wie bezig is en wie vrij is', async () => {
    await goto(`/nl/event/${s.eventId}`);
    await page.getByRole('heading', { name: 'Ploegen van Noord' }).waitFor();
    assert.match(await page.locator('main').innerText(), /1 bezig, 1 vrij/);
    assert.deepEqual(await page.locator('main h3').allInnerTexts(), ['Bravo', 'Alfa'], 'wie bezig is staat eerst');
    const text = await team('Bravo').innerText();
    for (const part of ['Bezig', 'Vertrokken op interventie', 'Sinds', '#1 Val van trap', 'Podium', 'Man 24 j', 'T2']) assert.ok(text.includes(part), part);
    assert.match(await team('Alfa').innerText(), /Vrij[\s\S]*Beschikbaar in hulppost/);
  });

  await t.test('een nieuwe status verschijnt vanzelf en valt op', async () => {
    await app.root.ok('PATCH', `/api/interventions/${id}/teams/${s.bravo}`, { status_id: s.status.toPost });
    await refreshNow(page);
    await team('Bravo').getByText('Vertrokken naar de hulppost').waitFor();
    await team('Bravo').getByText('Net gewijzigd').waitFor();
    await team('Bravo').getByRole('list', { name: 'Vorige stappen' }).getByText('Vertrokken op interventie').waitFor();
  });

  await t.test('kan niets wijzigen en ziet niets van een andere hulppost', async () => {
    for (const tab of ['', '?tab=live', '?tab=teams', '?tab=logs', '?tab=event&section=delete', '?tab=settings']) {
      await goto(`/nl/event/${s.eventId}${tab}`);
      await page.getByRole('heading', { name: 'Ploegen van Noord' }).waitFor();
      assert.equal(await page.locator('main').locator('button, select, input, a').count(), 0, tab);
      assert.doesNotMatch(await page.locator('body').innerText(), /Charlie|Geheim/, tab);
    }
  });

  await t.test('een melding van de commandopost verschijnt meteen', async () => {
    await app.root.ok('POST', `${s.event}/announcement`, { message: 'Onweer op komst', bg_color: '#b91c1c', is_active: true });
    await page.getByText('Onweer op komst').waitFor();
  });

  await t.test('werkt ook op een gsm', async () => {
    const phone = await openPage(browser, app.baseUrl, s.viewer, PHONE);
    await phone.goto(`/nl/event/${s.eventId}`);
    await phone.page.getByRole('heading', { name: 'Ploegen van Noord' }).waitFor();
    await assertFits(phone.page, 'viewer op gsm');
    const box = await phone.page.getByRole('listitem', { name: 'Bravo', exact: true }).boundingBox();
    assert.ok(box && box.y + 120 < PHONE.height, 'de eerste ploeg staat in beeld zonder te scrollen');
    assert.deepEqual(phone.errors, []);
  });

  await t.test('zonder ploegen staat er een uitleg', async () => {
    await app.db('teams').where({ event_id: s.eventId }).update({ aid_post_id: s.south });
    await refreshNow(page);
    await page.getByText('Er zijn nog geen ploegen bij jouw hulppost.').waitFor();
    assert.deepEqual(errors, []);
  });
});
