import type { Intervention, InterventionMessage, ServiceState } from '../types';
import { stepEnd, stepStart, toMs } from './time.ts';

export type TimelineLine = { at: number; key: string } & (
  | { kind: 'created' | 'closed' }
  | { kind: 'status'; team: string; status: string | null }
  | { kind: 'released'; team: string }
  | { kind: 'service'; service: string; state: ServiceState }
  | { kind: 'message'; message: string; by: string | null }
);

/** Alles wat er met een interventie gebeurde, nieuwste eerst. */
export const buildTimeline = (intervention: Intervention, messages: InterventionMessage[]): TimelineLine[] => {
  const steps = intervention.team_history || [];
  const lines: TimelineLine[] = [{ kind: 'created', at: toMs(intervention.created_at), key: 'created' }];

  for (const step of steps) {
    lines.push({ kind: 'status', at: stepStart(step), key: `status-${step.id}`, team: step.team_name, status: step.status_name });
  }
  for (const teamId of new Set(steps.map((step) => step.team_id))) {
    const last = steps.filter((step) => step.team_id === teamId).sort((a, b) => stepStart(a) - stepStart(b)).at(-1)!;
    const end = stepEnd(last);
    if (end) lines.push({ kind: 'released', at: end, key: `released-${teamId}`, team: last.team_name });
  }
  for (const { service, requested_at_ms, on_scene_at_ms } of intervention.services || []) {
    lines.push({ kind: 'service', at: requested_at_ms, key: `${service}-requested`, service, state: 'requested' });
    if (on_scene_at_ms) lines.push({ kind: 'service', at: on_scene_at_ms, key: `${service}-on_scene`, service, state: 'on_scene' });
  }
  for (const { id, message, actor_username, created_at } of messages) {
    lines.push({ kind: 'message', at: toMs(created_at), key: `message-${id}`, message, by: actor_username });
  }
  if (intervention.closed_at) lines.push({ kind: 'closed', at: toMs(intervention.closed_at), key: 'closed' });

  // Bij hetzelfde tijdstip staat wat later in de lijst kwam bovenaan.
  return lines.map((line, index) => ({ line, index })).sort((a, b) => b.line.at - a.line.at || b.index - a.index).map(({ line }) => line);
};
