import React, { useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { useUser } from '../../contexts/UserContext';
import type { Intervention } from '../../types';
import { numberOf } from '../../utils/interventions';
import { toMs } from '../../utils/time';
import { btn, field, muted, primary, secondary } from './ui';
import type { Notes, OutboxNote } from './useNotes';

const SHOWN = 2;
const NEW_MS = 60_000;

/** Terug bij een half getypte opmerking typ je achteraan verder. */
const cursorAtEnd = (el: HTMLTextAreaElement | null) => el?.setSelectionRange(el.value.length, el.value.length);

/** Typen en Enter, meer niet. Bewaren gebeurt op de achtergrond. Geef `key={i.id}` mee. */
export function NoteInput({ intervention: i, notes, className = '' }: { key?: React.Key; intervention: Intervention; notes: Notes; className?: string }) {
  const { t } = useUser();
  const text = useSyncExternalStore(notes.subscribe, () => notes.draft(i.id));
  const change = (value: string) => notes.setDraft(i.id, value);
  const submit = () => {
    const value = text.trim();
    change('');
    if (value) notes.add(i.id, value);
  };
  return (
    <form
      className={`flex items-start gap-2 min-w-0 ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <textarea
        rows={1}
        ref={cursorAtEnd}
        value={text}
        maxLength={2000}
        enterKeyHint="send"
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          submit();
        }}
        aria-label={t('note.of', { number: numberOf(i) })}
        placeholder={t('note.placeholder')}
        className="flex-1 min-w-0 min-h-11 max-h-40 px-3 py-2 border rounded-lg resize-none field-sizing-content placeholder:text-(--app-muted)"
        style={field}
      />
      {text.trim() && (
        // Het veld houdt de focus, zodat je na een klik gewoon verder typt.
        <button type="submit" onMouseDown={(e) => e.preventDefault()} className={btn} style={primary}>{t('timeline.add')}</button>
      )}
    </form>
  );
}

/** Bewaren bezig of mislukt, met wat je dan kan doen. */
export function NoteState({ note, notes }: { note: OutboxNote; notes: Notes }) {
  const { t } = useUser();
  if (note.state !== 'failed') return <span className="text-sm" style={muted}> {note.state === 'saving' && t('note.saving')}</span>;
  return (
    <span className="flex flex-wrap items-center gap-2 mt-1">
      <strong role="alert" title={note.error ? t(note.error) : undefined} style={{ color: 'var(--app-danger-text)' }}>{t('note.failed')}</strong>
      <button type="button" onClick={() => notes.retry(note)} className={btn} style={primary}>{t('note.retry')}</button>
      <button type="button" onClick={() => notes.discard(note)} className={btn} style={secondary}>{t('note.discard')}</button>
    </span>
  );
}

/** De laatste opmerkingen; de rest staat in het dossier. */
export function LatestNotes({ intervention: i, notes, now, formatTime }: {
  intervention: Intervention; notes: Notes; now: number; formatTime: (value: string | number) => string;
}) {
  const { t } = useUser();
  const pending = notes.pending(i.id);
  const saved = (i.notes || []).slice(0, Math.max(0, SHOWN - pending.length));
  const count = (i.note_count || 0) + pending.filter((note) => note.state === 'saved').length;
  if (pending.length + saved.length === 0) return null;
  const text = 'flex-1 min-w-0 break-words whitespace-pre-wrap';
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <ul className="flex flex-col gap-1">
        {pending.map((note) => (
          <li key={`pending-${note.key}`} className="flex items-baseline gap-2">
            <time className="flex-none font-bold tabular-nums">{formatTime(note.at)}</time>
            <div className={text}><span className="font-semibold">{note.text}</span><NoteState note={note} notes={notes} /></div>
          </li>
        ))}
        {saved.map((note) => (
          <li key={note.id} className="flex items-baseline gap-2">
            <time className="flex-none font-bold tabular-nums">{formatTime(note.created_at)}</time>
            <div className={`${text} line-clamp-3`} title={note.message}>
              <span className={now - toMs(note.created_at) < NEW_MS ? 'font-semibold' : ''}>{note.message}</span>
              {note.actor_username && <span className="text-sm" style={muted}> {note.actor_username}</span>}
            </div>
          </li>
        ))}
      </ul>
      {count > SHOWN && (
        <Link to={`?tab=interventions&i=${i.id}`} className="self-start text-sm font-semibold underline underline-offset-2">{t('note.all', { count })}</Link>
      )}
    </div>
  );
}
