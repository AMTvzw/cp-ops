import assert from 'node:assert/strict';
import test from 'node:test';

test('fase en datums op het startscherm', async () => {
  const { eventDay, eventPhase, formatEventDates, todayKey } = await import('../../src/utils/eventDates.ts');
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
