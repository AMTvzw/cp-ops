import type { Intervention, Status, Team } from '../types';
import { toMs } from './time.ts';

const URGENCY_RANK: Record<string, number> = { T1: 0, none: 1, T2: 2, T3: 3 };
const rank = (i: Intervention) => (i.teams.length > 0 ? 10 : 0) + URGENCY_RANK[i.urgency || 'none'];

export const numberOf = (i: Intervention) => `#${i.intervention_number ?? i.id}`;

/** Wie nog op een ploeg wacht eerst, dan volgens urgentie, dan de oudste. */
export const openInterventions = (interventions: Intervention[]) => interventions
  .filter((i) => !i.closed_at)
  .sort((a, b) => rank(a) - rank(b) || toMs(a.created_at) - toMs(b.created_at));

export const closedInterventions = (interventions: Intervention[]) => interventions
  .filter((i) => i.closed_at)
  .sort((a, b) => toMs(b.closed_at) - toMs(a.closed_at));

/** Zelfde regel als de server: een ploeg die elders bezig is, kan niet gestuurd worden. */
export const canTeamBeSent = (team: Team, target: Intervention, interventions: Intervention[], statuses: Status[]) => {
  if (Number(team.is_deployed) !== 1) return false;
  if (target.teams.some((x) => Number(x.id) === Number(team.id))) return false;
  return interventions
    .filter((i) => !i.closed_at && i.id !== target.id)
    .flatMap((i) => i.teams)
    .filter((x) => Number(x.id) === Number(team.id))
    .every((x) => {
      const status = statuses.find((s) => Number(s.id) === Number(x.status_id));
      return Boolean(status && (Number(status.is_start) === 1 || Number(status.is_closed) === 1));
    });
};

export const matchesSearch = (i: Intervention, query: string) => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const teams = [...i.teams.map((x) => x.name), ...(i.team_history || []).map((x) => x.team_name)];
  const text = [numberOf(i), i.title, i.location, ...teams].join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
};
