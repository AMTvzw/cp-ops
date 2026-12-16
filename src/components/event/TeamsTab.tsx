import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { useUser } from '../../contexts/UserContext';
import type { AidPost, Team } from '../../types';
import { numberOf } from '../../utils/interventions';
import { teamRows } from '../../utils/teamRows';
import type { TeamRow, TeamState } from '../../utils/teamRows';
import { formatElapsed } from '../../utils/time';
import ConfirmDeleteDialog from '../ConfirmDeleteDialog';
import Modal from '../Modal';
import { TeamStatusSelect, useInterventionActions } from './interventionParts';
import type { TabProps } from './types';
import { btn, card, danger, field, input, label, line, muted, panel, primary, secondary, selected, toggle } from './ui';
import { useActions } from './useActions';

type Filter = 'deployed' | TeamState;
interface TeamDraft { name: string; type: string; aid_post_id: string; is_deployed: boolean }

const draftOf = (team: Team): TeamDraft => ({
  name: team.name, type: team.type, aid_post_id: team.aid_post_id ? String(team.aid_post_id) : '', is_deployed: Number(team.is_deployed) === 1,
});

/** Status en samenstelling van elke ploeg op één plek, per hulppost. */
export default function TeamsTab({ event, interventions, teams, statuses, teamTypes, aidPosts, now, onRefresh }: TabProps) {
  const { t, hasRole } = useUser();
  const requests = useActions(onRefresh);
  const { busyKey, run, send, notify, noticeBar } = requests;
  const actions = useInterventionActions(requests, statuses);
  const [filter, setFilter] = useState<Filter>('deployed');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<TeamDraft | null>(null);
  const [member, setMember] = useState({ name: '', role: '' });
  const [deleting, setDeleting] = useState<Team | null>(null);
  const [newTeam, setNewTeam] = useState<TeamDraft | null>(null);
  const [post, setPost] = useState<{ id: number | null; name: string; location: string; description: string } | null>(null);
  const panelRef = useRef<HTMLElement>(null);

  const rows = teamRows(teams, interventions);
  const lists: Record<Filter, TeamRow[]> = {
    deployed: rows.filter((row) => row.state !== 'off'),
    free: rows.filter((row) => row.state === 'free'),
    busy: rows.filter((row) => row.state === 'busy'),
    off: rows.filter((row) => row.state === 'off'),
  };
  const groups = [...aidPosts, null]
    .map((aidPost) => ({ aidPost, rows: lists[filter].filter(({ team }) => (team.aid_post_id ?? null) === (aidPost?.id ?? null)) }))
    .filter((group) => group.rows.length > 0 || (group.aidPost && filter === 'deployed'));
  const editing = teams.find((team) => team.id === editingId);

  const edit = (team: Team | null) => {
    setEditingId(team?.id ?? null);
    setDraft(team && draftOf(team));
    setMember({ name: '', role: '' });
    if (team && !window.matchMedia('(min-width: 1280px)').matches) {
      window.requestAnimationFrame(() => panelRef.current?.scrollIntoView({ block: 'start' }));
    }
  };
  const bodyOf = (value: TeamDraft) => ({ ...value, name: value.name.trim(), aid_post_id: value.aid_post_id ? Number(value.aid_post_id) : null });

  const setFreeStatus = (row: TeamRow, statusId: number) => run(`status-${row.team.id}`, async () => {
    const url = `/api/teams/${row.team.id}/status`;
    const previous = row.statusId;
    const status = statuses.find((s) => Number(s.id) === statusId);
    if (!status || statusId === Number(previous)) return;
    if (await send('PATCH', url, { status_id: statusId })) {
      notify({
        text: `${row.team.name}: ${status.name}`,
        undo: previous ? async () => Boolean(await send('PATCH', url, { status_id: Number(previous) })) : undefined,
      });
    }
  });

  const statusCell = (row: TeamRow) => row.task && row.link ? (
    <TeamStatusSelect intervention={row.task} team={row.link} statuses={statuses} actions={actions} busyKey={busyKey} />
  ) : (
    <select
      value={String(row.statusId ?? '')}
      disabled={row.state === 'off' || busyKey === `status-${row.team.id}`}
      onChange={(e) => void setFreeStatus(row, Number(e.target.value))}
      aria-label={t('board.statusOf', { team: row.team.name })}
      className="w-full min-w-0 min-h-11 px-2 border rounded-lg font-semibold text-[15px] disabled:opacity-60"
      style={field}
    >
      {!row.statusId && <option value="">-</option>}
      {statuses.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
    </select>
  );
  const taskCell = (row: TeamRow) => row.task
    ? <Link to={`?tab=interventions&i=${row.task.id}`} className="font-semibold underline underline-offset-2">{numberOf(row.task)} {row.task.title}</Link>
    : row.state === 'free' ? <span className="font-bold" style={{ color: 'var(--board-free)' }}>{t('board.free')}</span>
      : <span style={muted}>{t('teams.off')}</span>;
  const elapsed = (row: TeamRow) => (row.since && row.state !== 'off' ? formatElapsed(row.since, now) : '');
  const members = (team: Team) => team.members.map((m) => (m.role ? `${m.name} (${m.role})` : m.name)).join(', ') || t('teams.noMembers');
  const editButton = (team: Team, full = false) => (
    <button type="button" onClick={() => edit(team)} aria-label={t('teams.editOf', { team: team.name })} className={`${btn} ${full ? 'w-full' : ''}`} style={secondary}>
      {t('common.edit')}
    </button>
  );

  const filterButton = (id: Filter, text: string) => (
    <button type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={btn} style={toggle(filter === id)}>
      {text} ({lists[id].length})
    </button>
  );

  const teamFields = (value: TeamDraft, change: (next: TeamDraft) => void, autoFocus = false) => (
    <>
      <label className={label}>{t('common.name')}
        <input required maxLength={255} data-initial-focus={autoFocus || undefined} value={value.name} onChange={(e) => change({ ...value, name: e.target.value })} className={input} style={field} />
      </label>
      <label className={label}>{t('teams.type')}
        <select required value={value.type} onChange={(e) => change({ ...value, type: e.target.value })} className={input} style={field}>
          {teamTypes.map((type) => <option key={type.id} value={type.name}>{type.name}</option>)}
        </select>
      </label>
      <label className={label}>{t('teams.post')}
        <select value={value.aid_post_id} onChange={(e) => change({ ...value, aid_post_id: e.target.value })} className={input} style={field}>
          <option value="">{t('teams.noPost')}</option>
          {aidPosts.map((aidPost) => <option key={aidPost.id} value={String(aidPost.id)}>{aidPost.name}</option>)}
        </select>
      </label>
    </>
  );

  const openPost = (aidPost: AidPost | null) => setPost({
    id: aidPost?.id ?? null, name: aidPost?.name || '', location: aidPost?.location || '', description: aidPost?.description || '',
  });

  const th = 'px-3 py-2.5 text-left text-sm font-semibold border-b';
  const td = 'px-3 py-2 align-middle border-b group-last:border-b-0';
  const dirty = editing && draft && JSON.stringify(draft) !== JSON.stringify(draftOf(editing));

  return (
    <div className="flex flex-col xl:flex-row xl:items-start gap-6">
      <div className="flex-1 min-w-0 flex flex-col gap-5 order-2 xl:order-1">
        <div className="flex flex-wrap gap-2">
          <div className="grid grid-cols-2 sm:flex flex-wrap gap-2 w-full sm:w-auto">
            {filterButton('deployed', t('teams.deployed'))}
            {filterButton('free', t('board.free'))}
            {filterButton('busy', t('board.busy'))}
            {filterButton('off', t('teams.off'))}
          </div>
          <div className="flex flex-wrap gap-2 sm:ml-auto w-full sm:w-auto">
            <button type="button" onClick={() => openPost(null)} className={`${btn} flex-1`} style={secondary}>{t('teams.newPost')}</button>
            <button
              type="button"
              disabled={teamTypes.length === 0}
              onClick={() => setNewTeam({ name: '', type: teamTypes[0]?.name || '', aid_post_id: aidPosts.length === 1 ? String(aidPosts[0].id) : '', is_deployed: true })}
              className={`${btn} flex-1`}
              style={primary}
            >
              {t('teams.new')}
            </button>
          </div>
        </div>

        {groups.length === 0 && <p className={`${panel} p-8 text-center`} style={{ ...card, ...muted }}>{t('teams.empty')}</p>}

        {groups.map(({ aidPost, rows: groupRows }) => (
          <section key={aidPost?.id ?? 'none'} aria-label={aidPost?.name || t('teams.noPost')} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold break-words">{aidPost?.name || t('teams.noPost')}</h2>
                {aidPost && <div className="text-sm break-words" style={muted}>{[aidPost.location, aidPost.description].filter(Boolean).join(', ')}</div>}
              </div>
              {aidPost && (
                <button type="button" onClick={() => openPost(aidPost)} aria-label={t('teams.editOf', { team: aidPost.name })} className={btn} style={secondary}>{t('teams.editPost')}</button>
              )}
            </div>
            {groupRows.length === 0 && <p className={`${panel} px-4 py-3`} style={{ ...card, ...muted }}>{t('teams.noneAtPost')}</p>}
            {groupRows.length > 0 && (
              <>
                <table className={`hidden lg:table w-full table-fixed border-separate border-spacing-0 ${panel}`} style={card}>
                  <thead>
                    <tr>
                      {([['team', 'w-[14%]'], ['status', 'w-[34%]'], ['task', 'w-[20%]'], ['members', ''], ['edit', 'w-32']] as const).map(([key, width]) => (
                        <th key={key} scope="col" className={`${th} ${width}`} style={{ ...line, ...muted }}>{t(`teams.col.${key}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {groupRows.map((row) => {
                      const cell = { ...line, ...(row.team.id === editingId ? selected : {}) };
                      return (
                        <tr key={row.team.id} className="group">
                          <th scope="row" className={`${td} text-left font-normal break-words`} style={cell}>
                            <div className="font-bold">{row.team.name}</div>
                            <div className="text-sm" style={muted}>{row.team.type}</div>
                          </th>
                          <td className={td} style={cell}>
                            <div className="flex items-center gap-3">
                              <div className="flex-1 min-w-0">{statusCell(row)}</div>
                              <span className="w-16 flex-none text-right text-sm tabular-nums" style={muted}>{elapsed(row)}</span>
                            </div>
                          </td>
                          <td className={`${td} break-words`} style={cell}>{taskCell(row)}</td>
                          <td className={`${td} break-words text-[15px]`} style={cell}>{members(row.team)}</td>
                          <td className={td} style={cell}>{editButton(row.team)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="lg:hidden flex flex-col gap-3">
                  {groupRows.map((row) => (
                    <article key={row.team.id} aria-label={row.team.name} className={`${panel} px-4 py-3 flex flex-col gap-2.5`} style={card}>
                      <div className="flex justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-lg font-bold break-words">{row.team.name}</h3>
                          <div className="text-sm break-words" style={muted}>{row.team.type}, {members(row.team)}</div>
                        </div>
                        <div className="text-right">
                          {taskCell(row)}
                          <div className="text-sm tabular-nums" style={muted}>{elapsed(row)}</div>
                        </div>
                      </div>
                      {statusCell(row)}
                      {editButton(row.team, true)}
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>
        ))}
      </div>

      {editing && draft && (
        <aside ref={panelRef} aria-label={t('teams.editOf', { team: editing.name })} className={`${panel} order-1 xl:order-2 w-full xl:w-84 flex-none p-5 flex flex-col gap-4`} style={card}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold break-words min-w-0">{editing.name}</h2>
            <button type="button" onClick={() => edit(null)} aria-label={t('teams.closePanel')} className="w-11 h-11 flex-none flex items-center justify-center">
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run('team', async () => {
                if (await send('PATCH', `/api/teams/${editing.id}`, bodyOf(draft))) {
                  setDraft({ ...draft, name: draft.name.trim() });
                  notify({ text: t('teams.saved', { team: draft.name.trim() }) });
                }
              });
            }}
          >
            <label className="flex items-center gap-3 min-h-11 font-semibold">
              <input type="checkbox" checked={draft.is_deployed} onChange={(e) => setDraft({ ...draft, is_deployed: e.target.checked })} className="w-5 h-5" />
              {t('teams.isDeployed')}
            </label>
            {teamFields(draft, setDraft)}
            {dirty && <button type="submit" disabled={busyKey === 'team'} className={btn} style={primary}>{t('common.save')}</button>}
          </form>

          <section className="flex flex-col gap-2">
            <h3 className="font-bold">{t('teams.col.members')}</h3>
            <ul>
              {editing.members.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 border-b" style={line}>
                  <span className="min-w-0 break-words">{m.role ? `${m.name} (${m.role})` : m.name}</span>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void run(`member-${m.id}`, async () => {
                      if (await send('DELETE', `/api/members/${m.id}`)) {
                        notify({
                          text: t('teams.memberRemoved', { name: m.name }),
                          undo: async () => Boolean(await send('POST', `/api/teams/${editing.id}/members`, { name: m.name, role: m.role || '' })),
                        });
                      }
                    })}
                    aria-label={t('teams.removeMember', { name: m.name })}
                    className="w-11 h-11 flex-none flex items-center justify-center"
                    style={muted}
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <form
              className="grid grid-cols-2 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!member.name.trim()) return;
                void run('member', async () => {
                  if (await send('POST', `/api/teams/${editing.id}/members`, member)) setMember({ name: '', role: '' });
                });
              }}
            >
              <input value={member.name} maxLength={255} onChange={(e) => setMember({ ...member, name: e.target.value })} aria-label={t('teams.memberName')} placeholder={t('common.name')} className={input} style={field} />
              <input value={member.role} maxLength={255} onChange={(e) => setMember({ ...member, role: e.target.value })} aria-label={t('teams.memberRole')} placeholder={t('common.role')} className={input} style={field} />
              <button type="submit" disabled={busyKey === 'member'} className={`${btn} col-span-2`} style={secondary}>{t('teams.addMember')}</button>
            </form>
          </section>
          {hasRole(['ROOT', 'ADMIN']) && (
            <button type="button" onClick={() => setDeleting(editing)} className={`${btn} self-start`} style={danger}>{t('teams.delete')}</button>
          )}
        </aside>
      )}

      {newTeam && (
        <Modal title={t('teams.new')} onClose={() => setNewTeam(null)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run('new-team', async () => {
                const created = await send('POST', `/api/events/${event.id}/teams`, bodyOf(newTeam));
                if (created) setNewTeam(null);
              });
            }}
          >
            {teamFields(newTeam, setNewTeam, true)}
            <div className="flex gap-3 pt-2">
              <button type="button" onClick={() => setNewTeam(null)} className={`${btn} flex-1`} style={secondary}>{t('common.cancel')}</button>
              <button type="submit" disabled={busyKey !== null} className={`${btn} flex-1`} style={primary}>{t('common.create')}</button>
            </div>
          </form>
        </Modal>
      )}

      {post && (
        <Modal title={post.id ? t('teams.editPost') : t('teams.newPost')} onClose={() => setPost(null)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run('post', async () => {
                const { id, ...body } = post;
                const done = id ? await send('PATCH', `/api/aid-posts/${id}`, body) : await send('POST', `/api/events/${event.id}/aid-posts`, body);
                if (done) setPost(null);
              });
            }}
          >
            {([['name', 'common.name'], ['location', 'dashboard.form.location'], ['description', 'board.form.description']] as const).map(([key, text]) => (
              <label key={key} className={label}>{t(text)}
                <input required={key === 'name'} maxLength={255} data-initial-focus={key === 'name' || undefined} value={post[key]} onChange={(e) => setPost({ ...post, [key]: e.target.value })} className={input} style={field} />
              </label>
            ))}
            <div className="flex gap-3 pt-2">
              <button type="button" onClick={() => setPost(null)} className={`${btn} flex-1`} style={secondary}>{t('common.cancel')}</button>
              <button type="submit" disabled={busyKey !== null} className={`${btn} flex-1`} style={primary}>{t('common.save')}</button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDeleteDialog
          title={t('teams.deleteTitle', { team: deleting.name })}
          confirmLabel={t('common.delete')}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            let error: string | null = null;
            const done = await send('DELETE', `/api/teams/${deleting.id}`, {}, (data) => {
              error = t(data?.error || 'board.failed');
              return true;
            });
            if (!done) return error;
            setDeleting(null);
            edit(null);
            return null;
          }}
        >
          <p>{t('teams.deleteBody')}</p>
        </ConfirmDeleteDialog>
      )}
      {noticeBar}
    </div>
  );
}
