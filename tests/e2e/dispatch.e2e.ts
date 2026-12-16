import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';
import { launchBrowser, openPage, refreshNow, signIn } from '../helpers/browser.ts';

test('werken in de commandopost', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const { page, context, errors, goto } = await openPage(browser, app.baseUrl, null);
  const nav = (name: string) => page.getByRole('navigation', { name: 'Onderdelen' }).getByRole('link', { name }).click();
  const status = (text: string) => page.getByRole('status').filter({ hasText: new RegExp(`^${text}`) }).waitFor();
  // Lijsten bestaan twee keer, als tabel en als kaarten: neem wat er te zien is.
  const choice = (label: string) => page.getByLabel(label).filter({ visible: true });
  const latest = async () => (await s.interventions()).at(-1);

  await t.test('aanmelden en via het startscherm naar het live bord', async () => {
    await signIn(page, app.baseUrl, 'operator', 'fout');
    await page.getByText('Ongeldige gebruikersnaam of wachtwoord').waitFor();
    await signIn(page, app.baseUrl, 'operator');
    await page.getByRole('link', { name: 'Open live bord' }).click();
    await page.getByRole('heading', { name: 'Testfestival' }).waitFor();
    assert.match(page.url(), /tab=live/);
  });

  await t.test('nieuwe melding, ploeg sturen, status en urgentie', async () => {
    await page.getByRole('button', { name: 'Nieuwe interventie' }).click();
    await page.getByLabel('Wat is er aan de hand?').fill('Val van trap');
    await page.getByLabel('Waar?').fill('Podium');
    await page.getByRole('button', { name: 'Aanmaken en ploeg kiezen' }).click();
    await page.getByRole('button', { name: 'Stuur Alfa' }).click();
    await status('Alfa vertrokken naar #1');
    await page.getByRole('button', { name: 'Politie: Vragen' }).click();
    await status('Politie gevraagd voor #1');
    await page.getByRole('button', { name: 'Klaar' }).click();
    await choice('Urgentie van #1').selectOption('T2');
    await status('#1: urgentie T2');
    await choice('Status van Alfa').selectOption({ label: 'Aangekomen op interventie' });
    await status('Alfa: Aangekomen op interventie');
    const i = await latest();
    assert.deepEqual([i.title, i.location, i.urgency, i.teams[0].status_name, i.services[0].service], ['Val van trap', 'Podium', 'T2', 'Aangekomen op interventie', 'police']);
  });

  await t.test('een vergissing is terug te draaien', async () => {
    await page.getByRole('button', { name: 'Ongedaan maken' }).click();
    await status('Ongedaan gemaakt');
    assert.equal((await latest()).teams[0].status_name, 'Vertrokken op interventie');
  });

  await t.test('ploeg radiofonisch vrij, daarna de interventie zelf sluiten', async () => {
    await choice('Status van Alfa').selectOption({ label: 'Radiofonisch op het terrein (ploeg vrij)' });
    await page.getByText('Geen ploeg meer').first().waitFor();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: '#1 sluiten' }).click();
    await status('#1 gesloten');
    await page.getByRole('button', { name: 'Gesloten (1)' }).click();
    await page.getByText('#1 Val van trap').first().waitFor();
  });

  await t.test('op elk ander tabblad zie je dat er iemand wacht', async () => {
    await s.intervention('Wespensteek', { location: 'Kinderdorp' });
    await nav('Ploegen');
    await refreshNow(page);
    await page.getByRole('link', { name: 'Live bord 1 wacht op ploeg' }).waitFor();
  });

  await t.test('dossier: zoeken, noteren, aanpassen en het verloop lezen', async () => {
    await nav('Interventies');
    const file = page.getByRole('article', { name: 'Dossier van #2' });
    await file.waitFor();
    await file.getByLabel('Noteer iets bij deze interventie').fill('Kind is gerust');
    await file.getByRole('button', { name: 'Noteren' }).click();
    await file.getByText('Kind is gerust').waitFor();
    await file.getByRole('button', { name: 'Bewerken' }).click();
    await file.getByLabel('Waar?').fill('Kinderdorp, tent 2');
    await file.getByRole('button', { name: 'Opslaan' }).click();
    await file.getByText('Kinderdorp, tent 2').waitFor();
    await file.getByRole('button', { name: 'Ploeg of dienst bijvragen' }).click();
    await file.getByRole('button', { name: 'Stuur Bravo' }).click();
    await file.getByText('Bravo: Vertrokken op interventie').waitFor();
    await file.getByLabel('Hoort bij of gaat naar hulppost').selectOption({ label: 'Zuid' });
    await status('Bravo hoort nu bij Zuid');
    await page.getByRole('button', { name: 'Gesloten (1)' }).click();
    await page.getByRole('article', { name: 'Dossier van #1' }).getByText('Alfa weer vrij').waitFor();
    await page.getByLabel('Zoek op nummer, titel, plaats of ploeg').fill('bestaat niet');
    await page.getByText('Niets gevonden.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Interventie verwijderen' }).count(), 0, 'een operator verwijdert niets');
  });

  await t.test('half getypte tekst overleeft een verversing', async () => {
    await page.getByLabel('Zoek op nummer, titel, plaats of ploeg').fill('');
    await page.getByRole('button', { name: 'Open (1)' }).click();
    await page.getByLabel('Noteer iets bij deze interventie').fill('Nog bezig met typ');
    const refreshed = page.waitForResponse((r) => r.url().endsWith('/interventions'));
    await refreshNow(page);
    await refreshed;
    assert.equal(await page.getByLabel('Noteer iets bij deze interventie').inputValue(), 'Nog bezig met typ');
  });

  await t.test('ploegen: status, leden en gegevens op één plek', async () => {
    await nav('Ploegen');
    const post = page.getByRole('region', { name: 'Noord' });
    await choice('Status van Alfa').selectOption({ label: 'Beschikbaar in hulppost' });
    await status('Alfa: Beschikbaar in hulppost');
    await post.getByRole('button', { name: 'Alfa bewerken' }).first().click();
    const panel = page.getByRole('complementary', { name: 'Alfa bewerken' });
    await panel.getByLabel('Naam van het lid').fill('Testpersoon');
    await panel.getByLabel('Rol, niet verplicht').fill('Ploegleider');
    await panel.getByRole('button', { name: 'Lid toevoegen' }).click();
    await panel.getByText('Testpersoon (Ploegleider)').waitFor();
    await panel.getByRole('button', { name: 'Testpersoon verwijderen' }).click();
    await page.getByRole('button', { name: 'Ongedaan maken' }).click();
    await panel.getByText('Testpersoon (Ploegleider)').waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Opslaan' }).count(), 0, 'enkel als er iets te bewaren valt');
    await panel.getByLabel('Naam', { exact: true }).fill('Alfa 1');
    await panel.getByLabel('Ingezet op dit evenement').uncheck();
    await panel.getByRole('button', { name: 'Opslaan' }).click();
    await status('Alfa 1 opgeslagen');
    await page.getByRole('button', { name: 'Niet ingezet (1)' }).click();
    await page.getByRole('region', { name: 'Noord' }).getByText('Alfa 1').first().waitFor();
    const saved = (await s.teams()).find((x) => x.id === s.alfa);
    assert.deepEqual([saved.name, Number(saved.is_deployed), saved.members.length], ['Alfa 1', 0, 1]);
  });

  await t.test('nieuwe hulppost en ploeg', async () => {
    await page.getByRole('button', { name: 'Nieuwe hulppost' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Naam').fill('Oost');
    await dialog.getByRole('button', { name: 'Opslaan' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Nieuwe ploeg' }).click();
    await dialog.getByLabel('Naam').fill('Delta');
    await dialog.getByLabel('Hulppost').selectOption({ label: 'Oost' });
    await dialog.getByRole('button', { name: 'Aanmaken' }).click();
    await page.getByRole('button', { name: /^Ingezet/ }).click();
    await page.getByRole('region', { name: 'Oost' }).getByText('Delta').first().waitFor();
  });

  await t.test('logboek: noteren, zoeken en wissen', async () => {
    await nav('Logboek');
    await page.getByLabel('Nieuwe notitie').fill('Poort 3 is dicht');
    await page.getByLabel('Hoort bij (optioneel)').selectOption({ label: 'Charlie' });
    await page.getByRole('button', { name: 'Noteren' }).click();
    await page.getByRole('row', { name: /Poort 3 is dicht Charlie operator/ }).waitFor();
    await page.getByLabel('Zoek in het logboek').fill('poort');
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1);
    await page.getByRole('button', { name: 'Filters wissen' }).click();
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length > 5);
  });

  await t.test('statistieken kloppen met wat er gebeurde', async () => {
    await nav('Statistieken');
    await page.getByText('1 open, 1 gesloten').waitFor();
    await page.getByRole('row', { name: /Bravo 1/ }).waitFor();
    await page.getByText('Kinderdorp, tent 2').waitFor();
  });

  await t.test('een operator ziet de gegevens van het evenement, maar geen instellingen', async () => {
    await nav('Evenement');
    await page.getByText('Datum').waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Instellingen van dit evenement' }).count(), 0);
    await goto(`/nl/event/${s.eventId}?tab=event&section=delete`);
    await page.getByText('Datum').waitFor();
    assert.equal(await page.getByRole('button', { name: /verwijder/i }).count(), 0);
  });

  await t.test('valt de verbinding weg, dan blijft alles staan met een duidelijke waarschuwing', async () => {
    await goto(`/nl/event/${s.eventId}?tab=live`);
    await page.getByText('#2 Wespensteek').first().waitFor();
    await context.setOffline(true);
    await page.getByText('Geen verbinding met de server').waitFor();
    await page.getByText('#2 Wespensteek').first().waitFor();
    await choice('Urgentie van #2').selectOption('T1');
    await page.getByRole('alert').filter({ hasText: 'Geen antwoord van de server' }).waitFor();
    assert.equal(await choice('Urgentie van #2').inputValue(), '', 'toont niet iets wat niet bewaard is');
    await context.setOffline(false);
    await page.getByText('Verbinding hersteld').waitFor();
  });

  await t.test('er waren geen fouten in de browser', () => {
    assert.deepEqual(errors.filter((e) => !/Failed to fetch|NetworkError|ERR_INTERNET/.test(e)), []);
  });
});
