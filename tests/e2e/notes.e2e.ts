import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';
import { launchBrowser, openPage, PHONE, refreshNow } from '../helpers/browser.ts';

test('opmerkingen typen op het live bord', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const one = await s.intervention('Val van trap', { location: 'Podium', team_ids: [s.alfa] });
  const two = await s.intervention('Wespensteek', { location: 'Kinderdorp', team_ids: [s.bravo] });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const { page, context, errors, goto } = await openPage(browser, app.baseUrl, s.operator);
  const box = (number: number, on = page) => on.getByLabel(`Opmerking bij #${number}`).filter({ visible: true });
  const visible = (text: string, on = page) => on.getByText(text, { exact: true }).filter({ visible: true });
  const messages = async (id: number): Promise<string[]> => (await s.operator.ok('GET', `/api/interventions/${id}/messages`)).map((m: any) => m.message);
  const messagesUrl = /\/api\/interventions\/\d+\/messages$/;
  /** Elke opmerking doet er zo lang over om bewaard te raken. */
  const slow = (ms: number) => page.route(messagesUrl, async (route) => {
    if (route.request().method() === 'POST') await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });
  await goto(`/nl/event/${s.eventId}?tab=live`);

  await t.test('typen, Enter en meteen verder, ook als de server traag is', async () => {
    await slow(1500);
    await box(1).click();
    await page.keyboard.type('Bij bewustzijn');
    await page.keyboard.press('Enter');
    await visible('Bij bewustzijn').waitFor({ timeout: 700 });
    assert.equal(await box(1).inputValue(), '', 'het veld is meteen leeg');
    await page.keyboard.type('Ambulance niet nodig');
    await page.keyboard.press('Enter');
    await box(2).click();
    await page.keyboard.type('Geen allergie');
    await page.keyboard.press('Enter');
    await visible('Geen allergie').waitFor({ timeout: 700 });
    await page.getByText('Wordt bewaard…').first().waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes('Wordt bewaard…'));
    assert.deepEqual(await messages(one), ['Ambulance niet nodig', 'Bij bewustzijn'], 'in de volgorde waarin ze getypt zijn');
    assert.deepEqual(await messages(two), ['Geen allergie']);
    assert.equal(await visible('Bij bewustzijn').count(), 1, 'niet dubbel op het scherm');
    await page.unroute(messagesUrl);
  });

  await t.test('lege opmerking doet niets, Shift+Enter geeft een nieuwe regel', async () => {
    await box(2).press('Enter');
    await box(2).fill('Regel een');
    await box(2).press('Shift+Enter');
    await page.keyboard.type('regel twee');
    assert.equal(await box(2).inputValue(), 'Regel een\nregel twee');
    await page.getByRole('button', { name: 'Noteren' }).filter({ visible: true }).click();
    await page.waitForFunction(() => !document.body.innerText.includes('Wordt bewaard…'));
    assert.deepEqual(await messages(two), ['Regel een\nregel twee', 'Geen allergie']);
  });

  await t.test('van de ene interventie naar de andere: half getypte tekst blijft staan', async () => {
    await box(1).fill('Nog bezig');
    await box(2).fill('Ook bezig');
    await page.getByRole('button', { name: 'Gesloten (0)' }).click();
    await page.getByRole('button', { name: 'Open (2)' }).click();
    assert.deepEqual([await box(1).inputValue(), await box(2).inputValue()], ['Nog bezig', 'Ook bezig']);
    const nav = page.getByRole('navigation', { name: 'Onderdelen' });
    await nav.getByRole('link', { name: 'Interventies' }).click();
    await page.getByRole('article', { name: /Dossier/ }).waitFor();
    await nav.getByRole('link', { name: /Live bord/ }).click();
    assert.deepEqual([await box(1).inputValue(), await box(2).inputValue()], ['Nog bezig', 'Ook bezig']);
  });

  await t.test('je blijft in het veld als de rij verspringt of een collega ze sluit', async () => {
    await box(2).focus();
    await app.root.ok('PATCH', `/api/interventions/${two}`, { urgency: 'T1' });
    await refreshNow(page);
    await page.waitForFunction(() => [...document.querySelectorAll('tbody th[scope=row]')][0]?.textContent?.includes('#2'));
    await page.keyboard.type(', nog');
    assert.equal(await box(2).inputValue(), 'Ook bezig, nog');
    await app.root.ok('PATCH', `/api/interventions/${two}/teams/${s.bravo}`, { status_id: s.status.atPost });
    await refreshNow(page);
    await page.getByRole('button', { name: 'Open (1)' }).waitFor();
    await page.keyboard.type(' even');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.body.innerText.includes('#2 Wespensteek'));
    assert.equal((await messages(two))[0], 'Ook bezig, nog even');
  });

  await t.test('geen verbinding: de opmerking blijft staan en vertrekt vanzelf zodra het weer kan', async () => {
    await context.setOffline(true);
    await box(1).fill('Zonder net');
    await box(1).press('Enter');
    await page.getByText('Niet bewaard').filter({ visible: true }).waitFor();
    await visible('Zonder net').waitFor();
    await context.setOffline(false);
    await refreshNow(page);
    await page.waitForFunction(() => !document.body.innerText.includes('Niet bewaard'));
    await page.waitForFunction(() => !document.body.innerText.includes('Wordt bewaard…'));
    assert.equal((await messages(one)).filter((m) => m === 'Zonder net').length, 1);
  });

  await t.test('geweigerd door de server: opnieuw proberen of wissen', async () => {
    await page.route(messagesUrl, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Serverfout"}' }));
    for (const text of ['Moeilijk', 'Weg ermee']) {
      await box(1).fill(text);
      await box(1).press('Enter');
    }
    const failed = (text: string) => page.getByRole('listitem').filter({ hasText: text, visible: true });
    await failed('Weg ermee').getByRole('button', { name: 'Wissen' }).click();
    await page.unroute(messagesUrl);
    await failed('Moeilijk').getByRole('button', { name: 'Opnieuw' }).click();
    await page.waitForFunction(() => !document.body.innerText.includes('Niet bewaard'));
    await page.waitForFunction(() => !document.body.innerText.includes('Wordt bewaard…'));
    assert.equal((await messages(one))[0], 'Moeilijk');
    assert.ok(!(await messages(one)).includes('Weg ermee'));
  });

  await t.test('een opmerking van een collega verschijnt vanzelf; de rest staat in het dossier', async () => {
    await s.admin.ok('POST', `/api/interventions/${one}/messages`, { message: 'Van de collega' });
    await refreshNow(page);
    await visible('Van de collega').waitFor();
    const total = (await messages(one)).length;
    await page.getByRole('link', { name: `Alle ${total} opmerkingen` }).filter({ visible: true }).click();
    const file = page.getByRole('article', { name: 'Dossier van #1' });
    await file.getByText('Bij bewustzijn').waitFor();
    await file.getByLabel('Opmerking bij #1').fill('Vanuit het dossier');
    await file.getByLabel('Opmerking bij #1').press('Enter');
    await file.getByText('Vanuit het dossier').waitFor();
  });

  await t.test('twee wijzigingen tegelijk: geen enkele gaat verloren', async () => {
    const three = await s.intervention('Flauwte', { team_ids: [s.charlie] });
    await goto(`/nl/event/${s.eventId}?tab=live`);
    const select = (label: string) => page.getByLabel(label).filter({ visible: true });
    await select('Status van Charlie').waitFor();
    await page.route(/\/teams\/\d+$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await select('Status van Alfa').selectOption({ label: 'Aangekomen op interventie' });
    await select('Status van Charlie').selectOption({ label: 'Aangekomen op interventie' });
    await select('Urgentie van #3').selectOption('T2');
    await page.waitForTimeout(2500);
    const byId = new Map((await s.interventions()).map((i) => [i.id, i]));
    assert.deepEqual([byId.get(one).teams[0].status_name, byId.get(three).teams[0].status_name, byId.get(three).urgency],
      ['Aangekomen op interventie', 'Aangekomen op interventie', 'T2']);
    await page.unroute(/\/teams\/\d+$/);
  });

  await t.test('venster versmallen tijdens het typen: de tekst gaat mee', async () => {
    await box(1).fill('Half zin');
    await page.setViewportSize(PHONE);
    assert.equal(await box(1).inputValue(), 'Half zin');
    await box(1).fill('');
  });

  await t.test('op een gsm', async () => {
    const phone = await openPage(browser, app.baseUrl, s.operator, PHONE);
    await phone.goto(`/nl/event/${s.eventId}?tab=live`);
    await box(1, phone.page).fill('Vanop de gsm');
    await phone.page.getByRole('button', { name: 'Noteren' }).filter({ visible: true }).click();
    await visible('Vanop de gsm', phone.page).waitFor();
    assert.deepEqual(phone.errors, []);
    await phone.context.close();
  });

  await t.test('er waren geen fouten in de browser', async () => {
    await context.close();
    assert.deepEqual(errors.filter((e) => !/Failed to fetch|NetworkError|ERR_INTERNET/.test(e)), []);
  });
});
