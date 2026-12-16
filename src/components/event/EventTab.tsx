import React, { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useUser } from '../../contexts/UserContext';
import type { EventInfo, Status } from '../../types';
import { trackedFetch, trackedFetchJson } from '../../utils/connection';
import { dateLocale, formatEventDates } from '../../utils/eventDates';
import ConfirmDeleteDialog from '../ConfirmDeleteDialog';
import type { TabProps } from './types';
import { btn, card, danger, field, input, label, line, muted, panel, primary, secondary } from './ui';
import { useActions } from './useActions';

const SECTIONS = ['info', 'access', 'types', 'statuses', 'export', 'delete'] as const;
type Section = typeof SECTIONS[number];
const FIELDS = ['name', 'location', 'date', 'end_date', 'organizer', 'contact_info'] as const;
const FIELD_LABEL = {
  name: 'dashboard.form.name', location: 'dashboard.form.location', date: 'dashboard.form.start', end_date: 'dashboard.form.end',
  organizer: 'dashboard.form.organizer', contact_info: 'dashboard.form.contact',
} as const;

const yellow = { backgroundColor: 'var(--board-waiting)', borderColor: '#a89f00' };

/** Gegevens en instellingen van één evenement. Een operator ziet enkel de gegevens. */
export default function EventTab(props: TabProps) {
  const { t, hasRole } = useUser();
  const [params, setParams] = useSearchParams();
  const isAdmin = hasRole(['ROOT', 'ADMIN']);
  const requested = params.get('section') as Section;
  const section = isAdmin && SECTIONS.includes(requested) ? requested : 'info';

  if (!isAdmin) return <div className={`${panel} p-5 sm:p-6 max-w-4xl`} style={card}><ReadOnlyInfo event={props.event} /></div>;

  return (
    <div className="flex flex-col lg:flex-row lg:items-start gap-6">
      <nav aria-label={t('event.sections')} className={`${panel} w-full lg:w-60 flex-none p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1`} style={card}>
        {SECTIONS.map((id) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? 'page' : undefined}
            onClick={() => setParams({ tab: 'event', section: id })}
            className={`min-h-11 px-3.5 rounded-lg text-left ${section === id ? 'font-bold' : 'font-semibold'}`}
            style={section === id ? primary : id === 'delete' ? { color: danger.color } : undefined}
          >
            {t(`event.section.${id}`)}
          </button>
        ))}
      </nav>
      <section aria-label={t(`event.section.${section}`)} className={`${panel} flex-1 min-w-0 p-5 sm:p-6 flex flex-col gap-5`} style={card}>
        <div>
          <h2 className="text-xl font-bold">{t(`event.section.${section}`)}</h2>
          <p style={muted}>{t(`event.sectionHint.${section}`)}</p>
        </div>
        {section === 'info' && <InfoForm {...props} />}
        {section === 'access' && <AccessForm {...props} />}
        {section === 'types' && <TeamTypes {...props} />}
        {section === 'statuses' && <Statuses {...props} />}
        {section === 'export' && <Export {...props} />}
        {section === 'delete' && <DeleteEvent {...props} />}
      </section>
    </div>
  );
}

function ReadOnlyInfo({ event }: { event: EventInfo }) {
  const { t, languageCode } = useUser();
  const entries: Array<[string, string | null | undefined]> = [
    [t('dashboard.col.date'), formatEventDates(event, dateLocale(languageCode), t('dashboard.until'))],
    [t('dashboard.form.location'), event.location],
    [t('dashboard.form.organizer'), event.organizer],
    [t('dashboard.form.contact'), event.contact_info],
    [t('dashboard.form.description'), event.description],
  ];
  return (
    <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-4">
      {entries.map(([name, value]) => (
        <div key={name} className="min-w-0">
          <dt className="text-sm font-semibold" style={muted}>{name}</dt>
          <dd className="text-lg whitespace-pre-wrap break-words">{value || '-'}</dd>
        </div>
      ))}
    </dl>
  );
}

const formOf = (event: EventInfo) => ({
  name: event.name || '', date: event.date || '', end_date: event.end_date || '', location: event.location || '',
  organizer: event.organizer || '', contact_info: event.contact_info || '', description: event.description || '',
});

/** Balk die pas verschijnt als er iets te bewaren valt. */
function UnsavedBar({ busy, onUndo }: { busy: boolean; onUndo: () => void }) {
  const { t } = useUser();
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-lg border" style={yellow}>
      <span className="flex-1 min-w-48 font-semibold">{t('event.unsaved')}</span>
      <button type="button" onClick={onUndo} disabled={busy} className={btn} style={secondary}>{t('board.undo')}</button>
      <button type="submit" disabled={busy} className={btn} style={primary}>{t('common.save')}</button>
    </div>
  );
}

