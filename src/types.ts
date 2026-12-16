export type Urgency = 'T1' | 'T2' | 'T3';
export type ServiceState = 'requested' | 'on_scene';

export interface EventInfo {
  id: number;
  name: string;
  date: string;
  end_date?: string | null;
  location?: string | null;
  organizer?: string | null;
  contact_info?: string | null;
  description?: string | null;
}

export interface Status {
  id: number;
  name: string;
  color: string;
  is_closed: number;
  is_start: number;
  is_busy: number;
}

export interface TeamType {
  id: number;
  name: string;
}

export interface AidPost {
  id: number;
  name: string;
  location?: string | null;
  description?: string | null;
}

export interface Team {
  id: number;
  name: string;
  type: string;
  is_deployed: number;
  aid_post_id?: number | null;
  aid_post_name?: string | null;
  current_status_id?: number | null;
  current_status_name?: string | null;
  current_status_color?: string | null;
  current_status_updated_at_ms?: number | null;
  members: Array<{ id: number; name: string; role?: string | null }>;
}

export interface LinkedTeam {
  id: number;
  name: string;
  aid_post_id?: number | null;
  status_id: number;
  status_name?: string | null;
  status_color?: string | null;
  status_started_at_ms?: number | null;
}

export interface StatusStep {
  id: number;
  team_id: number;
  team_name: string;
  status_id: number | null;
  status_name: string | null;
  status_color?: string | null;
  started_at: string;
  started_at_ms?: number | null;
  ended_at?: string | null;
  ended_at_ms?: number | null;
}

export interface Intervention {
  id: number;
  intervention_number?: number;
  title: string;
  location: string;
  description?: string | null;
  created_at: string;
  /** Leeg bij interventies van vóór december 2026: hun meldingsuur is dan een schatting. */
  created_at_ms?: number | null;
  closed_at: string | null;
  urgency?: Urgency | null;
  services?: Array<{ service: string; state: ServiceState; requested_at_ms: number; on_scene_at_ms: number | null }>;
  teams: LinkedTeam[];
  team_history?: StatusStep[];
  /** De laatste opmerkingen, nieuwste eerst; een viewer krijgt ze niet. */
  notes?: InterventionMessage[];
  note_count?: number;
}

export interface InterventionMessage {
  id: number;
  actor_username: string | null;
  message: string;
  created_at: string;
}

export interface LogLine {
  id: number;
  message: string;
  actor_username: string | null;
  team_id: number | null;
  intervention_id: number | null;
  created_at: string;
}
