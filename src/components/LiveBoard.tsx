import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Moon, Sun, X } from 'lucide-react';
import { useUser } from '../contexts/UserContext';
import { trackedFetch, useConnectionState } from '../utils/connection';

export type Urgency = 'T1' | 'T2' | 'T3';
export type ServiceState = 'requested' | 'on_scene';

interface BoardStatus {
  id: number;
  name: string;
  is_closed: number;
  is_start: number;
  is_busy: number;
}

interface BoardTeam {
  id: number;
  name: string;
  type: string;
  is_deployed: number;
  aid_post_name?: string | null;
  current_status_name?: string | null;
}

interface BoardLinkedTeam {
  id: number;
  name: string;
  status_id: number;
  status_started_at_ms?: number | null;
}

export interface BoardIntervention {
  id: number;
  intervention_number?: number;
  title: string;
  location: string;
  description?: string;
  created_at: string;
  closed_at: string | null;
  urgency?: Urgency | null;
  services?: Array<{ service: string; state: ServiceState; requested_at_ms: number; on_scene_at_ms: number | null }>;
  teams: BoardLinkedTeam[];
  team_history?: unknown[];
}

interface Props {
  eventId: string;
  interventions: BoardIntervention[];
  teams: BoardTeam[];
  statuses: BoardStatus[];
  now: number;
  night: boolean;
  onToggleNight: () => void;
  canTeamBeSent: (teamId: number, interventionId: number) => boolean;
  formatTime: (value: string | Date) => string;
  onRefresh: () => Promise<void>;
}

type Filter = 'open' | 'waiting' | 'services' | 'closed';
type Panel = { mode: 'teams' } | { mode: 'new' } | { mode: 'request'; interventionId: number };
type Notice = { text: string; undo?: () => Promise<boolean>; error?: boolean };

const SERVICES = ['police', 'security', 'organiser', 'fire', 'ems112'] as const;
const URGENCY_RANK: Record<string, number> = { T1: 0, none: 1, T2: 2, T3: 3 };
const URGENCY_STYLE: Record<string, React.CSSProperties> = {
  T1: { backgroundColor: '#b3261e', borderColor: '#b3261e', color: '#ffffff' },
  T2: { backgroundColor: '#f3ec19', borderColor: '#a89f00', color: '#14213d' },
  T3: { backgroundColor: '#1d6b45', borderColor: '#1d6b45', color: '#ffffff' },
  none: { backgroundColor: 'var(--app-surface)', borderColor: 'var(--app-muted)', color: 'var(--app-text)' },
};
const NOTICE_MS = 10_000;

const field: React.CSSProperties = {
  backgroundColor: 'var(--app-surface)', borderColor: 'var(--app-muted)', color: 'var(--app-text)',
};
const card: React.CSSProperties = { backgroundColor: 'var(--app-surface)', borderColor: 'var(--app-border)' };
const line: React.CSSProperties = { borderColor: 'var(--app-border)' };
const muted: React.CSSProperties = { color: 'var(--app-muted)' };
const primary: React.CSSProperties = { backgroundColor: 'var(--app-primary)', color: 'var(--app-on-primary, #ffffff)' };
const secondary: React.CSSProperties = { ...card, color: 'var(--app-text)' };
const btn = 'min-h-11 px-4 rounded-lg font-semibold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';

