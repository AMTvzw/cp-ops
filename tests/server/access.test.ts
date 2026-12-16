import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, startApp } from '../helpers/app.ts';

/**
 * Wie mag wat? Elke route van de server staat hier. Een nieuwe route zonder regel laat de
 * laatste test falen, zodat niemand de rechten kan vergeten.
 *   public  iedereen
 *   login   elke aangemelde gebruiker
 *   event   enkel wie toegang heeft tot het evenement, ook viewers
 *   ops     enkel wie toegang heeft en geen viewer is
 *   admin   enkel ADMIN en ROOT
 */
type Rule = 'public' | 'login' | 'event' | 'ops' | 'admin';
const RULES: Record<string, Rule> = {
  'POST /api/login': 'public',
  'POST /api/logout': 'public',
  'GET /api/settings': 'public',
  'GET /api/uploads/:id': 'public',
  'GET /api/me': 'login',
  'GET /api/languages': 'login',
  'GET /api/translations': 'login',
  'POST /api/users/me/language': 'login',
  'POST /api/users/me/password': 'login',
  'GET /api/events': 'login',
  'GET /api/events/:id': 'event',
  'GET /api/events/:id/announcement': 'event',
  'GET /api/events/:id/announcement/stream': 'event',
  'GET /api/events/:id/statuses': 'event',
  'GET /api/events/:id/aid-posts': 'event',
  'GET /api/events/:id/team-types': 'event',
  'GET /api/events/:id/teams': 'event',
  'GET /api/events/:id/interventions': 'event',
  'GET /api/interventions/:id/messages': 'event',
  'GET /api/announcements': 'ops',
  'POST /api/events/:id/announcement': 'ops',
  'POST /api/events/:id/aid-posts': 'ops',
  'PATCH /api/aid-posts/:id': 'ops',
  'POST /api/events/:id/teams': 'ops',
  'PATCH /api/teams/:id': 'ops',
  'POST /api/teams/:id/members': 'ops',
  'DELETE /api/members/:id': 'ops',
  'PATCH /api/teams/:id/status': 'ops',
  'POST /api/events/:id/interventions': 'ops',
  'PATCH /api/interventions/:id': 'ops',
  'PATCH /api/interventions/:id/close-empty': 'ops',
  'PUT /api/interventions/:id/services/:service': 'ops',
  'PATCH /api/interventions/:id/teams/:teamId': 'ops',
  'DELETE /api/interventions/:id/teams/:teamId': 'ops',
  'POST /api/interventions/:id/messages': 'ops',
  'GET /api/events/:id/logs': 'ops',
  'GET /api/events/:id/log-users': 'ops',
  'POST /api/events/:id/logs': 'ops',
  'GET /api/users': 'admin',
  'POST /api/users': 'admin',
  'PATCH /api/users/:id': 'admin',
  'DELETE /api/users/:id': 'admin',
  'GET /api/admin/languages': 'admin',
  'POST /api/admin/languages': 'admin',
  'PATCH /api/admin/languages/:code': 'admin',
  'GET /api/admin/translations/:code': 'admin',
  'PUT /api/admin/translations/:code': 'admin',
  'GET /api/admin/translations/extract-literals': 'admin',
  'POST /api/announcements': 'admin',
  'POST /api/events': 'admin',
  'PATCH /api/events/:id': 'admin',
  'DELETE /api/events/:id': 'admin',
  'GET /api/events/:id/assignments': 'admin',
  'PUT /api/events/:id/assignments': 'admin',
  'GET /api/events/:id/export': 'admin',
  'POST /api/events/:id/statuses': 'admin',
  'PATCH /api/statuses/:id': 'admin',
  'DELETE /api/statuses/:id': 'admin',
  'POST /api/events/:id/team-types': 'admin',
  'PATCH /api/team-types/:id': 'admin',
  'DELETE /api/team-types/:id': 'admin',
  'DELETE /api/teams/:id': 'admin',
  'DELETE /api/interventions/:id': 'admin',
  'POST /api/settings': 'admin',
  'POST /api/settings/logo-upload': 'admin',
};
/** Een gewone lijst van globale meldingen: niet aan één evenement gebonden. */
/** Geldige inhoud waar de server die eerst nakijkt: de weigering moet over de rechten gaan. */
const bodyFor = (route: string, statusId: number) => {
  if (route.endsWith('/members')) return { name: 'Indringer' };
  if (route.endsWith('/messages')) return { message: 'Indringer' };
  if (route.endsWith('/status') || route === 'PATCH /api/interventions/:id/teams/:teamId') return { status_id: statusId };
  return {};
};
const NOT_EVENT_BOUND = new Set(['GET /api/announcements']);