function InfoForm({ event, onRefresh }: TabProps) {
  const { t } = useUser();
  const { busyKey, run, send, notify, noticeBar } = useActions(onRefresh);
  // Enkel wat je zelf wijzigt: zo overschrijft een verversing niets en blijft de rest actueel.
  const [changes, setChanges] = useState<Partial<ReturnType<typeof formOf>>>({});
  const saved = formOf(event);
  const form = { ...saved, ...changes };
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run('info', async () => {
          if (await send('PATCH', `/api/events/${event.id}`, form)) {
            setChanges({});
            notify({ text: t('common.saved') });
          }
        });
      }}
    >
      <div className="grid md:grid-cols-2 gap-4">
        {FIELDS.map((key) => (
          <label key={key} className={label}>{t(FIELD_LABEL[key])}
            <input
              type={key === 'date' || key === 'end_date' ? 'date' : 'text'}
              required={key === 'name' || key === 'date'}
              min={key === 'end_date' ? form.date : undefined}
              maxLength={255}
              value={form[key]}
              onChange={(e) => setChanges({ ...changes, [key]: e.target.value })}
              className={input}
              style={field}
            />
          </label>
        ))}
      </div>
      <label className={label}>{t('dashboard.form.description')}
        <textarea rows={5} value={form.description} onChange={(e) => setChanges({ ...changes, description: e.target.value })} className={`${input} py-2`} style={field} />
      </label>
      {dirty && <UnsavedBar busy={busyKey !== null} onUndo={() => setChanges({})} />}
      {noticeBar}
    </form>
  );
}

interface AccessRow { id: number; username: string; role: string; allowed: boolean; aid_post_id: string }

function AccessForm({ event, aidPosts, onRefresh }: TabProps) {
  const { t } = useUser();
  const [rows, setRows] = useState<AccessRow[] | null>(null);
  const [saved, setSaved] = useState('');
  const [failed, setFailed] = useState(false);

  const load = async () => {
    const [users, assigned] = await Promise.all([
      trackedFetchJson<Array<{ id: number; username: string; role: string }>>('/api/users'),
      trackedFetchJson<Array<{ id: number; aid_post_id: number | null }>>(`/api/events/${event.id}/assignments`),
    ]);
    if (!users.response.ok || !users.data || !assigned.response.ok || !assigned.data) throw new Error('access');
    const byId = new Map(assigned.data.map((row) => [Number(row.id), row]));
    const next = users.data
      .filter((user) => user.role === 'OPERATOR' || user.role === 'VIEWER')
      .sort((a, b) => a.username.localeCompare(b.username))
      .map(({ id, username, role }) => ({ id, username, role, allowed: byId.has(Number(id)), aid_post_id: String(byId.get(Number(id))?.aid_post_id || '') }));
    setRows(next);
    setSaved(JSON.stringify(next));
  };
  useEffect(() => {
    load().catch(() => setFailed(true));
  }, [event.id]);

  const { busyKey, run, send, notify, noticeBar } = useActions(onRefresh);
  if (failed) return <p role="alert" style={{ color: danger.color }}>{t('event.access.failed')}</p>;
  if (!rows) return <p role="status" style={muted}>{t('common.loading')}</p>;
  if (rows.length === 0) return <p style={muted}>{t('event.access.none')}</p>;

  const change = (id: number, patch: Partial<AccessRow>) => setRows(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const incomplete = (row: AccessRow) => row.allowed && row.role === 'VIEWER' && !row.aid_post_id;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (rows.some(incomplete)) return;
        void run('access', async () => {
          const assignments = rows.filter((row) => row.allowed).map((row) => ({ user_id: row.id, aid_post_id: row.aid_post_id ? Number(row.aid_post_id) : null }));
          if (await send('PUT', `/api/events/${event.id}/assignments`, { assignments })) {
            setSaved(JSON.stringify(rows));
            notify({ text: t('common.saved') });
          }
        });
      }}
    >
      <ul>
        {rows.map((row) => (
          <li key={row.id} className="min-h-16 py-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-b" style={line}>
            <label className="flex-1 min-w-60 min-h-11 flex items-center gap-3">
              <input
                type="checkbox"
                checked={row.allowed}
                onChange={(e) => change(row.id, {
                  allowed: e.target.checked,
                  // Is er maar één hulppost, dan valt er niets te kiezen.
                  ...(e.target.checked && row.role === 'VIEWER' && !row.aid_post_id && aidPosts.length === 1 ? { aid_post_id: String(aidPosts[0].id) } : {}),
                })}
                className="w-5 h-5"
              />
              <span className="min-w-0">
                <span className="block font-bold break-words">{row.username}</span>
                <span className="block text-sm" style={muted}>{t(`role.${row.role}`)}, {t(`event.access.${row.role}`)}</span>
              </span>
            </label>
            {row.allowed && (
              <select
                required={row.role === 'VIEWER'}
                value={row.aid_post_id}
                onChange={(e) => change(row.id, { aid_post_id: e.target.value })}
                aria-label={t('event.access.postOf', { name: row.username })}
                className={`${input} sm:!w-64`}
                style={field}
              >
                <option value="">{t(row.role === 'VIEWER' ? 'event.access.choosePost' : 'teams.noPost')}</option>
                {aidPosts.map((post) => <option key={post.id} value={String(post.id)}>{post.name}</option>)}
              </select>
            )}
          </li>
        ))}
      </ul>
      {JSON.stringify(rows) !== saved && <UnsavedBar busy={busyKey !== null} onUndo={() => setRows(JSON.parse(saved))} />}
      {noticeBar}
    </form>
  );
}

