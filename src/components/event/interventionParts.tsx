import React, { useState } from 'react';
import { useUser } from '../../contexts/UserContext';
import type { Intervention, LinkedTeam, ServiceState, Status, Team } from '../../types';
import { canTeamBeSent, numberOf } from '../../utils/interventions';
import { btn, field, input, label, line, muted, primary, secondary, URGENCY_STYLE } from './ui';
import type { Actions } from './useActions';

const SERVICES = ['police', 'security', 'organiser', 'fire', 'ems112'] as const;

/** Wat een dispatcher met een interventie kan doen. Het live bord en het dossier gebruiken dezelfde acties. */
export const useInterventionActions = ({ run, send, notify }: Actions, statuses: Status[]) => {
  const { t } = useUser();
  const departStatus = statuses.find((s) => Number(s.is_busy) === 1) || statuses[0];

  const relink = (i: Intervention, teamId: number, statusId: number) =>
    send('PATCH', `/api/interventions/${i.id}`, { add_team_ids: [teamId], default_status_id: statusId });

  return {
    changeStatus: (i: Intervention, team: LinkedTeam, choice: string) => run(`team-${i.id}-${team.id}`, async () => {
      const url = `/api/interventions/${i.id}/teams/${team.id}`;
      const previous = Number(team.status_id);
      if (choice === 'ovtz' || choice === 'release') {
        if (await send('DELETE', url, { action: choice })) {
          notify({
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
        notify({
          text: `${team.name}: ${status.name}`,
          undo: async () => Boolean(unlinked ? await relink(i, team.id, previous) : await send('PATCH', url, { status_id: previous })),
        });
      }
    }),

    changeUrgency: (i: Intervention, value: string) => run(`urgency-${i.id}`, async () => {
      const url = `/api/interventions/${i.id}`;
      const previous = i.urgency || null;
      if (await send('PATCH', url, { urgency: value || null })) {
        notify({
          text: t('board.done.urgency', { number: numberOf(i), urgency: value || t('board.urgency.none') }),
          undo: async () => Boolean(await send('PATCH', url, { urgency: previous })),
        });
      }
    }),

    changeService: (i: Intervention, service: string, state: ServiceState | null) => run(`service-${i.id}-${service}`, async () => {
      const url = `/api/interventions/${i.id}/services/${service}`;
      const previous = i.services?.find((s) => s.service === service)?.state ?? null;
      if (await send('PUT', url, { state })) {
        notify({
          text: t(`board.done.service.${state || 'none'}`, { service: t(`board.service.${service}`), number: numberOf(i) }),
          undo: async () => Boolean(await send('PUT', url, { state: previous })),
        });
      }
    }),

    sendTeam: (i: Intervention, team: Team) => run(`send-${team.id}`, async () => {
      if (!departStatus) return;
      if (await relink(i, team.id, departStatus.id)) {
        notify({
          text: t('board.done.sent', { team: team.name, number: numberOf(i) }),
          undo: async () => Boolean(await send('DELETE', `/api/interventions/${i.id}/teams/${team.id}`, { action: 'release' })),
        });
      }
    }),

    close: (i: Intervention) => {
      if (!window.confirm(t('board.closeConfirm', { number: numberOf(i), title: i.title }))) return;
      void run(`close-${i.id}`, async () => {
        if (await send('PATCH', `/api/interventions/${i.id}/close-empty`)) {
          notify({ text: t('board.done.closed', { number: numberOf(i) }) });
        }
      });
    },
  };
};

export type InterventionActions = ReturnType<typeof useInterventionActions>;

const UrgencyOptions = () => {
  const { t } = useUser();
  return (
    <>
      <option value="">{t('board.urgency.choose')}</option>
      <option value="T1">T1</option>
      <option value="T2">T2</option>
      <option value="T3">T3</option>
    </>
  );
};

export function UrgencySelect({ intervention: i, actions, isBusy }: { intervention: Intervention; actions: InterventionActions; isBusy: Actions['isBusy'] }) {
  const { t } = useUser();
  if (i.closed_at) return <span className="font-bold">{i.urgency || '-'}</span>;
  return (
    <select
      value={i.urgency || ''}
      disabled={isBusy(`urgency-${i.id}`)}
      onChange={(e) => void actions.changeUrgency(i, e.target.value)}
      aria-label={t('board.urgency.of', { number: numberOf(i) })}
      className={`w-28 min-h-11 px-2 border rounded-lg ${i.urgency ? 'font-bold' : 'font-medium text-sm'}`}
      style={URGENCY_STYLE[i.urgency || 'none']}
    >
      <UrgencyOptions />
    </select>
  );
}

export function TeamStatusSelect({ intervention: i, team, statuses, actions, isBusy }: {
  intervention: Intervention; team: LinkedTeam; statuses: Status[]; actions: InterventionActions; isBusy: Actions['isBusy'];
}) {
  const { t } = useUser();
  return (
    <select
      value={String(team.status_id ?? '')}
      disabled={isBusy(`team-${i.id}-${team.id}`)}
      onChange={(e) => void actions.changeStatus(i, team, e.target.value)}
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
}

/** Een ploeg sturen of een andere dienst bijvragen. */
export function RequestLists({ target, teams, interventions, statuses, actions, isBusy, formatTime }: {
  target: Intervention; teams: Team[]; interventions: Intervention[]; statuses: Status[];
  actions: InterventionActions; isBusy: Actions['isBusy']; formatTime: (value: number) => string;
}) {
  const { t } = useUser();
  const sendable = teams.filter((team) => canTeamBeSent(team, target, interventions, statuses));
  return (
    <>
      <h3 className="font-bold">{t('board.sendTeam')}</h3>
      {sendable.length === 0 ? <p style={muted}>{t('board.noFreeTeam')}</p> : (
        <ul>
          {sendable.map((team) => (
            <TeamLine key={team.id} team={team}>
              <button
                type="button"
                disabled={isBusy(`send-${team.id}`)}
                onClick={() => void actions.sendTeam(target, team)}
                aria-label={`${t('board.send')} ${team.name}`}
                className={btn}
                style={primary}
              >
                {t('board.send')}
              </button>
            </TeamLine>
          ))}
        </ul>
      )}
      <h3 className="font-bold">{t('board.col.services')}</h3>
      <ul>
        {SERVICES.map((service) => {
          const entry = target.services?.find((s) => s.service === service);
          const name = t(`board.service.${service}`);
          const info = !entry ? t('board.service.not')
            : entry.state === 'on_scene' ? t('board.service.since', { time: formatTime(entry.on_scene_at_ms || entry.requested_at_ms) })
              : t('board.service.asked', { time: formatTime(entry.requested_at_ms) });
          const action = (text: string, state: ServiceState | null, style: React.CSSProperties) => (
            <button
              type="button"
              disabled={isBusy(`service-${target.id}-${service}`)}
              onClick={() => void actions.changeService(target, service, state)}
              aria-label={`${name}: ${text}`}
              className={`${btn} px-3`}
              style={style}
            >
              {text}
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
                {entry?.state === 'requested' && action(t('board.service.arrived'), 'on_scene', primary)}
                {entry && action(t('board.service.cancel'), null, secondary)}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function TeamLine({ team, children }: { key?: React.Key; team: Team; children?: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 min-h-13 py-1 border-b" style={line}>
      <div className="min-w-0">
        <div className="font-bold">{team.name}</div>
        <div className="text-sm" style={muted}>
          {[team.type, team.current_status_name || team.aid_post_name].filter(Boolean).join(', ')}
        </div>
      </div>
      {children}
    </li>
  );
}

export function NewInterventionForm({ eventId, actions: { run, send, isBusy }, onCreated, onCancel }: {
  eventId: number; actions: Actions; onCreated: (id: number) => void; onCancel: () => void;
}) {
  const { t } = useUser();
  const [form, setForm] = useState({ title: '', location: '', description: '', urgency: '' });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    void run('create', async () => {
      const created = await send('POST', `/api/events/${eventId}/interventions`, { ...form, urgency: form.urgency || null, team_ids: [] });
      if (created) onCreated(Number(created.id));
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <h2 className="text-xl font-bold">{t('board.new')}</h2>
      {([['title', 'board.form.title'], ['location', 'board.form.location'], ['description', 'board.form.description']] as const).map(([key, text]) => (
        <label key={key} className={label}>
          {t(text)}
          <input
            autoFocus={key === 'title'}
            required={key === 'title'}
            maxLength={key === 'description' ? 2000 : 255}
            value={form[key]}
            onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
            className={input}
            style={field}
          />
        </label>
      ))}
      <label className={label}>
        {t('board.form.urgency')}
        <select value={form.urgency} onChange={(e) => setForm((prev) => ({ ...prev, urgency: e.target.value }))} className={input} style={field}>
          <UrgencyOptions />
        </select>
      </label>
      <button type="submit" disabled={isBusy('create')} className={btn} style={primary}>{t('board.form.submit')}</button>
      <button type="button" onClick={onCancel} className={btn} style={secondary}>{t('common.cancel')}</button>
    </form>
  );
}
