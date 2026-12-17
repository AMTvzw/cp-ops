import assert from 'node:assert/strict';
import test from 'node:test';
import { createScenario, dateKey, startApp } from '../helpers/app.ts';

test('evenementen', async (t) => {
  const app = await startApp(t);
  const s = await createScenario(app);
  const { root } = app;

  await t.test('een nieuw evenement heeft statussen, ploegsoorten en een hulppost', async () => {
    const { id } = await root.ok('POST', '/api/events', { name: 'Nieuw', date: '2026-01-01' });
    assert.equal((await root.get(`/api/events/${id}/statuses`)).data.length, 6);
    assert.deepEqual((await root.get(`/api/events/${id}/team-types`)).data.map((x: any) => x.name), ['DGH', 'Dienstleiding', 'Interventie', 'NDPA', 'Terrein']);
    assert.deepEqual((await root.get(`/api/events/${id}/aid-posts`)).data.map((x: any) => x.name), ['Algemene hulppost']);
    for (const body of [{}, { name: 'X' }, { name: ' ', date: '2026-01-01' }, { name: {}, date: '2026-01-01' }]) {
      assert.equal((await root.post('/api/events', body)).status, 400, JSON.stringify(body));
    }
  });

  await t.test('gegevens aanpassen', async () => {
    const body = { name: 'Testfestival', date: dateKey(), end_date: dateKey(1), location: ' Park ', organizer: 'Stad', contact_info: '', description: 'Info' };
    await s.admin.ok('PATCH', s.event, body);
    const event = await root.ok('GET', s.event);
    assert.deepEqual([event.location, event.contact_info, event.description], ['Park', null, 'Info']);
    assert.equal((await s.admin.patch(s.event, { ...body, name: '' })).status, 400);
    assert.equal((await s.admin.patch(s.event, { ...body, date: '' })).status, 400);
    assert.equal((await s.admin.patch('/api/events/99999', body)).status, 404);
  });

  await t.test('het startscherm telt juist', async () => {
    await s.intervention('Wacht');
    await s.intervention('Bezig', { team_ids: [s.alfa] });
    const closed = await s.intervention('Dicht');
    await root.ok('PATCH', `/api/interventions/${closed}/close-empty`);
    await root.ok('PATCH', `/api/teams/${s.charlie}`, { is_deployed: false });
    const events = await s.operator.ok('GET', '/api/events');
    assert.equal(events.length, 1, 'een operator ziet enkel het eigen evenement');
    assert.deepEqual(events[0].counts, { interventions: 3, open: 2, waiting: 1, teams: 3, free_teams: 1 });
  });

  await t.test('toegang: een viewer heeft een hulppost van dit evenement nodig', async () => {
    const put = (assignments: unknown) => s.admin.put(`${s.event}/assignments`, { assignments });
    const { id: viewer } = s.users.viewer;
    const { id: operator } = s.users.operator;
    assert.equal((await put([{ user_id: viewer, aid_post_id: null }])).status, 400);
    assert.equal((await put([{ user_id: operator, aid_post_id: 99999 }])).status, 400);
    assert.equal((await s.operator.get(s.event)).status, 200, 'een geweigerde wijziging verandert niets');
    assert.equal((await put([{ user_id: viewer, aid_post_id: s.south }, { user_id: s.users.admin.id }])).status, 200);
    const assigned = await root.ok('GET', `${s.event}/assignments`);
    assert.deepEqual(assigned.map((x: any) => [x.username, Number(x.aid_post_id)]), [['viewer', s.south]]);
    assert.equal((await s.operator.get(s.event)).status, 403, 'toegang is meteen weg');
  });

  await t.test('een evenement dat niet bestaat, geeft "bestaat niet" en geen serverfout', async () => {
    const missing = 999999;
    const calls: [string, string, unknown?][] = [
      ['GET', `/api/events/${missing}`], ['GET', `/api/events/${missing}/interventions`], ['GET', `/api/events/${missing}/teams`],
      ['POST', `/api/events/${missing}/logs`, { message: 'x' }], ['POST', `/api/events/${missing}/interventions`, { title: 'x' }],
      ['POST', `/api/events/${missing}/teams`, { name: 'x', type: 'Terrein' }], ['POST', `/api/events/${missing}/aid-posts`, { name: 'x' }],
    ];
    for (const [method, path, body] of calls) {
      assert.equal((await app.root[method === "GET" ? "get" : "post"](path, body as any)).status, 404, `${method} ${path}`);
      // Wie geen beheerder is, leert niet of het evenement bestaat.
      assert.equal((await s.operator[method === "GET" ? "get" : "post"](path, body as any)).status, 403, `${method} ${path} als operator`);
    }
  });

  await t.test('eventmelding', async () => {
    const send = (body: object) => s.admin.post(`${s.event}/announcement`, { message: 'Onweer op komst', bg_color: '#ef4444', is_active: true, ...body });
    assert.equal((await send({})).status, 200);
    assert.equal((await s.viewer.get(`${s.event}/announcement`)).data.message, 'Onweer op komst');
    assert.equal((await send({ message: 5 })).status, 400);
    assert.equal((await send({ message: 'x'.repeat(2001) })).status, 400);
  });

  await t.test('verwijderen vraagt de exacte naam en neemt alles mee', async () => {
    assert.equal((await root.del(s.event)).status, 400);
    assert.equal((await root.del(s.event, { confirm_name: 'testfestival' })).status, 400);
    await root.ok('DELETE', s.event, { confirm_name: 'Testfestival' });
    assert.equal((await root.get(s.event)).status, 404);
    for (const table of ['interventions', 'teams', 'statuses', 'aid_posts', 'logs', 'event_user_access', 'team_types', 'event_announcements', 'team_current_statuses']) {
      assert.equal((await app.db(table).where({ event_id: s.eventId })).length, 0, `${table} bevat nog gegevens`);
    }
    for (const table of ['team_members', 'intervention_teams', 'intervention_status_history', 'intervention_messages', 'intervention_services']) {
      const left = await app.db(table).whereNotIn(table === 'team_members' ? 'team_id' : 'intervention_id',
        app.db(table === 'team_members' ? 'teams' : 'interventions').select('id'));
      assert.equal(left.length, 0, `${table} bevat nog gegevens`);
    }
  });
});