test('rechten per rol', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const interventionId = await s.intervention('Enkelverzwikking', { team_ids: [s.alfa] });
  const { id: memberId } = await app.root.ok('POST', `/api/teams/${s.alfa}/members`, { name: 'Testpersoon' });
  const [teamType] = await app.root.ok('GET', `${s.event}/team-types`);

  const idFor = (path: string) =>
    path.includes('/interventions/:id') ? interventionId
      : path.includes('/aid-posts/:id') ? s.north
        : path.includes('/team-types/:id') ? teamType.id
          : path.includes('/teams/:id') ? s.alfa
            : path.includes('/members/:id') ? memberId
              : path.includes('/statuses/:id') ? s.status.free
                : path.includes('/users/:id') ? s.users.admin.id
                  : s.eventId;
  const call = (client: typeof app.root, route: string) => {
    const [method, path] = route.split(' ');
    const url = path
      .replace(':teamId', String(s.alfa)).replace(':service', 'police').replace(':code', 'nl')
      .replace(':id', String(idFor(path)));
    return client.request(method, url, method === 'GET' ? undefined : bodyFor(route, s.status.left));
  };
  const refused = async (client: typeof app.root, route: string, who: string) => {
    const { status } = await call(client, route);
    assert.ok([401, 403].includes(status), `${who} mag ${route} niet, maar kreeg ${status}`);
  };

  for (const [route, rule] of Object.entries(RULES)) {
    if (rule === 'public') continue;
    await t.test(`${route} (${rule})`, async () => {
      await refused(app.anonymous(), route, 'Wie niet aangemeld is');
      if (rule === 'ops' || rule === 'admin') await refused(s.viewer, route, 'Een viewer');
      if (rule === 'admin') await refused(s.operator, route, 'Een operator');
      if ((rule === 'event' || rule === 'ops') && !NOT_EVENT_BOUND.has(route)) {
        await refused(s.outsider, route, 'Een operator van een ander evenement');
      }
    });
  }

  await t.test('elke route van de server heeft een regel', () => {
    const routes = (app.app as any)._router.stack
      .filter((layer: any) => layer.route && layer.route.path.startsWith('/api/') && layer.route.path !== '/api/*')
      .flatMap((layer: any) => Object.keys(layer.route.methods).map((m) => `${m.toUpperCase()} ${layer.route.path}`));
    assert.deepEqual(routes.filter((r: string) => !RULES[r]), [], 'routes zonder regel');
    assert.deepEqual(Object.keys(RULES).filter((r) => !routes.includes(r)), [], 'regels zonder route');
  });

  await t.test('operator en viewer mogen enkel tijdens het evenement binnen', async () => {
    const open = async (client: typeof app.root, date: string, end: string) => {
      await app.db('events').where({ id: s.eventId }).update({ date, end_date: end });
      return (await client.get(s.event)).status;
    };
    const { dateKey } = await import('../helpers/app.ts');
    assert.equal(await open(s.operator, dateKey(1), dateKey(2)), 403, 'nog niet begonnen');
    assert.equal(await open(s.viewer, dateKey(-2), dateKey(0)), 200, 'laatste dag');
    assert.equal(await open(s.operator, dateKey(-2), dateKey(-1)), 200, 'operator: nog één dag na het einde');
    assert.equal(await open(s.viewer, dateKey(-2), dateKey(-1)), 403, 'viewer: gedaan na het einde');
    assert.equal(await open(s.operator, dateKey(-5), dateKey(-2)), 403);
    assert.equal(await open(s.admin, dateKey(-5), dateKey(-2)), 200, 'beheerder: altijd');
  });
});
