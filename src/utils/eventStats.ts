import type { Intervention } from '../types';
import { todayKey } from './eventDates.ts';
import { stepEnd, stepStart, toMs } from './time.ts';

interface Options {
  /** jjjj-mm-dd, of null voor het hele evenement. */
  day: string | null;
  timeZone: string;
  now: number;
}
export interface Spread {
  median: number;
  longest: number;
}

/** Een festivaldag loopt door na middernacht: de grafiek begint daarom om 6 uur. */
const DAY_START_HOUR = 6;

const dayOf = (i: Intervention, timeZone: string) => todayKey(timeZone, new Date(i.created_at));

export const interventionDays = (interventions: Intervention[], timeZone: string) =>
  [...new Set(interventions.map((i) => dayOf(i, timeZone)))].sort();

const spread = (seconds: number[]): Spread | null => {
  if (seconds.length === 0) return null;
  const sorted = [...seconds].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
  return { median, longest: sorted[sorted.length - 1] };
};

const countBy = (keys: string[]) => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
  return counts;
};

export const eventStats = (all: Intervention[], { day, timeZone, now }: Options) => {
  const list = day ? all.filter((i) => dayOf(i, timeZone) === day) : all;
  const closed = list.filter((i) => i.closed_at);

  const hourFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone });
  const hours = countBy(list.map((i) => String((Number(hourFormat.format(new Date(i.created_at))) - DAY_START_HOUR + 24) % 24)));
  const offsets = [...hours.keys()].map(Number).sort((a, b) => a - b);
  const perHour: Array<[number, number]> = [];
  for (let offset = offsets[0]; offset <= offsets[offsets.length - 1]; offset += 1) {
    perHour.push([(offset + DAY_START_HOUR) % 24, hours.get(String(offset)) || 0]);
  }
  const top = perHour.reduce<[number, number] | null>((best, entry) => (!best || entry[1] > best[1] ? entry : best), null);

  // Van oude interventies is het meldingsuur geschat op de eerste status: die zeggen hier niets.
  const dispatchSeconds = list.flatMap((i) => {
    const reported = Number(i.created_at_ms);
    const steps = (i.team_history || []).map(stepStart);
    return reported > 0 && steps.length > 0 ? [Math.max(0, Math.round((Math.min(...steps) - reported) / 1000))] : [];
  });

  const urgency = countBy(list.map((i) => i.urgency || 'none'));
  const locations = countBy(list.map((i) => (i.location || '').trim()));

  const teams = new Map<number, { id: number; name: string; interventions: Set<number>; ms: number }>();
  for (const i of list) {
    for (const step of i.team_history || []) {
      const id = Number(step.team_id);
      const entry = teams.get(id) || { id, name: step.team_name, interventions: new Set<number>(), ms: 0 };
      entry.interventions.add(i.id);
      entry.ms += Math.max(0, (stepEnd(step) ?? now) - stepStart(step));
      teams.set(id, entry);
    }
  }

  return {
    total: list.length,
    open: list.length - closed.length,
    closed: closed.length,
    perHour,
    busiest: top ? { hour: top[0], count: top[1] } : null,
    dispatch: spread(dispatchSeconds),
    duration: spread(closed.map((i) => Math.max(0, Math.round((toMs(i.closed_at) - toMs(i.created_at)) / 1000)))),
    urgency: ['T1', 'T2', 'T3', 'none'].map((key): [string, number] => [key, urgency.get(key) || 0]),
    /** Lege naam = geen locatie ingevuld. */
    locations: [...locations].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    teams: [...teams.values()]
      .map(({ id, name, interventions, ms }) => ({ id, name, interventions: interventions.size, seconds: Math.round(ms / 1000) }))
      .sort((a, b) => b.interventions - a.interventions || b.seconds - a.seconds),
  };
};
