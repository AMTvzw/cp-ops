import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { PASSWORD } from './app.ts';
import type { Client } from './app.ts';

/**
 * Gebruikt de browser die al op de computer staat: Edge of Chrome. Niets extra te installeren.
 * Een andere browser kan met TEST_BROWSER=<pad naar het programma>.
 */
export const launchBrowser = async (): Promise<Browser> => {
  if (!fs.existsSync(path.join(process.cwd(), 'dist', 'index.html'))) {
    throw new Error('Geen dist-map: start de schermtests met "npm run test:e2e", dat bouwt de app eerst.');
  }
  const executablePath = process.env.TEST_BROWSER;
  if (executablePath) return chromium.launch({ executablePath });
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel });
    } catch {
      // Niet geïnstalleerd: probeer de volgende.
    }
  }
  throw new Error('Geen Edge of Chrome gevonden. Zet TEST_BROWSER op het pad van een Chromium-browser.');
};

export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };

/** Een aangemelde pagina die elke fout in de browser bijhoudt. */
export const openPage = async (browser: Browser, baseUrl: string, client: Client | null, viewport = DESKTOP) => {
  const context = await browser.newContext({ viewport, locale: 'nl-BE', timezoneId: 'Europe/Brussels', acceptDownloads: true });
  if (client) {
    const [name, ...value] = client.cookie().split('=');
    await context.addCookies([{ name, value: value.join('='), url: baseUrl }]);
  }
  // Webfonts zijn niet nodig om te testen en maken de tests afhankelijk van het internet.
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  // esbuild zet dit hulpje rond functies die we in de pagina uitvoeren.
  await context.addInitScript('globalThis.__name = (fn) => fn');
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // Een geweigerd verzoek staat ook in de console; dat is vaak net wat een test uitlokt.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text());
  });
  return { page, context, errors, goto: (url: string) => page.goto(`${baseUrl}${url}`) };
};

export const signIn = async (page: Page, baseUrl: string, username: string, password = PASSWORD) => {
  await page.goto(`${baseUrl}/nl/login`);
  await page.locator('input').first().fill(username);
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
};

/** Niet wachten op de volgende automatische verversing: dit is wat de app doet als het netwerk terugkomt. */
export const refreshNow = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

/** Niets mag buiten beeld vallen: zijwaarts schuiven is op een gsm onwerkbaar. */
export const assertFits = async (page: Page, where: string) => {
  const { wide, width, culprits } = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean => Boolean(el) && (/(auto|scroll|hidden)/.test(getComputedStyle(el!).overflowX) && el!.tagName !== 'BODY' && el!.id !== 'root' && !el!.className.toString().includes('min-h-screen') || scrolls(el!.parentElement));
    const culprits = [...document.querySelectorAll('#root *')]
      .filter((el) => el.getBoundingClientRect().right > width + 1 && el.getBoundingClientRect().width > 0 && !scrolls(el.parentElement))
      .slice(0, 3).map((el) => `${el.tagName} ${el.textContent?.slice(0, 40)}`);
    return { wide: document.documentElement.scrollWidth, width, culprits };
  });
  assert.ok(wide <= width + 1 && culprits.length === 0, `${where} is te breed: ${wide} > ${width}, ${culprits.join(' | ')}`);
};

export const assertTranslated = async (page: Page, where: string) => {
  const text = await page.locator('body').innerText();
  const keys = text.match(/\b(common|header|tab|dossier|timeline|teams|viewer|log|stats|event|board|dashboard|connection|role|account)\.[a-zA-Z][\w.]*/g);
  assert.equal(keys, null, `${where} toont een tekstsleutel: ${keys}`);
  assert.doesNotMatch(text, /\{\w+\}|undefined|NaN|\[object/, where);
};

const axeSource = fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
/** Contrast, namen van knoppen en velden, ...: de automatisch toetsbare regels van WCAG 2 AA. */
export const assertAccessible = async (page: Page, where: string) => {
  await page.evaluate(axeSource);
  const found = await page.evaluate(async () => {
    const result = await (window as any).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] });
    return result.violations.map((v: any) => `${v.id}: ${v.nodes.slice(0, 3).map((n: any) => `${n.target.join(' ')} ${n.any[0]?.message || ''}`).join(' | ')}`);
  });
  assert.deepEqual(found, [], where);
};

export type { BrowserContext, Page };
