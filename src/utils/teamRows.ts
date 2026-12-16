import type { Intervention, Team } from '../types';
import { stepStart } from './time.ts';

export type TeamState = 'busy' | 'free' | 'off';

const JUST_CHANGED_MS = 60_000;
const byName = new Intl.Collator('nl', { numeric: true });

/** Per ploeg: is ze vrij, bezig of niet ingezet, en met wat? */
export const teamRows = (teams: Team[], interventions: Intervention[]) => {
  const open = interventions.filter((i) => !i.closed_at);
  return teams
    .map((team) => {
      const task = open.find((i) => i.teams.some((x) => Number(x.id) === Number(team.id))) || null;
      const link = task?.teams.find((x) => Number(x.id) === Number(team.id)) || null;
      const state: TeamState = task ? 'busy' : Number(team.is_deployed) === 1 ? 'free' : 'off';
      return {
        team,
        state,
        task,
        link,
        statusId: link ? link.status_id : team.current_status_id ?? null,
        statusName: (link ? link.status_name : team.current_status_name) || null,
        statusColor: (link ? link.status_color : team.current_status_color) || null,
        since: Number(link ? link.status_started_at_ms : team.current_status_updated_at_ms) || null,
      };
    })
    .sort((a, b) => byName.compare(a.team.name, b.team.name));
};

export type TeamRow = ReturnType<typeof teamRows>[number];

/** Voor de viewer: wie bezig is eerst, met de stappen die de ploeg in deze interventie al zette. */
export const viewerCards = (teams: Team[], interventions: Intervention[], now: number) => {
  const order: Record<TeamState, number> = { busy: 0, free: 1, off: 2 };
  return teamRows(teams, interventions)
    .map((row) => ({
      ...row,
      justChanged: row.since != null && now - row.since < JUST_CHANGED_MS,
      steps: (row.task?.team_history || [])
        .filter((step) => Number(step.team_id) === Number(row.team.id))
        .sort((a, b) => stepStart(a) - stepStart(b)),
    }))
    .sort((a, b) => order[a.state] - order[b.state]);
};
