import { useEffect, useRef, useState } from 'react';
import type { Intervention } from '../../types';
import { trackedFetch, useConnectionState } from '../../utils/connection';

export interface OutboxNote {
  key: number;
  interventionId: number;
  text: string;
  at: number;
  state: 'saving' | 'saved' | 'failed';
  /** Nummer op de server, zodra ze bewaard is. */
  id?: number;
  error?: string;
  /** Geen antwoord gekregen: vertrekt vanzelf opnieuw als de verbinding terug is. */
  unreachable?: boolean;
}

let lastKey = 0;

/**
 * Opmerkingen staan meteen op het scherm en worden op de achtergrond bewaard, zodat de dispatcher kan
 * doortypen. Kladtekst en wat nog niet bewaard is, blijven bestaan bij het wisselen van tabblad.
 */
export const useNotes = (interventions: Intervention[], onRefresh: () => Promise<void>) => {
  const { problem } = useConnectionState();
  const [outbox, setOutbox] = useState<OutboxNote[]>([]);
  const drafts = useRef(new Map<number, string>());
  const listeners = useRef(new Set<() => void>());
  const queues = useRef(new Map<number, Promise<void>>());

  const update = (key: number, change: Partial<OutboxNote>) =>
    setOutbox((all) => all.map((note) => (note.key === key ? { ...note, ...change } : note)));

  const deliver = (note: OutboxNote, retry: boolean) => {
    // Per interventie één voor één, zodat de volgorde klopt.
    const previous = queues.current.get(note.interventionId) ?? Promise.resolve();
    queues.current.set(note.interventionId, previous.then(async () => {
      const response = await trackedFetch(`/api/interventions/${note.interventionId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: note.text, ...(retry ? { retry_since_ms: Math.max(0, Date.now() - note.at) } : {}) }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.id) {
        update(note.key, { state: 'saved', id: Number(data.id) });
        void onRefresh();
      } else {
        update(note.key, { state: 'failed', error: data?.error, unreachable: [502, 503, 504].includes(response.status) });
      }
    }));
  };

  const add = (interventionId: number, text: string) => {
    lastKey += 1;
    const note: OutboxNote = { key: lastKey, interventionId, text, at: Date.now(), state: 'saving' };
    setOutbox((all) => [...all, note]);
    deliver(note, false);
  };
  const retry = (note: OutboxNote) => {
    update(note.key, { state: 'saving', error: undefined, unreachable: false });
    deliver(note, true);
  };
  const discard = (note: OutboxNote) => setOutbox((all) => all.filter((x) => x.key !== note.key));

  const hadProblem = useRef(false);
  useEffect(() => {
    if (hadProblem.current && !problem) outbox.filter((note) => note.state === 'failed' && note.unreachable).forEach(retry);
    hadProblem.current = Boolean(problem);
  }, [problem]);

  /** Staat ze al in de gegevens van de server? Nummers lopen op, dus een nieuwere volstaat. */
  const arrived = (note: OutboxNote) => {
    if (note.state !== 'saved') return false;
    const intervention = interventions.find((i) => i.id === note.interventionId);
    return !intervention || Boolean(intervention.notes?.some((x) => x.id >= note.id!));
  };
  useEffect(() => {
    if (outbox.some(arrived)) setOutbox((all) => all.filter((note) => !arrived(note)));
  }, [interventions, outbox]);

  const unsaved = outbox.some((note) => note.state !== 'saved');
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  return {
    add, retry, discard,
    draft: (interventionId: number) => drafts.current.get(interventionId) || '',
    setDraft: (interventionId: number, text: string) => {
      if (text) drafts.current.set(interventionId, text);
      else drafts.current.delete(interventionId);
      listeners.current.forEach((listener) => listener());
    },
    /** Enkel de invoervelden volgen elke toetsaanslag, niet het hele bord. */
    subscribe: (listener: () => void) => {
      listeners.current.add(listener);
      return () => { listeners.current.delete(listener); };
    },
    /** Nieuwste eerst, zonder wat al van de server kwam. */
    pending: (interventionId: number) => outbox.filter((note) => note.interventionId === interventionId && !arrived(note)).reverse(),
    /** Er staat hier nog iets wat niemand mag kwijtraken. */
    hasUnsaved: (interventionId: number) => Boolean(drafts.current.get(interventionId)?.trim())
      || outbox.some((note) => note.interventionId === interventionId && note.state !== 'saved'),
  };
};

export type Notes = ReturnType<typeof useNotes>;
