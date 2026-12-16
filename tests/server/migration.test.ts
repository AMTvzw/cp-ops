import assert from 'node:assert/strict';
import test from 'node:test';
import { startApp } from '../helpers/app.ts';

/** De oudste databasevorm die nog in omloop kan zijn, met gegevens erin. */
const oldDatabase = async (db: any) => {
  await db.schema.createTable('users', (x: any) => { x.increments('id'); x.string('username').unique().notNullable(); x.string('password').notNullable(); x.string('role').notNullable(); });
  await db.schema.createTable('events', (x: any) => {
    x.increments('id');
    for (const c of ['name', 'date', 'end_date', 'location', 'organizer', 'contact_info']) x.string(c);
    x.text('description'); x.timestamp('created_at').defaultTo(db.fn.now());
  });
  const ref = (x: any, column: string, table: string) => x.integer(column).unsigned().references('id').inTable(table).onDelete('CASCADE');
  await db.schema.createTable('event_user_access', (x: any) => { x.increments('id'); ref(x, 'event_id', 'events'); ref(x, 'user_id', 'users'); });
  await db.schema.createTable('statuses', (x: any) => { x.increments('id'); ref(x, 'event_id', 'events'); x.string('name'); x.string('color'); x.integer('is_closed').defaultTo(0); });
  await db.schema.createTable('teams', (x: any) => { x.increments('id'); ref(x, 'event_id', 'events'); x.string('name'); x.string('type'); });
  await db.schema.createTable('interventions', (x: any) => {
    x.increments('id'); ref(x, 'event_id', 'events'); x.string('title'); x.string('location');
    x.timestamp('created_at').defaultTo(db.fn.now()); x.timestamp('closed_at').nullable();
  });
  await db.schema.createTable('intervention_teams', (x: any) => { ref(x, 'intervention_id', 'interventions'); ref(x, 'team_id', 'teams'); x.primary(['intervention_id', 'team_id']); });
  await db.schema.createTable('logs', (x: any) => { x.increments('id'); ref(x, 'event_id', 'events'); x.text('message'); x.timestamp('created_at').defaultTo(db.fn.now()); });

  await db('events').insert({ id: 1, name: 'Oud festival', date: '2025-01-01' });
  await db('users').insert({ id: 9, username: 'oude-viewer', password: 'x', role: 'VIEWER' });
  await db('event_user_access').insert({ event_id: 1, user_id: 9 });
  await db('statuses').insert([{ event_id: 1, name: 'Beschikbaar', color: '#000000' }, { event_id: 1, name: 'Onderweg', color: '#000000' }]);
  await db('teams').insert([{ id: 1, event_id: 1, name: 'Alfa', type: 'Terrein' }, { id: 2, event_id: 1, name: 'Bravo', type: 'Terrein' }]);
  await db('interventions').insert([{ id: 1, event_id: 1, title: 'Eerste' }, { id: 2, event_id: 1, title: 'Tweede' }]);
  await db('intervention_teams').insert({ intervention_id: 2, team_id: 1 });
  await db('logs').insert({ event_id: 1, message: 'Oude regel' });
};

test('een oude database krijgt de nieuwe kolommen en verliest niets', async (t) => {
  const app = await startApp(t, oldDatabase);
  const { root, db } = app;
  const get = (path: string) => root.ok('GET', `/api/events/1${path}`);

  await t.test('alle gegevens zijn er nog', async () => {
    assert.equal((await get('')).name, 'Oud festival');
    assert.deepEqual((await get('/teams')).map((x: any) => [x.name, Number(x.is_deployed), x.aid_post_name]), [['Alfa', 1, 'Algemene hulppost'], ['Bravo', 1, 'Algemene hulppost']]);
    const interventions = await get('/interventions');
    assert.deepEqual(interventions.map((x: any) => [x.intervention_number, x.title, x.urgency, x.teams.length]), [[1, 'Eerste', null, 0], [2, 'Tweede', null, 1]]);
    assert.deepEqual((await get('/logs')).items.map((x: any) => x.message), ['Oude regel']);
  });

  await t.test('statussen krijgen een betekenis en viewers een hulppost', async () => {
    assert.deepEqual((await get('/statuses')).map((x: any) => [x.name, Number(x.is_start), Number(x.is_busy)]), [['Beschikbaar', 1, 0], ['Onderweg', 0, 1]]);
    assert.ok((await db('event_user_access').first()).aid_post_id);
  });

  await t.test('nieuw werk lukt gewoon', async () => {
    await root.ok('POST', '/api/events/1/interventions', { title: 'Derde', urgency: 'T1', team_ids: [2] });
    assert.equal((await get('/interventions'))[2].intervention_number, 3);
  });

  await t.test('opnieuw starten verandert niets meer', async () => {
    const dump = async () => JSON.stringify(await Promise.all(['events', 'teams', 'interventions', 'statuses', 'aid_posts', 'team_types', 'team_current_statuses', 'settings', 'intervention_status_history'].map((x) => db(x).select())));
    const before = await dump();
    await app.restart();
    assert.equal(await dump(), before);
  });
});
