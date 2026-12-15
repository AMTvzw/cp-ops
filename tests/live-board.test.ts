import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('live board: urgency, other services, release and timestamps', async (t) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cp-ops-live-board-'));
  process.env.DB_CLIENT = 'sqlite3';
  process.env.DB_FILENAME = path.join(tempDir, 'test.sqlite');
  process.env.DEFAULT_ROOT_USERNAME = 'root';
  process.env.DEFAULT_ROOT_PASSWORD = 'test-password';
  process.env.SESSION_SECRET = 'test-session-secret-test-session-secret';
  process.env.NODE_ENV = 'production';

  const [{ createApp }, dbModule] = await Promise.all([import('../server.ts'), import('../db.ts')]);
  const db = dbModule.default;
  const app = await createApp();
  const server = app.listen(0);
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.destroy();
    await fs.rm(tempDir, { recursive: true, force: true });
  });
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const client = () => {
    let cookie = '';
    return async (method: string, url: string, body?: unknown) => {
      const response = await fetch(`${baseUrl}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', Origin: baseUrl, ...(cookie ? { Cookie: cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: response.status, data: await response.json().catch(() => null) as any };
    };
  };

  const root = client();
  assert.equal((await root('POST', '/api/login', { username: 'root', password: 'test-password' })).status, 200);
  const eventId = (await root('POST', '/api/events', { name: 'Live', date: '2026-06-29' })).data.id;
  const teamId = (await root('POST', `/api/events/${eventId}/teams`, { name: 'Alfa', type: 'Terrein' })).data.id;
  const statuses = (await root('GET', `/api/events/${eventId}/statuses`)).data;
  const busy = statuses.find((s: any) => Number(s.is_busy) === 1);
  const list = async () => (await root('GET', `/api/events/${eventId}/interventions`)).data;
  const one = async (id: number) => (await list()).find((i: any) => i.id === id);

  // Urgentie: enkel T1, T2, T3 of niet bepaald.
  assert.equal((await root('POST', `/api/events/${eventId}/interventions`, { title: 'X', urgency: 'T9' })).status, 400);
  const id = (await root('POST', `/api/events/${eventId}/interventions`, { title: 'Wacht', urgency: 'T2' })).data.id;
  assert.equal((await one(id)).urgency, 'T2');
  assert.equal((await root('PATCH', `/api/interventions/${id}`, { urgency: 'T1' })).status, 200);
  assert.equal((await root('PATCH', `/api/interventions/${id}`, { urgency: { a: 1 } })).status, 400);
  let current = await one(id);
  assert.equal(current.urgency, 'T1');
  assert.equal(current.closed_at, null, 'editing a waiting intervention must not close it');
  assert.equal((await root('PATCH', `/api/interventions/${id}`, { title: 'Wacht nog' })).status, 200);
  current = await one(id);
  assert.equal(current.urgency, 'T1', 'urgency is untouched when not sent');
  assert.equal(current.closed_at, null);

  // Ploeg sturen en vrijgeven: de interventie blijft open.
  assert.equal((await root('PATCH', `/api/interventions/${id}`, { add_team_ids: [teamId], default_status_id: busy.id })).status, 200);
  assert.equal((await one(id)).teams.length, 1);
  assert.equal((await root('DELETE', `/api/interventions/${id}/teams/${teamId}`, { action: 'release' })).status, 200);
  current = await one(id);
  assert.equal(current.teams.length, 0);
  assert.equal(current.closed_at, null);

  // Radiofonisch op het terrein: ploeg vrij, interventie blijft open. Een eindstatus sluit ze wel.
  const radio = statuses.find((s: any) => Number(s.is_start) === 1 && Number(s.is_closed) !== 1);
  const final = statuses.find((s: any) => Number(s.is_closed) === 1);
  const otherTeamId = (await root('POST', `/api/events/${eventId}/teams`, { name: 'Bravo', type: 'Terrein' })).data.id;
  const field = (await root('POST', `/api/events/${eventId}/interventions`, { title: 'Terrein', status_id: busy.id, team_ids: [teamId, otherTeamId] })).data.id;
  const setStatus = (team: number, status: any) => root('PATCH', `/api/interventions/${field}/teams/${team}`, { status_id: status.id });
  assert.equal((await setStatus(teamId, radio)).status, 200);
  assert.deepEqual((await one(field)).teams.map((x: any) => x.id), [otherTeamId]);
  assert.equal((await setStatus(otherTeamId, radio)).status, 200);
  assert.equal((await one(field)).teams.length, 0);
  assert.equal((await one(field)).closed_at, null, 'stays open until someone closes it');
  assert.equal((await root('PATCH', `/api/interventions/${field}`, { add_team_ids: [teamId], default_status_id: busy.id })).status, 200);
  assert.equal((await setStatus(teamId, final)).status, 200);
  assert((await one(field)).closed_at, 'final status still closes it');
  const manual = (await root('POST', `/api/events/${eventId}/interventions`, { title: 'Manueel' })).data.id;
  assert.equal((await root('PATCH', `/api/interventions/${manual}/close-empty`, {})).status, 200);
  assert((await one(manual)).closed_at);

  // Andere diensten.
  const service = (name: string, state: unknown, as = root) => as('PUT', `/api/interventions/${id}/services/${name}`, { state });
  assert.equal((await service('police', 'requested')).status, 200);
  assert.equal((await service('police', 'on_scene')).status, 200);
  assert.equal((await service('fire', 'requested')).status, 200);
  assert.equal((await service('fire', null)).status, 200);
  assert.equal((await service('pizza', 'requested')).status, 400);
  assert.equal((await service('constructor', 'requested')).status, 400);
  assert.equal((await service('police', 'hacked')).status, 400);
  const both = await Promise.all([service('security', 'requested'), service('security', 'requested')]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  current = await one(id);
  assert.deepEqual(current.services.map((s: any) => [s.service, s.state]).sort(), [['police', 'on_scene'], ['security', 'requested']]);

  // Aantallen op het startscherm.
  const overview = (await root('GET', '/api/events')).data.find((e: any) => e.id === eventId);
  assert.deepEqual(overview.counts, { interventions: 3, open: 1, waiting: 1, teams: 2, free_teams: 2 });

  // Operator zonder toegang tot dit evenement mag niets wijzigen; een viewer evenmin.
  for (const role of ['OPERATOR', 'VIEWER']) {
    assert.equal((await root('POST', '/api/users', { username: role, password: 'test-password-1', role })).status, 200);
    const other = client();
    assert.equal((await other('POST', '/api/login', { username: role, password: 'test-password-1' })).status, 200);
    assert.equal((await service('police', null, other)).status, 403);
    assert.equal((await other('PATCH', `/api/interventions/${id}`, { urgency: 'T3' })).status, 403);
  }
  assert.equal((await client()('PUT', `/api/interventions/${id}/services/police`, { state: null })).status, 403);

  // Databaseklok loopt 2 uur voor: nieuwe rijen gebruiken hun eigen tijdstip, oude rijen de eerste status.
  const ahead = new Date(Date.now() + 2 * 3600_000).toISOString();
  await db('interventions').where({ id }).update({ created_at: ahead });
  assert((await one(id)).open_seconds < 60);
  assert(Math.abs(Date.parse((await one(id)).created_at) - Date.now()) < 60_000);
  const start = Date.now() - 10 * 60_000;
  await db('interventions').where({ id }).update({ created_at_ms: null });
  await db('intervention_status_history').where({ intervention_id: id }).update({ started_at_ms: start });
  const old = await one(id);
  assert(old.open_seconds >= 595 && old.open_seconds <= 660, `open_seconds was ${old.open_seconds}`);

  // Logboek gebruikt ook het eigen tijdstip.
  await db('logs').where({ event_id: eventId }).update({ created_at: ahead });
  const logs = (await root('GET', `/api/events/${eventId}/logs?limit=100`)).data.items;
  assert(logs.length > 5 && logs.every((l: any) => Date.parse(l.created_at) <= Date.now()));

  // Verwijderen neemt de diensten mee.
  assert.equal((await root('DELETE', `/api/interventions/${id}`)).status, 200);
  assert.equal((await db('intervention_services')).length, 0);
});

test('event phase and dates on the start screen', async () => {
  const { eventDay, eventPhase, formatEventDates, todayKey } = await import('../src/utils/eventDates.ts');
  const { nl } = await import('date-fns/locale');
  const event = (date: string, end_date = '', open = 0) => ({ date, end_date, counts: { open } });
  assert.equal(eventPhase(event('2026-12-15'), '2026-12-15'), 'current');
  assert.equal(eventPhase(event('2026-12-14', '2026-12-16'), '2026-12-15'), 'current');
  assert.equal(eventPhase(event('2026-12-16'), '2026-12-15'), 'planned');
  assert.equal(eventPhase(event('2026-12-14'), '2026-12-15'), 'past');
  assert.equal(eventPhase(event('2026-12-14', '', 2), '2026-12-15'), 'current', 'runs past midnight with open interventions');
  assert.equal(eventPhase(event('2026-12-10', '', 2), '2026-12-15'), 'past');
  assert.deepEqual(eventDay(event('2026-12-14', '2026-12-16'), '2026-12-15'), { day: 2, total: 3 });
  assert.equal(eventDay(event('2026-12-15'), '2026-12-15'), null);
  assert.equal(formatEventDates(event('2026-07-15', '2026-07-31'), nl, 'tot'), '15 tot 31 juli 2026');
  assert.equal(formatEventDates(event('2026-06-30', '2026-07-02'), nl, 'tot'), '30 juni tot 2 juli 2026');
  assert.equal(formatEventDates(event('2026-12-31', '2027-01-01'), nl, 'tot'), '31 december 2026 tot 1 januari 2027');
  assert.equal(todayKey('Europe/Brussels', new Date('2026-12-14T23:30:00Z')), '2026-12-15');
});
