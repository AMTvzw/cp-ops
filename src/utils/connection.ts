import { useSyncExternalStore } from 'react';
import { readJsonSafe } from './http';

/**
 * Houdt bij of de gegevens op het scherm nog actueel zijn.
 * Een probleem verdwijnt pas wanneer er opnieuw verse gegevens binnen zijn (markDataFresh),
 * niet zodra er toevallig één request lukt.
 */
export type ConnectionProblem = 'offline' | 'server';

export interface ConnectionState {
  problem: ConnectionProblem | null;
  lastUpdateAt: number | null;
}

const READ_TIMEOUT_MS = 10_000;
const WRITE_TIMEOUT_MS = 15_000;
const GATEWAY_ERRORS = new Set([502, 503, 504]);

export const UNCONFIRMED_WRITE_MESSAGE =
  'Geen antwoord van de server. Controleer of je wijziging bewaard is zodra de verbinding terug is.';

let state: ConnectionState = { problem: null, lastUpdateAt: null };
const listeners = new Set<() => void>();

const setState = (next: ConnectionState) => {
  if (next.problem === state.problem && next.lastUpdateAt === state.lastUpdateAt) return;
  state = next;
  listeners.forEach((listener) => listener());
};

export const reportConnectionProblem = (problem: ConnectionProblem) => setState({ ...state, problem });
export const markDataFresh = () => setState({ problem: null, lastUpdateAt: Date.now() });
export const resetConnectionState = () => setState({ problem: null, lastUpdateAt: null });
export const getConnectionState = () => state;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useConnectionState = () => useSyncExternalStore(subscribe, getConnectionState);

/**
 * fetch met tijdslimiet die verbindingsproblemen meldt.
 * - Lezen: gooit de fout door, zodat bestaande gegevens op het scherm blijven staan.
 * - Schrijven: geeft een 503 met foutmelding terug, zodat de gewone `!res.ok`-afhandeling werkt
 *   en een wijziging nooit stil verdwijnt. Er wordt bewust niet automatisch opnieuw verstuurd:
 *   de server kan de wijziging al verwerkt hebben.
 */
export const trackedFetch = async (
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs?: number,
): Promise<Response> => {
  const isRead = ['GET', 'HEAD'].includes((init.method || 'GET').toUpperCase());
  try {
    const response = await fetch(input, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(timeoutMs ?? (isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS)),
    });
    if (GATEWAY_ERRORS.has(response.status)) reportConnectionProblem('offline');
    return response;
  } catch (error) {
    reportConnectionProblem('offline');
    if (isRead) throw error;
    return new Response(JSON.stringify({ error: UNCONFIRMED_WRITE_MESSAGE }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const trackedFetchJson = async <T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<{ response: Response; data: T | null }> => {
  const response = await trackedFetch(input, init);
  return { response, data: await readJsonSafe<T>(response) };
};