const formatElapsed = (fromMs: number, toMs: number) => {
  const total = Math.max(0, Math.floor((toMs - fromMs) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
};

export default function LiveBoard({
  eventId, interventions, teams, statuses, now, night, onToggleNight, canTeamBeSent, formatTime, onRefresh,
}: Props) {
  const { t } = useUser();
  const [filter, setFilter] = useState<Filter>('open');
  const [panel, setPanel] = useState<Panel>({ mode: 'teams' });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', location: '', description: '', urgency: '' });
  const { problem } = useConnectionState();
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const open = useMemo(() => {
    const rank = (i: BoardIntervention) => (i.teams.length > 0 ? 10 : 0) + URGENCY_RANK[i.urgency || 'none'];
    return interventions
      .filter((i) => !i.closed_at)
      .sort((a, b) => rank(a) - rank(b) || Date.parse(a.created_at) - Date.parse(b.created_at));
  }, [interventions]);
  const lists: Record<Filter, BoardIntervention[]> = {
    open,
    waiting: open.filter((i) => i.teams.length === 0),
    services: open.filter((i) => (i.services?.length || 0) > 0),
    closed: interventions
      .filter((i) => i.closed_at)
      .sort((a, b) => Date.parse(b.closed_at!) - Date.parse(a.closed_at!)),
  };
  const rows = lists[filter];

  const deployed = teams.filter((team) => Number(team.is_deployed) === 1);
  const taskByTeam = new Map<number, BoardIntervention>();
  for (const i of open) for (const team of i.teams) if (!taskByTeam.has(Number(team.id))) taskByTeam.set(Number(team.id), i);
  const freeTeams = deployed.filter((team) => !taskByTeam.has(Number(team.id)));
  const busyTeams = deployed.filter((team) => taskByTeam.has(Number(team.id)));
  const target = panel.mode === 'request' ? open.find((i) => i.id === panel.interventionId) : undefined;
  const sendable = target
    ? deployed.filter((team) => !target.teams.some((x) => Number(x.id) === Number(team.id)) && canTeamBeSent(team.id, target.id))
    : [];
  const departStatus = statuses.find((s) => Number(s.is_busy) === 1) || statuses[0];
  const numberOf = (i: BoardIntervention) => `#${i.intervention_number ?? i.id}`;

  // Eén plek voor elke wijziging: versturen, fout tonen, verversen.
  const send = async (method: string, url: string, body: unknown): Promise<any | null> => {
    const res = await trackedFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setNotice({ text: t(data?.error || 'board.failed'), error: true });
      void onRefresh();
      return null;
    }
    await onRefresh();
    return data ?? {};
  };

  const run = async (key: string, action: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await action();
    } finally {
      setBusyKey(null);
    }
  };

  const relink = (i: BoardIntervention, teamId: number, statusId: number) =>
    send('PATCH', `/api/interventions/${i.id}`, { add_team_ids: [teamId], default_status_id: statusId });

  const changeStatus = (i: BoardIntervention, team: BoardLinkedTeam, choice: string) =>
    run(`team-${i.id}-${team.id}`, async () => {
      const url = `/api/interventions/${i.id}/teams/${team.id}`;
      const previous = Number(team.status_id);
      if (choice === 'ovtz' || choice === 'release') {
        if (await send('DELETE', url, { action: choice })) {
          setNotice({
            text: t(choice === 'ovtz' ? 'board.done.ovtz' : 'board.done.release', { team: team.name }),
            undo: async () => Boolean(await relink(i, team.id, previous)),
          });
        }
        return;
      }
      const status = statuses.find((s) => Number(s.id) === Number(choice));
      if (!status || Number(status.id) === previous) return;
      if (await send('PATCH', url, { status_id: Number(status.id) })) {
        // Een beginstatus ontkoppelt de ploeg op de server; terugzetten is dan opnieuw koppelen.
        const unlinked = Number(status.is_start) === 1;
        setNotice({
          text: `${team.name}: ${status.name}`,
          undo: async () => Boolean(unlinked ? await relink(i, team.id, previous) : await send('PATCH', url, { status_id: previous })),
        });
      }
    });

  const changeUrgency = (i: BoardIntervention, value: string) =>
    run(`urgency-${i.id}`, async () => {
      const url = `/api/interventions/${i.id}`;
      const previous = i.urgency || null;
      if (await send('PATCH', url, { urgency: value || null })) {
        setNotice({
          text: t('board.done.urgency', { number: numberOf(i), urgency: value || t('board.urgency.none') }),
          undo: async () => Boolean(await send('PATCH', url, { urgency: previous })),
        });
      }
    });

  const changeService = (i: BoardIntervention, service: string, state: ServiceState | null) =>
    run(`service-${i.id}-${service}`, async () => {
      const url = `/api/interventions/${i.id}/services/${service}`;
      const previous = i.services?.find((s) => s.service === service)?.state ?? null;
      if (await send('PUT', url, { state })) {
        setNotice({
          text: t(`board.done.service.${state || 'none'}`, { service: t(`board.service.${service}`), number: numberOf(i) }),
          undo: async () => Boolean(await send('PUT', url, { state: previous })),
        });
      }
    });

  const sendTeam = (i: BoardIntervention, team: BoardTeam) =>
    run(`send-${team.id}`, async () => {
      if (!departStatus) return;
      if (await relink(i, team.id, departStatus.id)) {
        setNotice({
          text: t('board.done.sent', { team: team.name, number: numberOf(i) }),
          undo: async () => Boolean(await send('DELETE', `/api/interventions/${i.id}/teams/${team.id}`, { action: 'release' })),
        });
      }
    });

  const closeIntervention = (i: BoardIntervention) => {
    if (!window.confirm(t('board.closeConfirm', { number: numberOf(i), title: i.title }))) return;
    void run(`close-${i.id}`, async () => {
      if (await send('PATCH', `/api/interventions/${i.id}/close-empty`, {})) {
        setNotice({ text: t('board.done.closed', { number: numberOf(i) }) });
      }
    });
  };

  const createIntervention = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    void run('create', async () => {
      const created = await send('POST', `/api/events/${eventId}/interventions`, {
        title: form.title.trim(),
        location: form.location.trim(),
        description: form.description.trim(),
        urgency: form.urgency || null,
        team_ids: [],
      });
      if (!created) return;
      setForm({ title: '', location: '', description: '', urgency: '' });
      setFilter('open');
      setPanel({ mode: 'request', interventionId: Number(created.id) });
    });
  };

  const openPanel = (next: Panel) => {
    setPanel(next);
    // Op een klein scherm staat het paneel boven de lijst: breng het in beeld.
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    window.requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: 'start' }));
  };

  const filterButton = (id: Filter, label: string) => (
    <button
      key={id}
      type="button"
      aria-pressed={filter === id}
      onClick={() => setFilter(id)}
      className={`${btn} border flex-1 sm:flex-none`}
      style={filter === id ? { ...primary, borderColor: 'var(--app-primary)' } : secondary}
    >
      {label} ({lists[id].length})
    </button>
  );

  const urgencyOptions = (
    <>
      <option value="">{t('board.urgency.choose')}</option>
      <option value="T1">T1</option>
      <option value="T2">T2</option>
      <option value="T3">T3</option>
    </>
  );

  const urgencyCell = (i: BoardIntervention) => i.closed_at
    ? <span className="font-bold">{i.urgency || '-'}</span>
    : (
      <select
        value={i.urgency || ''}
        disabled={busyKey === `urgency-${i.id}`}
        onChange={(e) => void changeUrgency(i, e.target.value)}
        aria-label={t('board.urgency.of', { number: numberOf(i) })}
        className={`w-28 min-h-11 px-2 border rounded-lg ${i.urgency ? 'font-bold' : 'font-medium text-sm'}`}
        style={URGENCY_STYLE[i.urgency || 'none']}
      >
        {urgencyOptions}
      </select>
    );

  const statusSelect = (i: BoardIntervention, team: BoardLinkedTeam) => (
    <select
      value={String(team.status_id ?? '')}
      disabled={busyKey === `team-${i.id}-${team.id}`}
      onChange={(e) => void changeStatus(i, team, e.target.value)}
      aria-label={t('board.statusOf', { team: team.name })}
      className="w-full min-w-0 min-h-11 px-2 border rounded-lg font-semibold text-[15px]"
      style={field}
    >
      {!team.status_id && <option value="">-</option>}
      {statuses.map((s) => (
        <option key={s.id} value={String(s.id)}>
          {s.name}{Number(s.is_start) === 1 ? ` (${t('board.teamFree')})` : ''}
        </option>
      ))}
      <option value="ovtz">{t('board.ovtz')}</option>
      <option value="release">{t('board.release')}</option>
    </select>
  );

  const serviceTags = (i: BoardIntervention) => i.services?.map((s) => {
    const onScene = s.state === 'on_scene';
    const at = formatTime(new Date(onScene && s.on_scene_at_ms ? s.on_scene_at_ms : s.requested_at_ms));
    return (
      <span
        key={s.service}
        title={at}
        className={`px-2 py-0.5 rounded-md border whitespace-nowrap text-sm font-semibold ${onScene ? '' : 'border-dashed'}`}
        style={onScene ? { ...primary, borderColor: 'var(--app-primary)' } : { ...field, borderColor: 'var(--app-text)' }}
      >
        {t(`board.tag.${s.service}`)} {t(onScene ? 'board.state.on_scene' : 'board.state.requested')}
      </span>
    );
  });

  const openFor = (i: BoardIntervention) => i.closed_at
    ? formatElapsed(Date.parse(i.created_at), Date.parse(i.closed_at))
    : formatElapsed(Date.parse(i.created_at), now);

  const waitingStyle = (i: BoardIntervention): React.CSSProperties =>
    !i.closed_at && i.teams.length === 0 ? { backgroundColor: 'var(--board-waiting)' } : {};

  const requestButton = (i: BoardIntervention, full = false) => (
    <button
      type="button"
      onClick={() => openPanel({ mode: 'request', interventionId: i.id })}
      aria-label={t('board.requestFor', { number: numberOf(i) })}
      className={`${btn} border ${full ? 'w-full' : ''}`}
      style={secondary}
    >
      {t('board.request')}
    </button>
  );

  const noTeamLabel = (i: BoardIntervention) => t((i.team_history?.length || 0) > 0 ? 'board.noTeamLeft' : 'board.noTeam');

  const closeButton = (i: BoardIntervention, full = false) => (
    <button
      type="button"
      disabled={busyKey === `close-${i.id}`}
      onClick={() => closeIntervention(i)}
      aria-label={t('board.closeOf', { number: numberOf(i) })}
      className={`${btn} border ${full ? 'w-full' : ''}`}
      style={secondary}
    >
      {t('board.close')}
    </button>
  );

  const sendButton = (i: BoardIntervention, full = false) => (
    <button
      type="button"
      onClick={() => openPanel({ mode: 'request', interventionId: i.id })}
      className={`${btn} ${full ? 'w-full' : ''}`}
      style={primary}
    >
      {t('board.sendTeam')}
    </button>
  );

  const teamRow = (team: BoardTeam, action?: React.ReactNode) => (
    <li key={team.id} className="flex items-center justify-between gap-3 min-h-13 py-1 border-b" style={line}>
      <div className="min-w-0">
        <div className="font-bold">{team.name}</div>
        <div className="text-sm" style={muted}>
          {[team.type, team.current_status_name || team.aid_post_name].filter(Boolean).join(', ')}
        </div>
      </div>
      {action}
    </li>
  );

  return (
    <div className="flex flex-col lg:flex-row lg:items-start gap-6">
      <section aria-label={t('board.title')} className="flex-1 min-w-0 flex flex-col gap-4 order-2 lg:order-1">
        <div className="flex flex-wrap gap-2">
          {filterButton('open', t('board.filter.open'))}
          {filterButton('waiting', t('board.filter.waiting'))}
          {filterButton('services', t('board.filter.services'))}
          {filterButton('closed', t('board.filter.closed'))}
          <button type="button" onClick={onToggleNight} className={`${btn} border flex items-center gap-2 ml-auto`} style={secondary}>
            {night ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            {t(night ? 'board.day' : 'board.night')}
          </button>
          <button type="button" onClick={() => openPanel({ mode: 'new' })} className={`${btn} px-5 w-full sm:w-auto`} style={primary}>
            {t('board.new')}
          </button>
        </div>

        {rows.length === 0 && (
          <p className="p-8 text-center border rounded-xl" style={{ ...card, ...muted }}>{t('board.empty')}</p>
        )}

        {rows.length > 0 && (
          <div className="hidden xl:block border rounded-xl overflow-x-auto" style={card}>
            <table className="w-full text-left align-top border-separate border-spacing-0">
              <thead>
                <tr className="text-sm">
                  {(['urgency', 'intervention', 'location', 'openFor', 'team', 'services'] as const).map((key) => (
                    <th key={key} scope="col" className="px-3 py-3 font-semibold border-b" style={{ ...line, ...muted }}>
                      {t(`board.col.${key}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => {
                  const cell = { ...line, ...waitingStyle(i) };
                  const td = 'px-3 py-2.5 align-top border-b';
                  return (
                    <tr key={i.id}>
                      <td className={td} style={cell}>{urgencyCell(i)}</td>
                      <th scope="row" className={`${td} font-normal w-[20%]`} style={cell}>
                        <div className="text-[17px] font-bold break-words">{numberOf(i)} {i.title}</div>
                        {i.description && <div className="text-sm break-words" style={muted}>{i.description}</div>}
                      </th>
                      <td className={`${td} font-medium w-[12%] break-words`} style={cell}>{i.location || t('board.noLocation')}</td>
                      <td className={`${td} font-medium tabular-nums`} style={cell}>{openFor(i)}</td>
                      <td className={`${td} w-[37%]`} style={cell}>
                        {i.closed_at ? (
                          <span style={muted}>{t('board.closedAt', { time: formatTime(i.closed_at) })}</span>
                        ) : i.teams.length === 0 ? (
                          <div className="flex items-center justify-between gap-3">
                            <span className="font-bold">{noTeamLabel(i)}</span>
                            <div className="flex gap-2">
                              {closeButton(i)}
                              {sendButton(i)}
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {i.teams.map((team) => (
                              <div key={team.id} className="flex items-center gap-2">
                                <div className="w-18 flex-none min-w-0">
                                  <div className="font-bold break-words leading-tight">{team.name}</div>
                                  {team.status_started_at_ms && (
                                    <div className="text-sm tabular-nums" style={muted}>{formatElapsed(Number(team.status_started_at_ms), now)}</div>
                                  )}
                                </div>
                                {statusSelect(i, team)}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className={td} style={cell}>
                        <div className="flex flex-col items-start gap-1.5">
                          {serviceTags(i)}
                          {!i.closed_at && requestButton(i)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="xl:hidden flex flex-col gap-3">
          {rows.map((i) => (
            <article key={i.id} className="border rounded-xl p-4 flex flex-col gap-3" style={{ ...card, ...waitingStyle(i) }}>
              <div className="flex items-center justify-between gap-2">
                {urgencyCell(i)}
                <span className="font-medium tabular-nums">{openFor(i)}</span>
              </div>
              <div>
                <h3 className="text-lg font-bold break-words">{numberOf(i)} {i.title}</h3>
                <div className="font-semibold">{i.location || t('board.noLocation')}</div>
                {i.description && <div className="text-sm break-words" style={muted}>{i.description}</div>}
              </div>
              {!i.closed_at && i.teams.map((team) => (
                <div key={team.id} className="border-t pt-3 flex flex-col gap-1.5" style={line}>
                  <div className="flex justify-between gap-2">
                    <span className="font-bold">{team.name}</span>
                    {team.status_started_at_ms && (
                      <span className="text-sm tabular-nums" style={muted}>{formatElapsed(Number(team.status_started_at_ms), now)}</span>
                    )}
                  </div>
                  {statusSelect(i, team)}
                </div>
              ))}
              {(i.services?.length || 0) > 0 && <div className="flex flex-wrap gap-1.5">{serviceTags(i)}</div>}
              {!i.closed_at && i.teams.length === 0 && (
                <>
                  <span className="font-bold">{noTeamLabel(i)}</span>
                  {sendButton(i, true)}
                  {closeButton(i, true)}
                </>
              )}
              {!i.closed_at && i.teams.length > 0 && requestButton(i, true)}
              {i.closed_at && <span className="text-sm" style={muted}>{t('board.closedAt', { time: formatTime(i.closed_at) })}</span>}
            </article>
          ))}
        </div>
      </section>

      <aside
        ref={panelRef}
        aria-label={t('board.panel')}
        className={`order-1 lg:order-2 w-full lg:w-76 flex-none border rounded-xl p-5 flex-col gap-4 ${panel.mode === 'teams' ? 'hidden lg:flex' : 'flex'}`}
        style={card}
      >
        {panel.mode === 'new' && (
          <form onSubmit={createIntervention} className="flex flex-col gap-4">
            <h2 className="text-xl font-bold">{t('board.new')}</h2>
            {([['title', 'board.form.title'], ['location', 'board.form.location'], ['description', 'board.form.description']] as const).map(([key, label]) => (
              <label key={key} className="flex flex-col gap-1.5 font-semibold">
                {t(label)}
                <input
                  autoFocus={key === 'title'}
                  required={key === 'title'}
                  maxLength={key === 'description' ? 2000 : 255}
                  value={form[key]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="min-h-11 w-full px-3 border rounded-lg font-normal"
                  style={field}
                />
              </label>
            ))}
            <label className="flex flex-col gap-1.5 font-semibold">
              {t('board.form.urgency')}
              <select
                value={form.urgency}
                onChange={(e) => setForm((prev) => ({ ...prev, urgency: e.target.value }))}
                className="min-h-11 px-3 border rounded-lg font-normal"
                style={field}
              >
                {urgencyOptions}
              </select>
            </label>
            <button type="submit" disabled={busyKey === 'create'} className={btn} style={primary}>{t('board.form.submit')}</button>
            <button type="button" onClick={() => setPanel({ mode: 'teams' })} className={`${btn} border`} style={secondary}>{t('common.cancel')}</button>
          </form>
        )}

        {panel.mode === 'request' && target && (
          <>
            <h2 className="text-xl font-bold break-words">{t('board.requestFor', { number: numberOf(target) })} {target.title}</h2>
            <h3 className="font-bold">{t('board.sendTeam')}</h3>
            {sendable.length === 0 ? <p style={muted}>{t('board.noFreeTeam')}</p> : (
              <ul>
                {sendable.map((team) => teamRow(team, (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void sendTeam(target, team)}
                    aria-label={`${t('board.send')} ${team.name}`}
                    className={btn}
                    style={primary}
                  >
                    {t('board.send')}
                  </button>
                )))}
              </ul>
            )}
            <h3 className="font-bold">{t('board.col.services')}</h3>
            <ul>
              {SERVICES.map((service) => {
                const entry = target.services?.find((s) => s.service === service);
                const name = t(`board.service.${service}`);
                const info = !entry ? t('board.service.not')
                  : entry.state === 'on_scene' ? t('board.service.since', { time: formatTime(new Date(entry.on_scene_at_ms || entry.requested_at_ms)) })
                    : t('board.service.asked', { time: formatTime(new Date(entry.requested_at_ms)) });
                const action = (label: string, state: ServiceState | null, style: React.CSSProperties) => (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void changeService(target, service, state)}
                    aria-label={`${name}: ${label}`}
                    className={`${btn} border px-3`}
                    style={style}
                  >
                    {label}
                  </button>
                );
                return (
                  <li key={service} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2 border-b" style={line}>
                    <div>
                      <div className="font-bold">{name}</div>
                      <div className="text-sm" style={muted}>{info}</div>
                    </div>
                    <div className="flex gap-1.5">
                      {!entry && action(t('board.service.request'), 'requested', secondary)}
                      {entry?.state === 'requested' && action(t('board.service.arrived'), 'on_scene', { ...primary, borderColor: 'var(--app-primary)' })}
                      {entry && action(t('board.service.cancel'), null, secondary)}
                    </div>
                  </li>
                );
              })}
            </ul>
            <button type="button" onClick={() => setPanel({ mode: 'teams' })} className={`${btn} border`} style={secondary}>{t('board.ready')}</button>
          </>
        )}

        {(panel.mode === 'teams' || (panel.mode === 'request' && !target)) && (
          <>
            <h2 className="text-xl font-bold">{t('board.teams')}</h2>
            <h3 className="font-bold" style={{ color: 'var(--board-free)' }}>{t('board.free')} ({freeTeams.length})</h3>
            <ul>{freeTeams.map((team) => teamRow(team))}</ul>
            <h3 className="font-bold">{t('board.busy')} ({busyTeams.length})</h3>
            <ul>
              {busyTeams.map((team) => {
                const task = taskByTeam.get(Number(team.id))!;
                return (
                  <li key={team.id} className="flex items-center justify-between gap-3 min-h-10 border-b" style={line}>
                    <span className="font-bold">{team.name}</span>
                    <span className="text-sm text-right break-words min-w-0" style={muted}>{numberOf(task)} {task.title}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </aside>

      {notice && (
        <div
          role={notice.error ? 'alert' : 'status'}
          className={`fixed left-1/2 -translate-x-1/2 ${problem ? 'bottom-40 sm:bottom-24' : 'bottom-16'} z-30 w-max max-w-[calc(100%-2rem)] flex items-center gap-3 pl-5 pr-2 py-2 rounded-xl font-semibold shadow-2xl border border-white/30 text-white`}
          style={{ backgroundColor: notice.error ? '#8f1d14' : '#14213d' }}
        >
          <span>{notice.text}</span>
          {notice.undo && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void run('undo', async () => {
                if (await notice.undo!()) setNotice({ text: t('board.undone') });
              })}
              className={btn}
              style={{ backgroundColor: '#f3ec19', color: '#14213d' }}
            >
              {t('board.undo')}
            </button>
          )}
          <button type="button" onClick={() => setNotice(null)} aria-label={t('board.dismiss')} className="w-11 h-11 flex-none flex items-center justify-center">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
