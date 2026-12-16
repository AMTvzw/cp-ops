import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useUser } from '../../contexts/UserContext';
import type { Intervention, InterventionMessage } from '../../types';
import { trackedFetchJson } from '../../utils/connection';
import { closedInterventions, matchesSearch, numberOf, openInterventions } from '../../utils/interventions';
import { buildTimeline } from '../../utils/timeline';
import type { TimelineLine } from '../../utils/timeline';
import { formatElapsed, toMs } from '../../utils/time';
import ConfirmDeleteDialog from '../ConfirmDeleteDialog';
import { NewInterventionForm, RequestLists, TeamStatusSelect, UrgencySelect, useInterventionActions } from './interventionParts';
import { NoteInput, NoteState } from './noteParts';
import type { TabProps } from './types';
import { btn, card, danger, field, input, label, line, muted, panel, primary, secondary, selected as selectedStyle, toggle, URGENCY_STYLE, waiting } from './ui';
import { useActions } from './useActions';

/** Lijst links, dossier rechts. Op een gsm is het één van de twee. */
export default function InterventionsTab({ event, interventions, teams, statuses, aidPosts, now, formatTime, onRefresh, notes }: TabProps) {
  const { t, hasRole } = useUser();
  const [params, setParams] = useSearchParams();
  const requests = useActions(onRefresh);
  const { isBusy, run, send, notify, noticeBar } = requests;
  const actions = useInterventionActions(requests, statuses);

  const chosen = interventions.find((i) => String(i.id) === params.get('i'));
  const [showClosed, setShowClosed] = useState(Boolean(chosen?.closed_at));
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ title: string; location: string; description: string } | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [messages, setMessages] = useState<{ of: number; list: InterventionMessage[] }>({ of: 0, list: [] });

  const open = openInterventions(interventions);
  const closed = closedInterventions(interventions);
  const list = (showClosed ? closed : open).filter((i) => matchesSearch(i, search));
  const current = chosen || list[0];
  const currentId = current?.id;

  const choose = (id: number | null) => {
    setCreating(false);
    setEditing(null);
    setRequesting(false);
    setParams(id ? { tab: 'interventions', i: String(id) } : { tab: 'interventions' });
  };

  // Enkel de berichten van het open dossier, telkens wanneer de gegevens ververst zijn.
  useEffect(() => {
    if (!currentId) return;
    let stale = false;
    trackedFetchJson<InterventionMessage[]>(`/api/interventions/${currentId}/messages`)
      .then(({ response, data }) => {
        if (!stale && response.ok && Array.isArray(data)) setMessages({ of: currentId, list: data });
      })
      .catch(() => undefined);
    return () => { stale = true; };
  }, [currentId, interventions]);

  /** De laatste komen al met de lijst mee: zo verdwijnt een nieuwe opmerking niet even tijdens het laden. */
  const messagesOf = (i: Intervention) => {
    const loaded = messages.of === i.id ? messages.list : [];
    return [...(i.notes || []).filter((note) => !loaded.some((m) => m.id === note.id)), ...loaded];
  };

  const filterButton = (value: boolean, text: string, count: number) => (
    <button
      type="button"
      aria-pressed={showClosed === value}
      onClick={() => {
        setShowClosed(value);
        choose(null);
      }}
      className={btn}
      style={toggle(showClosed === value)}
    >
      {text} ({count})
    </button>
  );

  const listItem = (i: Intervention) => {
    const active = i.id === currentId && !creating;
    const who = i.closed_at
      ? t('dossier.lasted', { time: formatElapsed(toMs(i.created_at), toMs(i.closed_at)) })
      : i.teams.map((x) => x.name).join(', ') || t('board.noTeam');
    return (
      <li key={i.id}>
        <button
          type="button"
          aria-current={active ? 'true' : undefined}
          onClick={() => choose(i.id)}
          className={`w-full min-h-16 px-3 py-2 flex items-center gap-3 rounded-lg border text-left ${active ? 'lg:ring-2' : ''}`}
          style={{ ...card, ...(active ? { ...selectedStyle, '--tw-ring-color': 'var(--app-primary)' } as React.CSSProperties : !i.closed_at && i.teams.length === 0 ? waiting : {}) }}
        >
          <span
            className="w-9 py-1 flex-none rounded-md border text-center font-bold"
            title={t('board.urgency.of', { number: numberOf(i) })}
            style={URGENCY_STYLE[i.urgency || 'none']}
          >
            {i.urgency || '?'}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block font-bold break-words">{numberOf(i)} {i.title}</span>
            <span className="block text-sm break-words" style={muted}>{[i.location, who].filter(Boolean).join(', ')}</span>
          </span>
          <span className="flex-none font-semibold tabular-nums">
            {i.closed_at ? formatTime(i.closed_at) : formatElapsed(toMs(i.created_at), now)}
          </span>
        </button>
      </li>
    );
  };

  const lineText = (entry: TimelineLine) => {
    switch (entry.kind) {
      case 'created': return t('timeline.created');
      case 'closed': return t('timeline.closed');
      case 'status': return `${entry.team}: ${entry.status || t('timeline.noStatus')}`;
      case 'released': return t('timeline.released', { team: entry.team });
      case 'service': return `${t(`board.service.${entry.service}`)} ${t(`board.state.${entry.state}`)}`;
      case 'message': return entry.message;
    }
  };

  const fact = (name: string, value: string) => (
    <div>
      <dt className="text-sm" style={muted}>{name}</dt>
      <dd className="text-lg font-bold tabular-nums">{value}</dd>
    </div>
  );

  const moveToAidPost = (teamId: number, aidPostId: string) => run(`post-${teamId}`, async () => {
    const team = teams.find((x) => Number(x.id) === Number(teamId));
    const post = aidPosts.find((x) => String(x.id) === aidPostId);
    if (!team || !post) return;
    const previous = team.aid_post_id ?? null;
    if (await send('PATCH', `/api/teams/${teamId}`, { aid_post_id: post.id })) {
      notify({
        text: t('dossier.done.post', { team: team.name, post: post.name }),
        undo: async () => Boolean(await send('PATCH', `/api/teams/${teamId}`, { aid_post_id: previous })),
      });
    }
  });

  const dossier = (i: Intervention) => (
    <article aria-label={t('dossier.title', { number: numberOf(i) })} className={`${panel} p-4 sm:p-6 flex flex-col gap-5`} style={card}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-56">
          <h2 className="text-2xl font-bold break-words">{numberOf(i)} {i.title}</h2>
          <div className="font-semibold break-words">{i.location || t('board.noLocation')}</div>
          {i.description && <p className="whitespace-pre-wrap break-words" style={muted}>{i.description}</p>}
        </div>
        <div className="flex gap-2">
          {!i.closed_at && <UrgencySelect intervention={i} actions={actions} isBusy={isBusy} />}
          <button
            type="button"
            onClick={() => setEditing(editing ? null : { title: i.title, location: i.location || '', description: i.description || '' })}
            aria-expanded={Boolean(editing)}
            className={btn}
            style={secondary}
          >
            {t('common.edit')}
          </button>
        </div>
      </div>

      {editing && (
        <form
          className="grid sm:grid-cols-2 gap-3 p-4 rounded-lg"
          style={{ backgroundColor: 'var(--app-bg)' }}
          onSubmit={(e) => {
            e.preventDefault();
            void run('edit', async () => {
              if (await send('PATCH', `/api/interventions/${i.id}`, editing)) setEditing(null);
            });
          }}
        >
          <label className={label}>{t('board.form.title')}
            <input autoFocus required maxLength={255} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className={input} style={field} />
          </label>
          <label className={label}>{t('board.form.location')}
            <input maxLength={255} value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} className={input} style={field} />
          </label>
          <label className={`${label} sm:col-span-2`}>{t('board.form.description')}
            <textarea maxLength={2000} rows={2} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} className={`${input} py-2`} style={field} />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" disabled={isBusy('edit')} className={btn} style={primary}>{t('common.save')}</button>
            <button type="button" onClick={() => setEditing(null)} className={btn} style={secondary}>{t('common.cancel')}</button>
          </div>
        </form>
      )}

      <dl className="flex flex-wrap gap-x-8 gap-y-3 py-3 border-y" style={line}>
        {fact(t('dossier.reported'), formatTime(i.created_at))}
        {!i.closed_at && fact(t('dossier.openFor'), formatElapsed(toMs(i.created_at), now))}
        {i.closed_at && fact(t('dossier.closed'), formatTime(i.closed_at))}
        {i.closed_at && fact(t('dossier.duration'), formatElapsed(toMs(i.created_at), toMs(i.closed_at)))}
        {i.closed_at && fact(t('board.col.urgency'), i.urgency || t('board.urgency.none'))}
      </dl>

      <div className="grid xl:grid-cols-2 gap-x-8 gap-y-6">
        <section className="flex flex-col gap-3 min-w-0">
          <h3 className="text-lg font-bold">{t('board.teams')}</h3>
          {i.teams.length === 0 && (
            <p className={i.closed_at ? '' : 'px-3 py-2.5 rounded-lg font-bold'} style={i.closed_at ? muted : waiting}>
              {t((i.team_history?.length || 0) > 0 ? 'board.noTeamLeft' : 'board.noTeam')}
            </p>
          )}
          {i.teams.length > 0 && (
            <ul className="flex flex-col">
              {i.teams.map((team) => (
                <li key={team.id} className="flex flex-col gap-2 py-3 border-b first:pt-0" style={line}>
                  <div className="flex justify-between gap-3">
                    <span className="font-bold">{team.name}</span>
                    {team.status_started_at_ms && !i.closed_at && (
                      <span className="tabular-nums" style={muted}>{formatElapsed(Number(team.status_started_at_ms), now)}</span>
                    )}
                  </div>
                  {i.closed_at ? <span>{team.status_name}</span> : (
                    <TeamStatusSelect intervention={i} team={team} statuses={statuses} actions={actions} isBusy={isBusy} />
                  )}
                  {!i.closed_at && aidPosts.length > 1 && (
                    <label className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">
                      {t('dossier.aidPost')}
                      <select
                        value={String(team.aid_post_id ?? '')}
                        disabled={isBusy(`post-${team.id}`)}
                        onChange={(e) => void moveToAidPost(team.id, e.target.value)}
                        className="flex-1 min-w-40 min-h-11 px-2 border rounded-lg font-normal text-[15px]"
                        style={field}
                      >
                        {!team.aid_post_id && <option value="">{t('teams.noPost')}</option>}
                        {aidPosts.map((post) => <option key={post.id} value={String(post.id)}>{post.name}</option>)}
                      </select>
                    </label>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!i.closed_at && (
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-expanded={requesting} onClick={() => setRequesting(!requesting)} className={btn} style={i.teams.length === 0 ? primary : secondary}>
                {t(requesting ? 'board.ready' : 'dossier.request')}
              </button>
              {i.teams.length === 0 && (
                <button type="button" disabled={isBusy(`close-${i.id}`)} onClick={() => actions.close(i)} className={btn} style={secondary}>{t('dossier.close')}</button>
              )}
            </div>
          )}
          {!i.closed_at && requesting && (
            <RequestLists target={i} teams={teams} interventions={interventions} statuses={statuses} actions={actions} isBusy={isBusy} formatTime={formatTime} />
          )}
        </section>

        <section className="flex flex-col gap-3 min-w-0">
          <h3 className="text-lg font-bold">{t('timeline.title')}</h3>
          <NoteInput key={i.id} intervention={i} notes={notes} />
          <ol className="flex flex-col gap-2">
            {notes.pending(i.id).filter((note) => !messagesOf(i).some((m) => m.id === note.id)).map((note) => (
              <li key={`pending-${note.key}`} className="flex items-baseline gap-3">
                <time className="w-12 flex-none font-bold tabular-nums">{formatTime(note.at)}</time>
                <span className="flex-1 min-w-0 break-words whitespace-pre-wrap px-3 py-2 rounded-lg font-semibold" style={selectedStyle}>
                  {note.text}<NoteState note={note} notes={notes} />
                </span>
              </li>
            ))}
            {buildTimeline(i, messagesOf(i)).map((entry) => (
              <li key={entry.key} className="flex items-baseline gap-3">
                <time className="w-12 flex-none font-bold tabular-nums">{formatTime(entry.at)}</time>
                <span
                  className={`flex-1 min-w-0 break-words whitespace-pre-wrap px-3 ${entry.kind === 'message' ? 'py-2 rounded-lg font-semibold' : ''}`}
                  style={entry.kind === 'message' ? selectedStyle : undefined}
                >
                  {lineText(entry)}
                  {entry.kind === 'message' && entry.by && <span className="text-sm font-normal" style={muted}> {entry.by}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {hasRole(['ROOT', 'ADMIN']) && (
        <div className="pt-4 border-t flex justify-end" style={line}>
          <button type="button" onClick={() => setDeleting(true)} className={btn} style={danger}>{t('dossier.delete')}</button>
        </div>
      )}
    </article>
  );

  const detailOpen = creating || Boolean(chosen);
  return (
    <div className="flex flex-col lg:flex-row lg:items-start gap-6">
      <section aria-label={t('tab.interventions')} className={`${detailOpen ? 'hidden lg:flex' : 'flex'} w-full lg:w-110 flex-none flex-col gap-3`}>
        <div className="flex flex-wrap gap-2">
          {filterButton(false, t('board.filter.open'), open.length)}
          {filterButton(true, t('board.filter.closed'), closed.length)}
          <button type="button" onClick={() => { choose(null); setCreating(true); }} className={`${btn} flex-1`} style={primary}>{t('dossier.new')}</button>
        </div>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('dossier.search')} placeholder={t('dossier.search')} className={input} style={field} />
        {list.length === 0
          ? <p className={`${panel} p-6 text-center`} style={{ ...card, ...muted }}>{t(search ? 'common.nothingFound' : 'board.empty')}</p>
          : <ul className="flex flex-col gap-2 lg:max-h-[calc(100vh-15rem)] lg:overflow-y-auto lg:p-0.5">{list.map(listItem)}</ul>}
      </section>

      <div className={`${detailOpen ? 'block' : 'hidden lg:block'} flex-1 min-w-0`}>
        <Link
          to="?tab=interventions"
          onClick={() => setCreating(false)}
          className="lg:hidden inline-flex items-center min-h-11 font-semibold underline underline-offset-2"
        >
          {t('dossier.back')}
        </Link>
        {creating ? (
          <div className={`${panel} p-5 max-w-xl`} style={card}>
            <NewInterventionForm
              eventId={event.id}
              actions={requests}
              onCancel={() => setCreating(false)}
              onCreated={(id) => {
                setShowClosed(false);
                choose(id);
                setRequesting(true);
              }}
            />
          </div>
        ) : current && dossier(current)}
      </div>

      {noticeBar}
      {deleting && current && (
        <ConfirmDeleteDialog
          title={t('intervention.delete.title', { number: current.intervention_number ?? '-' })}
          confirmLabel={t('common.delete')}
          onCancel={() => setDeleting(false)}
          onConfirm={async () => {
            let error: string | null = null;
            const done = await send('DELETE', `/api/interventions/${current.id}`, {}, (data) => {
              error = t(data?.error || 'board.failed');
              return true;
            });
            if (!done) return error;
            setDeleting(false);
            choose(null);
            return null;
          }}
        >
          <p className="font-semibold">{current.title}</p>
          <p>{t('intervention.delete.body')}</p>
        </ConfirmDeleteDialog>
      )}
    </div>
  );
}
