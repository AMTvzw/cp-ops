import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useUser } from '../../contexts/UserContext';
import type { LogLine } from '../../types';
import { trackedFetchJson } from '../../utils/connection';
import { todayKey } from '../../utils/eventDates';
import { numberOf } from '../../utils/interventions';
import type { TabProps } from './types';
import { btn, card, field, input, label, line, muted, panel, primary, secondary } from './ui';
import { useActions } from './useActions';

const PAGE = 50;
const REFRESH_MS = 15_000;
const SEARCH_DELAY_MS = 300;

/** 'i12' of 't3' uit de keuzelijst naar het veld dat de server verwacht. */
const linkOf = (value: string) => {
  const id = Number(value.slice(1)) || null;
  return { intervention_id: value.startsWith('i') ? id : null, team_id: value.startsWith('t') ? id : null };
};

export default function LogbookTab({ event, interventions, teams, onRefresh }: TabProps) {
  const { t, settings, languageCode, hasRole } = useUser();
  const timeZone = settings.timezone || 'Europe/Brussels';
  const locale = languageCode === 'nl' ? 'nl-BE' : 'en-GB';
  const [note, setNote] = useState('');
  const [noteLink, setNoteLink] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [about, setAbout] = useState('');
  const [userId, setUserId] = useState('');
  const [users, setUsers] = useState<Array<{ id: number; username: string }>>([]);
  const [lines, setLines] = useState<LogLine[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(typed.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [typed]);
  useEffect(() => setLimit(PAGE), [search, about, userId]);

  const load = useCallback(async () => {
    const { intervention_id, team_id } = linkOf(about);
    const fetchPage = (page: number) => {
      const query = new URLSearchParams({ limit: String(PAGE), page: String(page) });
      if (search) query.set('q', search);
      if (userId) query.set('user_id', userId);
      if (intervention_id) query.set('intervention_id', String(intervention_id));
      if (team_id) query.set('team_id', String(team_id));
      return trackedFetchJson<{ items: LogLine[]; hasMore: boolean }>(`/api/events/${event.id}/logs?${query}`);
    };
    const pages = await Promise.all(Array.from({ length: limit / PAGE }, (_, index) => fetchPage(index + 1)));
    if (pages.some(({ response, data }) => !response.ok || !data)) return null;
    // Komt er intussen een regel bij, dan schuiven de pagina's op: zonder filter zou een regel dubbel staan.
    const unique = new Map(pages.flatMap(({ data }) => data!.items).map((entry) => [entry.id, entry]));
    return { lines: [...unique.values()], hasMore: pages[pages.length - 1].data!.hasMore };
  }, [event.id, search, about, userId, limit]);

  useEffect(() => {
    let stale = false;
    const refresh = () => load()
      .then((result) => {
        if (stale || !result) return;
        setLines(result.lines);
        setHasMore(result.hasMore);
      })
      .catch(() => undefined);
    void refresh();
    const interval = window.setInterval(refresh, REFRESH_MS);
    return () => {
      stale = true;
      window.clearInterval(interval);
    };
  }, [load]);

  useEffect(() => {
    trackedFetchJson<Array<{ id: number; username: string }>>(`/api/events/${event.id}/log-users`)
      .then(({ response, data }) => { if (response.ok && Array.isArray(data)) setUsers(data); })
      .catch(() => undefined);
  }, [event.id]);

  const { busyKey, run, send, noticeBar } = useActions(async () => {
    const result = await load().catch(() => null);
    if (result) {
      setLines(result.lines);
      setHasMore(result.hasMore);
    }
    await onRefresh();
  });

  const linkOptions = (
    <>
      <optgroup label={t('tab.interventions')}>
        {[...interventions].reverse().map((i) => <option key={i.id} value={`i${i.id}`}>{numberOf(i)} {i.title}</option>)}
      </optgroup>
      <optgroup label={t('board.teams')}>
        {teams.map((team) => <option key={team.id} value={`t${team.id}`}>{team.name}</option>)}
      </optgroup>
    </>
  );

  const today = todayKey(timeZone);
  const days = new Map<string, LogLine[]>();
  for (const entry of lines || []) {
    const key = todayKey(timeZone, new Date(entry.created_at));
    days.set(key, [...(days.get(key) || []), entry]);
  }
  const dayName = (key: string) => key === today ? t('common.today')
    : new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
  const clock = (value: string) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone }).format(new Date(value));
  const belongsTo = (entry: LogLine) => {
    const i = interventions.find((x) => Number(x.id) === Number(entry.intervention_id));
    const team = teams.find((x) => Number(x.id) === Number(entry.team_id));
    return (
      <>
        {i && <Link to={`?tab=interventions&i=${i.id}`} className="underline underline-offset-2">{numberOf(i)} {i.title}</Link>}
        {i && team && ', '}
        {team?.name}
      </>
    );
  };
  const filtered = Boolean(typed || about || userId);
  const th = 'px-3 py-2.5 text-left text-sm font-semibold border-b';
  const td = 'px-3 py-2.5 align-top border-b group-last:border-b-0';

  return (
    <div className="flex flex-col gap-4">
      <form
        className={`${panel} p-4 flex flex-wrap items-end gap-3`}
        style={card}
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim()) return;
          void run('note', async () => {
            if (await send('POST', `/api/events/${event.id}/logs`, { message: note.trim(), ...linkOf(noteLink) })) {
              setNote('');
              setNoteLink('');
            }
          });
        }}
      >
        <label className={`${label} basis-80 grow-[3]`}>{t('log.new')}
          <input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder={t('log.newHint')} className={input} style={field} />
        </label>
        <label className={`${label} basis-56 grow`}>{t('log.link')}
          <select value={noteLink} onChange={(e) => setNoteLink(e.target.value)} className={input} style={field}>
            <option value="">{t('log.general')}</option>
            {linkOptions}
          </select>
        </label>
        <button type="submit" disabled={busyKey === 'note'} className={btn} style={primary}>{t('timeline.add')}</button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} aria-label={t('log.search')} placeholder={t('log.search')} className={`${input} sm:!w-80`} style={field} />
        <select value={about} onChange={(e) => setAbout(e.target.value)} aria-label={t('log.about')} className={`${input} sm:!w-72`} style={field}>
          <option value="">{t('log.everything')}</option>
          {linkOptions}
        </select>
        <select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label={t('log.user')} className={`${input} sm:!w-48`} style={field}>
          <option value="">{t('log.allUsers')}</option>
          {users.map((user) => <option key={user.id} value={String(user.id)}>{user.username}</option>)}
        </select>
        {filtered && (
          <button type="button" onClick={() => { setTyped(''); setSearch(''); setAbout(''); setUserId(''); }} className={btn} style={secondary}>{t('log.clear')}</button>
        )}
        {hasRole(['ROOT', 'ADMIN']) && (
          <Link to="?tab=event&section=export" className="ml-auto min-h-11 inline-flex items-center font-semibold underline underline-offset-2">{t('log.export')}</Link>
        )}
      </div>

      {!lines && <p role="status" style={muted}>{t('common.loading')}</p>}
      {lines?.length === 0 && <p className={`${panel} p-8 text-center`} style={{ ...card, ...muted }}>{t(filtered ? 'common.nothingFound' : 'log.empty')}</p>}

      {[...days].map(([key, entries]) => (
        <section key={key} className="flex flex-col gap-2">
          <h2 className="text-lg font-bold first-letter:uppercase">{dayName(key)}</h2>
          <table className={`hidden md:table w-full table-fixed border-separate border-spacing-0 ${panel}`} style={card}>
            <thead>
              <tr>
                <th scope="col" className={`${th} w-28`} style={{ ...line, ...muted }}>{t('log.col.time')}</th>
                <th scope="col" className={th} style={{ ...line, ...muted }}>{t('log.col.what')}</th>
                <th scope="col" className={`${th} w-[26%]`} style={{ ...line, ...muted }}>{t('log.col.link')}</th>
                <th scope="col" className={`${th} w-36`} style={{ ...line, ...muted }}>{t('log.col.by')}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="group">
                  <td className={`${td} font-bold tabular-nums`} style={line}>{clock(entry.created_at)}</td>
                  <td className={`${td} break-words whitespace-pre-wrap`} style={line}>{entry.message}</td>
                  <td className={`${td} break-words font-semibold`} style={line}>{belongsTo(entry)}</td>
                  <td className={`${td} break-words`} style={{ ...line, ...muted }}>{entry.actor_username || t('log.system')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className={`md:hidden ${panel}`} style={card}>
            {entries.map((entry) => (
              <li key={entry.id} className="px-4 py-3 border-b last:border-b-0" style={line}>
                <div className="text-sm" style={muted}><span className="font-bold tabular-nums">{clock(entry.created_at)}</span> {entry.actor_username || t('log.system')}</div>
                <div className="break-words whitespace-pre-wrap">{entry.message}</div>
                <div className="text-sm font-semibold break-words">{belongsTo(entry)}</div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {hasMore && <button type="button" onClick={() => setLimit((value) => value + PAGE)} className={`${btn} self-center`} style={secondary}>{t('log.older')}</button>}
      {noticeBar}
    </div>
  );
}
