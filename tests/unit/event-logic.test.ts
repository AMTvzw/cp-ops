import assert from 'node:assert/strict';
import test from 'node:test';
import { eventStats, interventionDays } from '../../src/utils/eventStats.ts';
import { buildTimeline } from '../../src/utils/timeline.ts';
import { teamRows, viewerCards } from '../../src/utils/teamRows.ts';

const at = (iso: string) => Date.parse(iso);
const step = (team_id: number, status_name: string, start: string, end: string | null, extra = {}) => ({
  id: at(start) + team_id, team_id, team_name: `Ploeg ${team_id}`, status_id: 1, status_name, started_at: start,
  started_at_ms: at(start), ended_at: end, ended_at_ms: end ? at(end) : null, ...extra,
});
const intervention = (id: number, created: string, more: Record<string, unknown> = {}): any => ({
  id, intervention_number: id, title: `Interventie ${id}`, location: '', created_at: created, created_at_ms: at(created), closed_at: null,
  urgency: null, services: [], teams: [], team_history: [], ...more,
});
const team = (id: number, more: Record<string, unknown> = {}): any => ({
  id, name: `Ploeg ${id}`, type: 'Terrein', is_deployed: 1, aid_post_id: 1, members: [],
  current_status_id: 1, current_status_name: 'Beschikbaar', current_status_updated_at_ms: at('2026-06-01T10:00:00Z'), ...more,
});

test('statistieken', async (t) => {
  const list = [
    intervention(1, '2026-06-01T18:10:00Z', { // 20u10 in België
      location: ' Foodzone ', urgency: 'T1', closed_at: '2026-06-01T18:40:00Z',
      team_history: [step(1, 'Vertrokken', '2026-06-01T18:12:00Z', '2026-06-01T18:40:00Z')],
    }),
    intervention(2, '2026-06-01T23:30:00Z', { // 1u30, dus al 2 juni
      location: 'Foodzone', urgency: 'T3', closed_at: '2026-06-01T23:40:00Z',
      team_history: [step(1, 'Vertrokken', '2026-06-01T23:36:00Z', '2026-06-01T23:38:00Z'), step(2, 'Vertrokken', '2026-06-01T23:38:00Z', '2026-06-01T23:40:00Z')],
    }),
    intervention(3, '2026-06-01T18:50:00Z'),
  ];
  const stats = (day: string | null) => eventStats(list, { day, timeZone: 'Europe/Brussels', now: at('2026-06-02T00:00:00Z') });

  await t.test('dagen volgen de tijdzone van het evenement', () => {
    assert.deepEqual(interventionDays(list, 'Europe/Brussels'), ['2026-06-01', '2026-06-02']);
    assert.deepEqual([stats('2026-06-01').total, stats('2026-06-02').total, stats(null).total], [2, 1, 3]);
    assert.deepEqual([stats(null).open, stats(null).closed], [1, 2]);
  });
  await t.test('uren lopen door over middernacht, zonder gaten', () => {
    assert.deepEqual(stats(null).perHour, [[20, 2], [21, 0], [22, 0], [23, 0], [0, 0], [1, 1]]);
    assert.deepEqual(stats(null).busiest, { hour: 20, count: 2 });
  });
  await t.test('mediaan en langste, enkel waar er cijfers zijn', () => {
    assert.deepEqual(stats(null).dispatch, { median: 240, longest: 360 });
    assert.deepEqual(stats(null).duration, { median: 1200, longest: 1800 });
    const old = eventStats([{ ...list[0], created_at_ms: null }], { day: null, timeZone: 'Europe/Brussels', now: 0 });
    assert.equal(old.dispatch, null, 'van oude interventies kennen we het juiste meldingsuur niet');
  });
  await t.test('urgentie, plaatsen en belasting per ploeg', () => {
    assert.deepEqual(stats(null).urgency, [['T1', 1], ['T2', 0], ['T3', 1], ['none', 1]]);
    assert.deepEqual(stats(null).locations, [['Foodzone', 2], ['', 1]]);
    assert.deepEqual(stats(null).teams, [{ id: 1, name: 'Ploeg 1', interventions: 2, seconds: 1800 }, { id: 2, name: 'Ploeg 2', interventions: 1, seconds: 120 }]);
  });
  await t.test('een leeg evenement geeft geen onzin', () => {
    const empty = eventStats([], { day: null, timeZone: 'Europe/Brussels', now: 0 });
    assert.deepEqual([empty.total, empty.perHour, empty.busiest, empty.dispatch, empty.duration], [0, [], null, null, null]);
  });
});

