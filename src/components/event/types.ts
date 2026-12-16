import type { AidPost, EventInfo, Intervention, Status, Team, TeamType } from '../../types';
import type { Notes } from './useNotes';

/** Wat elk tabblad krijgt. */
export interface TabProps {
  event: EventInfo;
  interventions: Intervention[];
  teams: Team[];
  statuses: Status[];
  teamTypes: TeamType[];
  aidPosts: AidPost[];
  now: number;
  formatTime: (value: string | number | Date) => string;
  onRefresh: () => Promise<void>;
  notes: Notes;
}
