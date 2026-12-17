import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { testDatabase } from './environment.ts';

export const ROOT = { username: 'root', password: 'test-password' };
export const PASSWORD = 'Test-wachtwoord-1';

export interface Reply {
  status: number;
  data: any;
  text: string;
  headers: Headers;
}
export type Client = ReturnType<typeof createClient>;
type Role = 'ROOT' | 'ADMIN' | 'OPERATOR' | 'VIEWER';

/** Een "browser" met eigen sessiecookie. */
const createClient = (baseUrl: string) => {
  let cookie = '';
  const request = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> => {
    const response = await fetch(`${baseUrl}${url}`, {
      method,
      headers: {
        Origin: baseUrl,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Een vergeten foutafhandeling laat een request hangen: liever snel falen.
      signal: AbortSignal.timeout(5000),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await response.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      // Geen JSON, bijvoorbeeld een export.
    }
    return { status: response.status, data, text, headers: response.headers };
  };
  return {
    get: (url: string) => request('GET', url),
    post: (url: string, body: unknown = {}) => request('POST', url, body),
    put: (url: string, body: unknown = {}) => request('PUT', url, body),
    patch: (url: string, body: unknown = {}) => request('PATCH', url, body),
    del: (url: string, body: unknown = {}) => request('DELETE', url, body),
    request,
    cookie: () => cookie,
    setCookie: (value: string) => { cookie = value; },
    /** Zelfde als een verzoek, maar faalt meteen als de server het weigert. */
    ok: async (method: string, url: string, body?: unknown) => {
      const reply = await request(method, url, body);
      assert.equal(reply.status, 200, `${method} ${url}: ${reply.status} ${reply.text.slice(0, 200)}`);
      return reply.data;
    },
  };
};

export const dateKey = (offsetDays = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
};

/** Start de echte app op een lege wegwerpdatabase. Eén keer per testbestand oproepen. */
export const startApp = async (t: TestContext | { after: (fn: () => Promise<void>) => void }, prepare?: (db: any) => Promise<void>) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-ops-test-'));
  const database = testDatabase(tempDir);
  Object.assign(process.env, {
    ...database.env,
    NODE_ENV: 'production',
    DEFAULT_ROOT_USERNAME: ROOT.username,
    DEFAULT_ROOT_PASSWORD: ROOT.password,
    SESSION_SECRET: 'test-session-secret-test-session-secret',
    SESSION_COOKIE_SECURE: 'false',
    UPLOAD_DIR: path.join(tempDir, 'uploads'),
    UPLOAD_STORAGE: 'fs',
    // Leeg, zodat een waarde uit `.env` nooit meespeelt.
    REDIS_URL: '', PUBLIC_ORIGIN: '', APP_ORIGIN: '', ALLOWED_ORIGINS: '', VERCEL: '',
  });

  let admin: any = null;
  if (database.mysql) {
    const { default: knex } = await import('knex');
    admin = knex({ client: 'mysql2', connection: database.mysql.url });
    await admin.raw('CREATE DATABASE ??', [database.mysql.name]);
  }

  const { default: db } = await import('../../db.ts');
  let server: any = null;
  // Meteen registreren: ook als het opstarten mislukt, ruimt de test op.
  t.after(async () => {
    server?.closeAllConnections();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.destroy();
    if (admin) {
      await admin.raw('DROP DATABASE ??', [database.mysql!.name]);
      await admin.destroy();
    }
    // Windows geeft bestanden soms pas even later vrij.
    await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await prepare?.(db);
  const { createApp } = await import('../../server.ts');
  const app = await createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const login = async (username: string, password = PASSWORD) => {
    const client = createClient(baseUrl);
    await client.ok('POST', '/api/login', { username, password });
    return client;
  };
  const root = await login(ROOT.username, ROOT.password);

  const addUser = async (username: string, role: Role, password = PASSWORD) => {
    const { id } = await root.ok('POST', '/api/users', { username, password, role, language_code: 'nl' });
    return { id: Number(id), username };
  };

  const { withInitLock } = await import('../../db.ts');
  return { app, restart: createApp, withInitLock, db, baseUrl, root, login, addUser, anonymous: () => createClient(baseUrl) };
};

export type TestApp = Awaited<ReturnType<typeof startApp>>;

/**
 * Een evenement dat vandaag loopt, met twee hulpposten, drie ploegen en een gebruiker per rol:
 * Alfa en Bravo bij Noord, Charlie bij Zuid; de viewer hoort bij Noord.
 */
export const createScenario = async ({ root, addUser, login }: TestApp, prefix = '') => {
  const eventId = Number((await root.ok('POST', '/api/events', { name: `${prefix}Testfestival`, date: dateKey(), end_date: dateKey(1) })).id);
  const event = `/api/events/${eventId}`;
  const post = async (name: string) => Number((await root.ok('POST', `${event}/aid-posts`, { name, location: `Ingang ${name}` })).id);
  const north = await post('Noord');
  const south = await post('Zuid');
  const team = async (name: string, aid_post_id: number) =>
    Number((await root.ok('POST', `${event}/teams`, { name, type: 'Terrein', aid_post_id })).id);
  const alfa = await team('Alfa', north);
  const bravo = await team('Bravo', north);
  const charlie = await team('Charlie', south);

  const users = {
    admin: await addUser(`${prefix}admin`, 'ADMIN'),
    operator: await addUser(`${prefix}operator`, 'OPERATOR'),
    outsider: await addUser(`${prefix}outsider`, 'OPERATOR'),
    viewer: await addUser(`${prefix}viewer`, 'VIEWER'),
  };
  await root.ok('PUT', `${event}/assignments`, {
    assignments: [{ user_id: users.operator.id, aid_post_id: null }, { user_id: users.viewer.id, aid_post_id: north }],
  });

  const statuses: any[] = await root.ok('GET', `${event}/statuses`);
  const status = (name: string) => {
    const found = statuses.find((s) => s.name === name);
    assert(found, `status ${name}`);
    return Number(found.id);
  };

  return {
    eventId, event, north, south, alfa, bravo, charlie, users, statuses,
    status: {
      free: status('Beschikbaar in hulppost'),
      radio: status('Radiofonisch op het terrein'),
      left: status('Vertrokken op interventie'),
      arrived: status('Aangekomen op interventie'),
      toPost: status('Vertrokken naar de hulppost'),
      atPost: status('Aangekomen in de hulppost'),
    },
    admin: await login(users.admin.username),
    operator: await login(users.operator.username),
    outsider: await login(users.outsider.username),
    viewer: await login(users.viewer.username),
    intervention: async (title: string, body: Record<string, unknown> = {}) =>
      Number((await root.ok('POST', `${event}/interventions`, { title, ...body })).id),
    interventions: async (client: Client = root): Promise<any[]> => client.ok('GET', `${event}/interventions`),
    teams: async (client: Client = root): Promise<any[]> => client.ok('GET', `${event}/teams`),
    logs: async (query = ''): Promise<any[]> => (await root.ok('GET', `${event}/logs?limit=100${query}`)).items,
  };
};

export type Scenario = Awaited<ReturnType<typeof createScenario>>;

/**
 * Instellingen voor de app als apart proces, op een wegwerpdatabase in `dir`.
 * Alles staat expliciet, ook leeg, zodat niets uit `.env` meespeelt.
 */
export const serverProcessEnv = (dir: string, port: number) => ({
  PATH: process.env.PATH || '', SYSTEMROOT: process.env.SYSTEMROOT || '',
  NODE_ENV: 'production', PORT: String(port), LISTEN_HOST: '127.0.0.1',
  SESSION_SECRET: 'proces-test-proces-test-proces-test-proces', SESSION_COOKIE_SECURE: 'false',
  DB_CLIENT: 'sqlite3', DB_FILENAME: path.join(dir, 'db.sqlite'), DB_URL: '', DB_HOST: '', DB_SSL: '',
  UPLOAD_DIR: path.join(dir, 'uploads'), UPLOAD_STORAGE: 'fs',
  DEFAULT_ROOT_USERNAME: ROOT.username, DEFAULT_ROOT_PASSWORD: ROOT.password,
  REDIS_URL: '', PUBLIC_ORIGIN: '', APP_ORIGIN: '', ALLOWED_ORIGINS: '', VERCEL: '',
});