/** Kiezen wat er in de plaats komt van een status of ploegsoort die nog gebruikt wordt. */
function ReplaceBox({ name, options, busy, onReplace, onCancel }: {
  key?: React.Key; name: string; options: Array<{ id: number; name: string }>; busy: boolean; onReplace: (id: number) => void; onCancel: () => void;
}) {
  const { t } = useUser();
  const [choice, setChoice] = useState(String(options[0]?.id ?? ''));
  return (
    <div role="alert" className="flex flex-wrap items-end gap-3 p-4 rounded-lg border" style={yellow}>
      <label className={`${label} flex-1 basis-72`}>{t('event.replace', { name })}
        <select autoFocus value={choice} onChange={(e) => setChoice(e.target.value)} className={input} style={field}>
          {options.map((option) => <option key={option.id} value={String(option.id)}>{option.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy || !choice} onClick={() => onReplace(Number(choice))} className={btn} style={primary}>{t('event.replaceConfirm')}</button>
      <button type="button" onClick={onCancel} className={btn} style={secondary}>{t('common.cancel')}</button>
    </div>
  );
}

function TeamTypes({ event, teamTypes, onRefresh }: TabProps) {
  const { t } = useUser();
  const { busyKey, run, send, noticeBar } = useActions(onRefresh);
  const [names, setNames] = useState<Record<number, string>>({});
  const [added, setAdded] = useState('');
  const [replacing, setReplacing] = useState<{ id: number; name: string } | null>(null);

  const remove = (type: { id: number; name: string }, body = {}) => run(`type-${type.id}`, async () => {
    const done = await send('DELETE', `/api/team-types/${type.id}`, body, (data) => {
      if (data?.code !== 'TEAM_TYPE_LINKED') return false;
      setReplacing(type);
      return true;
    });
    if (done) setReplacing(null);
  });

  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      {replacing && (
        <ReplaceBox
          key={replacing.id}
          name={replacing.name}
          options={teamTypes.filter((type) => type.id !== replacing.id)}
          busy={busyKey !== null}
          onReplace={(id) => void remove(replacing, { action: 'reassign', reassign_to_type_id: id })}
          onCancel={() => setReplacing(null)}
        />
      )}
      <ul className="flex flex-col gap-2">
        {teamTypes.map((type) => {
          const name = names[type.id] ?? type.name;
          const changed = name.trim() !== type.name;
          return (
            <li key={type.id}>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!changed || !name.trim()) return;
                  void run(`type-${type.id}`, async () => {
                    if (await send('PATCH', `/api/team-types/${type.id}`, { name: name.trim() })) setNames(({ [type.id]: _, ...rest }) => rest);
                  });
                }}
              >
                <input value={name} maxLength={255} onChange={(e) => setNames({ ...names, [type.id]: e.target.value })} aria-label={t('event.nameOf', { name: type.name })} className={`${input} flex-1`} style={field} />
                {changed
                  ? <button type="submit" disabled={busyKey !== null || !name.trim()} className={btn} style={primary}>{t('common.save')}</button>
                  : <button type="button" disabled={busyKey !== null} onClick={() => void remove(type)} aria-label={t('event.deleteOf', { name: type.name })} className={btn} style={secondary}>{t('common.delete')}</button>}
              </form>
            </li>
          );
        })}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!added.trim()) return;
          void run('type', async () => {
            if (await send('POST', `/api/events/${event.id}/team-types`, { name: added.trim() })) setAdded('');
          });
        }}
      >
        <input value={added} maxLength={255} onChange={(e) => setAdded(e.target.value)} aria-label={t('event.types.new')} placeholder={t('event.types.new')} className={`${input} flex-1`} style={field} />
        <button type="submit" disabled={busyKey !== null} className={btn} style={primary}>{t('event.add')}</button>
      </form>
      {noticeBar}
    </div>
  );
}