test('verloop van een interventie', () => {
  const lines = buildTimeline(intervention(1, '2026-06-01T10:00:00Z', {
    closed_at: '2026-06-01T10:30:00Z',
    services: [{ service: 'police', state: 'on_scene', requested_at_ms: at('2026-06-01T10:05:00Z'), on_scene_at_ms: at('2026-06-01T10:15:00Z') }],
    team_history: [
      step(1, 'Vertrokken', '2026-06-01T10:02:00Z', '2026-06-01T10:10:00Z'),
      step(1, 'Aangekomen', '2026-06-01T10:10:00Z', '2026-06-01T10:20:00Z'),
      step(2, 'Vertrokken', '2026-06-01T10:21:00Z', '2026-06-01T10:30:00Z'),
    ],
  }), [{ id: 5, message: 'Bij bewustzijn', actor_username: 'dispatch', created_at: '2026-06-01T10:11:00Z' }]);
  assert.deepEqual(lines.map((l) => [new Date(l.at).toISOString().slice(11, 16), l.kind, l.kind === 'status' ? `${l.team} ${l.status}` : l.kind === 'released' ? l.team : '']), [
    ['10:30', 'closed', ''], ['10:30', 'released', 'Ploeg 2'], ['10:21', 'status', 'Ploeg 2 Vertrokken'], ['10:20', 'released', 'Ploeg 1'],
    ['10:15', 'service', ''], ['10:11', 'message', ''], ['10:10', 'status', 'Ploeg 1 Aangekomen'], ['10:05', 'service', ''],
    ['10:02', 'status', 'Ploeg 1 Vertrokken'], ['10:00', 'created', ''],
  ], 'nieuwste eerst; een ploeg is pas vrij na haar laatste status');
  assert.equal(new Set(lines.map((l) => l.key)).size, lines.length);
});

test('ploegen: status en taak', async (t) => {
  const open = intervention(7, '2026-06-01T10:00:00Z', {
    title: 'Val', teams: [{ id: 2, name: 'Ploeg 2', status_id: 3, status_name: 'Onderweg', status_color: '#f00', status_started_at_ms: at('2026-06-01T10:05:00Z') }],
    team_history: [step(2, 'Vertrokken', '2026-06-01T10:01:00Z', '2026-06-01T10:05:00Z'), step(2, 'Onderweg', '2026-06-01T10:05:00Z', null), step(9, 'Vertrokken', '2026-06-01T10:01:00Z', null)],
  });
  const closed = intervention(6, '2026-06-01T09:00:00Z', { closed_at: '2026-06-01T09:30:00Z', teams: [{ id: 1, status_id: 3, status_name: 'Oud' }] });
  const teams = [team(1), team(2), team(3, { is_deployed: 0 }), team(10), team(4, { current_status_name: null, current_status_updated_at_ms: null })];

  await t.test('een gesloten interventie houdt een ploeg niet bezig', () => {
    const rows = teamRows(teams, [closed, open]);
    assert.deepEqual(rows.map((r) => [r.team.id, r.state, r.statusName]), [[1, 'free', 'Beschikbaar'], [2, 'busy', 'Onderweg'], [3, 'off', 'Beschikbaar'], [4, 'free', null], [10, 'free', 'Beschikbaar']], 'op naam, met getallen in de juiste volgorde');
    assert.equal(rows[1].since, at('2026-06-01T10:05:00Z'));
    assert.equal(rows[1].task?.id, 7);
  });
  await t.test('viewer: wie bezig is bovenaan, met de eigen stappen', () => {
    const cards = viewerCards(teams, [closed, open], at('2026-06-01T10:05:30Z'));
    assert.deepEqual(cards.map((c) => c.team.id), [2, 1, 4, 10, 3]);
    assert.deepEqual(cards[0].steps.map((x) => x.status_name), ['Vertrokken', 'Onderweg']);
    assert.deepEqual(cards.map((c) => c.justChanged), [true, false, false, false, false]);
  });
});
