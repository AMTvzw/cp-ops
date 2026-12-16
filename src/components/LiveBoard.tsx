import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { useUser } from '../contexts/UserContext';
import type { Intervention } from '../types';
import { closedInterventions, numberOf, openInterventions } from '../utils/interventions';
import { teamRows } from '../utils/teamRows';
import { formatElapsed, toMs } from '../utils/time';
import { NewInterventionForm, RequestLists, TeamLine, TeamStatusSelect, UrgencySelect, useInterventionActions } from './event/interventionParts';
import { LatestNotes, NoteInput } from './event/noteParts';
import type { TabProps } from './event/types';
import { btn, card, field, line, muted, primary, secondary, toggle, waiting } from './event/ui';
import { useActions } from './event/useActions';

type Filter = 'open' | 'waiting' | 'services' | 'closed';
type Panel = { mode: 'teams' } | { mode: 'new' } | { mode: 'request'; interventionId: number };

export default function LiveBoard({
  event, interventions, teams, statuses, now, night, onToggleNight, formatTime, onRefresh, notes,
}: TabProps & { night: boolean; onToggleNight: () => void }) {
  const { t } = useUser();
  const [filter, setFilter] = useState<Filter>('open');
  const [panel, setPanel] = useState<Panel>({ mode: 'teams' });
  const panelRef = useRef<HTMLElement>(null);
  const requests = useActions(onRefresh);
  const { isBusy, noticeBar } = requests;
  const actions = useInterventionActions(requests, statuses);

  const open = openInterventions(interventions);
  const lists: Record<Filter, Intervention[]> = {
    open,
    waiting: open.filter((i) => i.teams.length === 0),
    services: open.filter((i) => (i.services?.length || 0) > 0),
    closed: closedInterventions(interventions),
  };
  const rows = [...lists[filter]];
  // Waar je nog aan het typen bent, blijft staan, ook als een collega de interventie intussen sluit.
  const shown = useRef<{ filter: Filter; ids: number[] }>({ filter, ids: [] });
  if (shown.current.filter === filter) {
    shown.current.ids.forEach((id, index) => {
      const kept = !rows.some((i) => i.id === id) && notes.hasUnsaved(id) && interventions.find((i) => i.id === id);
      if (kept) rows.splice(index, 0, kept);
    });
  }
  shown.current = { filter, ids: rows.map((i) => i.id) };
  const board = teamRows(teams, interventions);
  const freeTeams = board.filter((row) => row.state === 'free');
  const busyTeams = board.filter((row) => row.state === 'busy');
  const target = panel.mode === 'request' ? open.find((i) => i.id === panel.interventionId) : undefined;

  const openPanel = (next: Panel) => {
    setPanel(next);
    // Op een klein scherm staat het paneel boven de lijst: breng het in beeld.
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    window.requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: 'start' }));
  };

  const filterButton = (id: Filter, text: string) => (
    <button
      key={id}
      type="button"
      aria-pressed={filter === id}
      onClick={() => setFilter(id)}
      className={`${btn} flex-1 sm:flex-none`}
      style={toggle(filter === id)}
    >
      {text} ({lists[id].length})
    </button>
  );

  const title = (i: Intervention) => (
    <Link to={`?tab=interventions&i=${i.id}`} title={t('dossier.open')} className="hover:underline underline-offset-2">{numberOf(i)} {i.title}</Link>
  );
  const urgencyCell = (i: Intervention) => <UrgencySelect intervention={i} actions={actions} isBusy={isBusy} />;
  const statusSelect = (i: Intervention, team: Intervention['teams'][number]) => (
    <TeamStatusSelect intervention={i} team={team} statuses={statuses} actions={actions} isBusy={isBusy} />
  );

  const serviceTags = (i: Intervention) => i.services?.map((s) => {
    const onScene = s.state === 'on_scene';
    const at = formatTime(onScene && s.on_scene_at_ms ? s.on_scene_at_ms : s.requested_at_ms);
    return (
      <span
        key={s.service}
        title={at}
        className={`px-2 py-0.5 rounded-md border whitespace-nowrap text-sm font-semibold ${onScene ? '' : 'border-dashed'}`}
        style={onScene ? primary : { ...field, borderColor: 'var(--app-text)' }}
      >
        {t(`board.tag.${s.service}`)} {t(onScene ? 'board.state.on_scene' : 'board.state.requested')}
      </span>
    );
  });

  const openFor = (i: Intervention) => formatElapsed(toMs(i.created_at), i.closed_at ? toMs(i.closed_at) : now);
  const waitingStyle = (i: Intervention): React.CSSProperties => (!i.closed_at && i.teams.length === 0 ? waiting : {});

  const requestButton = (i: Intervention, full = false) => (
    <button
      type="button"
      onClick={() => openPanel({ mode: 'request', interventionId: i.id })}
      aria-label={t('board.requestFor', { number: numberOf(i) })}
      className={`${btn} ${full ? 'w-full' : ''}`}
      style={secondary}
    >
      {t('board.request')}
    </button>
  );

  const latestNotes = (i: Intervention) => <LatestNotes intervention={i} notes={notes} now={now} formatTime={formatTime} />;
  const canType = (i: Intervention) => !i.closed_at || notes.hasUnsaved(i.id);
  const hasNotes = (i: Intervention) => (i.notes?.length || 0) + notes.pending(i.id).length > 0;

  const noTeamLabel = (i: Intervention) => t((i.team_history?.length || 0) > 0 ? 'board.noTeamLeft' : 'board.noTeam');

  const closeButton = (i: Intervention, full = false) => (
    <button
      type="button"
      disabled={isBusy(`close-${i.id}`)}
      onClick={() => actions.close(i)}
      aria-label={t('board.closeOf', { number: numberOf(i) })}
      className={`${btn} ${full ? 'w-full' : ''}`}
      style={secondary}
    >
      {t('board.close')}
    </button>
  );

  const sendButton = (i: Intervention, full = false) => (
    <button
      type="button"
      onClick={() => openPanel({ mode: 'request', interventionId: i.id })}
      className={`${btn} ${full ? 'w-full' : ''}`}
      style={primary}
    >
      {t('board.sendTeam')}
    </button>
  );

  return (
    <div className="flex flex-col lg:flex-row lg:items-start gap-6">
      <section aria-label={t('board.title')} className="flex-1 min-w-0 flex flex-col gap-4 order-2 lg:order-1">
        <div className="flex flex-wrap gap-2">
          {filterButton('open', t('board.filter.open'))}
          {filterButton('waiting', t('board.filter.waiting'))}
          {filterButton('services', t('board.filter.services'))}
          {filterButton('closed', t('board.filter.closed'))}
          <button type="button" onClick={onToggleNight} className={`${btn} flex items-center gap-2 ml-auto`} style={secondary}>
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
                  const withNotes = canType(i) || hasNotes(i);
                  const tdBase = 'px-3 py-2.5 align-top';
                  // De opmerkingen horen bij de rij erboven: de lijn komt pas daaronder.
                  const td = `${tdBase} ${withNotes ? '' : 'border-b'}`;
                  return (
                    <React.Fragment key={i.id}>
                    <tr>
                      <td rowSpan={withNotes ? 2 : 1} className={`${tdBase} border-b`} style={cell}>{urgencyCell(i)}</td>
                      <th scope="row" className={`${td} font-normal w-[20%]`} style={cell}>
                        <div className="text-[17px] font-bold break-words">{title(i)}</div>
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
                    {withNotes && (
                      <tr>
                        <td colSpan={5} className="px-3 pb-3 align-top border-b" style={cell}>
                          <div className="flex items-start gap-4">
                            {canType(i) && <NoteInput key={i.id} intervention={i} notes={notes} className="w-[45%] flex-none" />}
                            <div className="flex-1 min-w-0 self-center">{latestNotes(i)}</div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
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
                <h3 className="text-lg font-bold break-words">{title(i)}</h3>
                <div className="font-semibold">{i.location || t('board.noLocation')}</div>
                {i.description && <div className="text-sm break-words" style={muted}>{i.description}</div>}
              </div>
              {latestNotes(i)}
              {canType(i) && <NoteInput key={i.id} intervention={i} notes={notes} />}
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
          <NewInterventionForm
            eventId={event.id}
            actions={requests}
            onCancel={() => setPanel({ mode: 'teams' })}
            onCreated={(id) => {
              setFilter('open');
              setPanel({ mode: 'request', interventionId: id });
            }}
          />
        )}

        {panel.mode === 'request' && target && (
          <>
            <h2 className="text-xl font-bold break-words">{t('board.requestFor', { number: numberOf(target) })} {target.title}</h2>
            <RequestLists target={target} teams={teams} interventions={interventions} statuses={statuses} actions={actions} isBusy={isBusy} formatTime={formatTime} />
            <button type="button" onClick={() => setPanel({ mode: 'teams' })} className={btn} style={secondary}>{t('board.ready')}</button>
          </>
        )}

        {(panel.mode === 'teams' || (panel.mode === 'request' && !target)) && (
          <>
            <h2 className="text-xl font-bold">{t('board.teams')}</h2>
            <h3 className="font-bold" style={{ color: 'var(--board-free)' }}>{t('board.free')} ({freeTeams.length})</h3>
            <ul>{freeTeams.map(({ team }) => <TeamLine key={team.id} team={team} />)}</ul>
            <h3 className="font-bold">{t('board.busy')} ({busyTeams.length})</h3>
            <ul>
              {busyTeams.map(({ team, task }) => (
                <li key={team.id} className="flex items-center justify-between gap-3 min-h-10 border-b" style={line}>
                  <span className="font-bold">{team.name}</span>
                  <span className="text-sm text-right break-words min-w-0" style={muted}>{numberOf(task!)} {task!.title}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>

      {noticeBar}
    </div>
  );
}