type Availability = 'free' | 'busy' | 'none';
interface StatusDraft { name: string; color: string; team: Availability; closes: boolean }
const draftOf = (s: Status): StatusDraft => ({
  name: s.name, color: s.color || '#3b82f6', team: Number(s.is_start) === 1 ? 'free' : Number(s.is_busy) === 1 ? 'busy' : 'none', closes: Number(s.is_closed) === 1,
});
const statusBody = (d: StatusDraft) => ({ name: d.name.trim(), color: d.color, is_start: d.team === 'free', is_busy: d.team === 'busy', is_closed: d.closes });

function Statuses({ event, statuses, onRefresh }: TabProps) {
  const { t } = useUser();
  const { busyKey, run, send, notify, noticeBar } = useActions(onRefresh);
  const [drafts, setDrafts] = useState<Record<string, StatusDraft>>({});
  const [replacing, setReplacing] = useState<{ id: number; name: string } | null>(null);

  const rows = statuses.map((status) => ({ key: String(status.id), status, saved: draftOf(status), draft: drafts[status.id] ?? draftOf(status) }));
  const changed = rows.filter((row) => JSON.stringify(row.draft) !== JSON.stringify(row.saved));
  const added = drafts.new;

  const remove = (status: { id: number; name: string }, body = {}) => run(`status-${status.id}`, async () => {
    const done = await send('DELETE', `/api/statuses/${status.id}`, body, (data) => {
      if (data?.code !== 'STATUS_LINKED') return false;
      setReplacing(status);
      return true;
    });
    if (done) setReplacing(null);
  });

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run('statuses', async () => {
      // Eerst wat een ploeg vrij maakt: er moet altijd minstens één beginstatus overblijven.
      const order = [...changed].sort((a, b) => Number(b.draft.team === 'free') - Number(a.draft.team === 'free'));
      for (const row of order) if (!await send('PATCH', `/api/statuses/${row.status.id}`, statusBody(row.draft))) return;
      if (added && !await send('POST', `/api/events/${event.id}/statuses`, statusBody(added))) return;
      setDrafts({});
      notify({ text: t('common.saved') });
    });
  };

  const th = 'px-2 py-2 text-left text-sm font-semibold border-b';
  const td = 'px-2 py-2 border-b';
  const tableRow = (key: string, draft: StatusDraft, name: string, onDelete: () => void) => {
    const change = (patch: Partial<StatusDraft>) => setDrafts({ ...drafts, [key]: { ...draft, ...patch } });
    return (
      <tr key={key}>
        <td className={td} style={line}>
          <input type="color" value={draft.color} onChange={(e) => change({ color: e.target.value })} aria-label={t('event.statuses.colorOf', { name })} className="w-11 h-11 p-1 border rounded-lg" style={field} />
        </td>
        <td className={td} style={line}>
          <input required autoFocus={key === 'new'} maxLength={255} value={draft.name} onChange={(e) => change({ name: e.target.value })} aria-label={t('event.nameOf', { name })} className={`${input} font-semibold`} style={field} />
        </td>
        <td className={td} style={line}>
          <select value={draft.team} onChange={(e) => change({ team: e.target.value as Availability })} aria-label={t('event.statuses.teamAt', { name })} className={input} style={field}>
            <option value="free">{t('board.free')}</option>
            <option value="busy">{t('board.busy')}</option>
            {draft.team === 'none' && <option value="none">{t('event.statuses.unset')}</option>}
          </select>
        </td>
        <td className={td} style={line}>
          <label className="min-h-11 inline-flex items-center gap-2.5">
            <input type="checkbox" checked={draft.closes} onChange={(e) => change({ closes: e.target.checked })} aria-label={t('event.statuses.closesAt', { name })} className="w-5 h-5" />
            {t('event.statuses.yes')}
          </label>
        </td>
        <td className={td} style={line}>
          <button type="button" disabled={busyKey !== null} onClick={onDelete} aria-label={t('event.deleteOf', { name })} className={btn} style={secondary}>{t('common.delete')}</button>
        </td>
      </tr>
    );
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      {replacing && (
        <ReplaceBox
          key={replacing.id}
          name={replacing.name}
          options={statuses.filter((status) => status.id !== replacing.id)}
          busy={busyKey !== null}
          onReplace={(id) => void remove(replacing, { action: 'reassign', reassign_to_status_id: id })}
          onCancel={() => setReplacing(null)}
        />
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-180">
          <thead>
            <tr style={muted}>
              {([['color', 'w-16'], ['name', ''], ['team', 'w-40'], ['closes', 'w-44'], ['delete', 'w-36']] as const).map(([key, width]) => (
                <th key={key} scope="col" className={`${th} ${width}`} style={line}>{t(`event.statuses.col.${key}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => tableRow(row.key, row.draft, row.status.name, () => void remove(row.status)))}
            {added && tableRow('new', added, t('event.statuses.new'), () => setDrafts(({ new: _, ...rest }) => rest))}
          </tbody>
        </table>
      </div>
      {!added && (
        <button type="button" onClick={() => setDrafts({ ...drafts, new: { name: '', color: '#3b82f6', team: 'busy', closes: false } })} className={`${btn} self-start`} style={secondary}>
          {t('event.statuses.new')}
        </button>
      )}
      {(changed.length > 0 || added) && <UnsavedBar busy={busyKey !== null} onUndo={() => setDrafts({})} />}
      {noticeBar}
    </form>
  );
}

const EXPORT_TIMEOUT_MS = 60_000;

/** Haalt een export op en bewaart ze als bestand. */
const download = async (event: EventInfo, type: string, dataset: string) => {
  try {
    const res = await trackedFetch(`/api/events/${event.id}/export?${new URLSearchParams({ format: type, dataset })}`, {}, EXPORT_TIMEOUT_MS);
    if (!res.ok) return false;
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = url;
    const name = event.name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || `event-${event.id}`;
    link.download = `${name} ${dataset} ${format(new Date(), 'yyyy-MM-dd')}.${type === 'excel' ? 'xls' : type}`;
    link.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
};

function Export({ event }: TabProps) {
  const { t } = useUser();
  const [dataset, setDataset] = useState('all');
  const [type, setType] = useState('excel');
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return (
    <form
      className="flex flex-wrap items-end gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setState('busy');
        void download(event, type, dataset).then((ok) => setState(ok ? 'idle' : 'failed'));
      }}
    >
      <label className={`${label} basis-64`}>{t('event.export.what')}
        <select value={dataset} onChange={(e) => setDataset(e.target.value)} className={input} style={field}>
          <option value="all">{t('event.export.all')}</option>
          <option value="logs">{t('tab.logs')}</option>
          <option value="teams">{t('tab.teams')}</option>
          <option value="interventions">{t('tab.interventions')}</option>
        </select>
      </label>
      <label className={`${label} basis-48`}>{t('event.export.type')}
        <select value={type} onChange={(e) => setType(e.target.value)} className={input} style={field}>
          <option value="excel">Excel</option>
          <option value="csv">CSV</option>
        </select>
      </label>
      <button type="submit" disabled={state === 'busy'} className={btn} style={primary}>{t('event.export.download')}</button>
      {state === 'failed' && <p role="alert" className="basis-full font-semibold" style={{ color: danger.color }}>{t('event.export.failed')}</p>}
    </form>
  );
}

function DeleteEvent({ event, interventions, teams }: TabProps) {
  const { t, languageCode } = useUser();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [exportFirst, setExportFirst] = useState(true);
  const open = interventions.filter((i) => !i.closed_at).length;
  const warning = open > 0 && <p className="px-4 py-3 rounded-lg border font-semibold" style={yellow}>{t('event.delete.openWarning', { count: open })}</p>;

  const remove = async (): Promise<string | null> => {
    if (exportFirst && !await download(event, 'json', 'all')) return t('event.delete.exportFailed');
    // De server controleert de naam ook zelf.
    const res = await trackedFetch(`/api/events/${event.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm_name: event.name }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      return t(data?.error || 'board.failed');
    }
    navigate(`/${languageCode}`);
    return null;
  };

  return (
    <>
      {warning}
      <button type="button" onClick={() => setAsking(true)} className={`${btn} self-start`} style={danger}>{t('event.deleteEvent')}</button>
      {asking && (
        <ConfirmDeleteDialog title={t('event.delete.title')} confirmLabel={t('event.delete.confirm')} requiredText={event.name} onCancel={() => setAsking(false)} onConfirm={remove}>
          <p>{t('event.delete.body', { interventions: interventions.length, teams: teams.length })}</p>
          {warning}
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={exportFirst} onChange={(e) => setExportFirst(e.target.checked)} className="mt-0.5 w-4 h-4" />
            <span>{t('event.delete.exportFirst')}</span>
          </label>
        </ConfirmDeleteDialog>
      )}
    </>
  );
}
