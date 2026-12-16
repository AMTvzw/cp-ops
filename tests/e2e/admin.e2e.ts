import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';
import { launchBrowser, openPage, refreshNow } from '../helpers/browser.ts';

test('beheren', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  await s.intervention('Val van trap', { team_ids: [s.alfa], status_id: s.status.left });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const { page, errors, goto } = await openPage(browser, app.baseUrl, s.admin);
  const section = (name: string) => page.getByRole('navigation', { name: 'Instellingen van dit evenement' }).getByRole('button', { name }).click();
  const status = (text: string) => page.getByRole('status').filter({ hasText: new RegExp(`^${text}`) }).waitFor();

  await t.test('nieuw evenement aanmaken leidt naar de ploegen', async () => {
    await goto('/nl');
    await page.getByRole('button', { name: 'Nieuw evenement' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Naam').fill('Nieuwjaarsloop');
    await dialog.getByRole('button', { name: 'Aanmaken en ploegen instellen' }).click();
    await page.getByRole('heading', { name: 'Nieuwjaarsloop' }).waitFor();
    await page.getByRole('region', { name: 'Algemene hulppost' }).waitFor();
  });

  await t.test('oude adressen blijven werken', async () => {
    await goto(`/nl/event/${s.eventId}?tab=settings`);
    await page.getByRole('navigation', { name: 'Instellingen van dit evenement' }).waitFor();
    await goto(`/nl/event/${s.eventId}?tab=team_status`);
    await page.getByRole('region', { name: 'Noord' }).waitFor();
  });

  await t.test('gegevens: waarschuwing tot je opslaat, en een verversing wist niets', async () => {
    await goto(`/nl/event/${s.eventId}?tab=event`);
    await page.getByLabel('Locatie').fill('Park Spoor Noord');
    await page.getByText('Je wijzigingen zijn nog niet opgeslagen').waitFor();
    const refreshed = page.waitForResponse((r) => r.url().endsWith('/aid-posts'));
    await refreshNow(page);
    await refreshed;
    assert.equal(await page.getByLabel('Locatie').inputValue(), 'Park Spoor Noord');
    await page.getByRole('button', { name: 'Opslaan' }).click();
    await status('Opgeslagen');
    assert.equal(await page.getByText('Je wijzigingen zijn nog niet opgeslagen').count(), 0);
    assert.equal((await app.root.ok('GET', s.event)).location, 'Park Spoor Noord');
  });

  await t.test('toegang: een viewer zonder hulppost kan niet', async () => {
    await section('Toegang');
    await page.getByRole('checkbox', { name: /outsider/ }).check();
    await page.getByLabel('Hulppost van viewer').selectOption('');
    await page.getByRole('button', { name: 'Opslaan' }).click();
    assert.equal((await app.root.ok('GET', `${s.event}/assignments`)).length, 2, 'nog niets bewaard');
    await page.getByLabel('Hulppost van viewer').selectOption({ label: 'Zuid' });
    await page.getByRole('button', { name: 'Opslaan' }).click();
    await status('Opgeslagen');
    const rows = await app.root.ok('GET', `${s.event}/assignments`);
    assert.deepEqual(rows.map((x: any) => [x.username, x.aid_post_id && Number(x.aid_post_id)]), [['operator', null], ['outsider', null], ['viewer', s.south]]);
  });

  await t.test('ploegsoort hernoemen en vervangen', async () => {
    await section('Ploegsoorten');
    await page.getByLabel('Naam van DGH').fill('Dringend');
    await page.getByRole('button', { name: 'Opslaan' }).click();
    await page.getByLabel('Naam van Dringend').waitFor();
    await page.getByRole('button', { name: 'Terrein verwijderen' }).click();
    await page.getByLabel(/"Terrein" is nog in gebruik/).selectOption({ label: 'Interventie' });
    await page.getByRole('button', { name: 'Vervangen en verwijderen' }).click();
    await page.getByLabel('Naam van Terrein').waitFor({ state: 'detached' });
    assert.deepEqual([...new Set((await s.teams()).map((x) => x.type))], ['Interventie']);
  });

  await t.test('statussen aanpassen, toevoegen en vervangen', async () => {
    await section('Statussen');
    await page.getByLabel('Naam van Radiofonisch op het terrein').fill('Op het terrein');
    await page.getByRole('button', { name: 'Nieuwe status' }).click();
    await page.getByLabel('Naam van Nieuwe status').fill('Pauze');
    await page.getByLabel('De ploeg is, bij Nieuwe status').selectOption({ label: 'Vrij' });
    await page.getByRole('button', { name: 'Opslaan' }).click();
    await status('Opgeslagen');
    await page.getByRole('button', { name: 'Vertrokken op interventie verwijderen' }).click();
    await page.getByLabel(/"Vertrokken op interventie" is nog in gebruik/).selectOption({ label: 'Aangekomen op interventie' });
    await page.getByRole('button', { name: 'Vervangen en verwijderen' }).click();
    await page.getByLabel('Naam van Vertrokken op interventie').waitFor({ state: 'detached' });
    const names = (await app.root.ok('GET', `${s.event}/statuses`)).map((x: any) => x.name);
    assert.ok(names.includes('Op het terrein') && names.includes('Pauze') && !names.includes('Vertrokken op interventie'));
  });

  await t.test('export downloaden', async () => {
    await section('Exporteren');
    await page.getByLabel('Wat?').selectOption({ label: 'Interventies' });
    await page.getByLabel('Bestand').selectOption({ label: 'CSV' });
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Downloaden' }).click();
    const file = await download;
    assert.match(file.suggestedFilename(), /^Testfestival interventions \d{4}-\d{2}-\d{2}\.csv$/);
    assert.match(await fs.readFile(await file.path(), 'utf8'), /Val van trap/);
  });

  await t.test('interventie en ploeg verwijderen vraagt bevestiging', async () => {
    await goto(`/nl/event/${s.eventId}?tab=interventions`);
    await page.getByRole('button', { name: 'Interventie verwijderen' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Annuleren' }).click();
    assert.equal((await s.interventions()).length, 1);
    await page.getByRole('button', { name: 'Interventie verwijderen' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Verwijderen' }).click();
    await page.getByText('Geen interventies in deze lijst.').waitFor();
    await goto(`/nl/event/${s.eventId}?tab=teams`);
    await page.getByRole('button', { name: 'Charlie bewerken' }).first().click();
    await page.getByRole('button', { name: 'Ploeg verwijderen' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Verwijderen' }).click();
    await page.getByRole('alertdialog').waitFor({ state: 'detached' });
    assert.deepEqual((await s.teams()).map((x) => x.name).sort(), ['Alfa', 'Bravo']);
  });

  await t.test('melding sturen en weer uitzetten', async () => {
    await page.getByRole('button', { name: 'Melding sturen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Bericht').fill('Onweer op komst');
    await dialog.getByLabel('Toon aan iedereen in dit evenement').check();
    await dialog.getByRole('button', { name: 'Opslaan' }).click();
    await page.getByText('Onweer op komst').waitFor();
    await page.getByRole('button', { name: 'Melding sturen' }).click();
    await dialog.getByLabel('Toon aan iedereen in dit evenement').uncheck();
    await dialog.getByRole('button', { name: 'Opslaan' }).click();
    await page.locator('span', { hasText: 'Onweer op komst' }).waitFor({ state: 'detached' });
  });

  await t.test('gebruiker toevoegen in het beheer', async () => {
    await goto('/nl/users');
    await page.getByText('outsider').first().waitFor();
    assert.equal(errors.length, 0, errors.join('\n'));
  });

  await t.test('evenement verwijderen: naam overtypen en eerst een export', async () => {
    await goto(`/nl/event/${s.eventId}?tab=event&section=delete`);
    await page.getByRole('button', { name: 'Verwijder event' }).click();
    const dialog = page.getByRole('alertdialog');
    const confirm = dialog.getByRole('button', { name: 'Definitief verwijderen' });
    assert.equal(await confirm.isDisabled(), true);
    await dialog.getByRole('textbox').fill('Testfestival');
    const download = page.waitForEvent('download');
    await confirm.click();
    assert.match((await download).suggestedFilename(), /^Testfestival all .*\.json$/);
    await page.getByRole('heading', { name: 'Evenementen' }).waitFor();
    assert.equal((await app.root.get(s.event)).status, 404);
    assert.deepEqual(errors, []);
  });
});
