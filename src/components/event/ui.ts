import type React from 'react';

/** Gedeelde stijlen: alles volgt de kleuren uit beheer, ook in de nachtweergave. */
export const field: React.CSSProperties = {
  backgroundColor: 'var(--app-surface)', borderColor: 'var(--app-muted)', color: 'var(--app-text)',
};
export const card: React.CSSProperties = { backgroundColor: 'var(--app-surface)', borderColor: 'var(--app-border)' };
export const line: React.CSSProperties = { borderColor: 'var(--app-border)' };
export const muted: React.CSSProperties = { color: 'var(--app-muted)' };
export const primary: React.CSSProperties = { backgroundColor: 'var(--app-primary)', borderColor: 'var(--app-primary)', color: 'var(--app-on-primary, #ffffff)' };
export const secondary: React.CSSProperties = { ...card, color: 'var(--app-text)' };
export const danger: React.CSSProperties = { ...card, borderColor: 'var(--app-danger)', color: 'var(--app-danger-text)' };
export const waiting: React.CSSProperties = { backgroundColor: 'var(--board-waiting)' };
export const selected: React.CSSProperties = { backgroundColor: 'var(--app-selected)' };

export const btn = 'min-h-11 px-4 rounded-lg border font-semibold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed';
export const input = 'min-h-11 w-full min-w-0 px-3 border rounded-lg font-normal';
export const label = 'flex flex-col gap-1.5 font-semibold min-w-0';
export const panel = 'border rounded-xl';

export const toggle = (active: boolean) => (active ? primary : secondary);

export const URGENCY_STYLE: Record<string, React.CSSProperties> = {
  T1: { backgroundColor: '#b3261e', borderColor: '#b3261e', color: '#ffffff' },
  T2: { backgroundColor: '#f3ec19', borderColor: '#a89f00', color: '#14213d' },
  T3: { backgroundColor: '#1d6b45', borderColor: '#1d6b45', color: '#ffffff' },
  none: { backgroundColor: 'var(--app-surface)', borderColor: 'var(--app-muted)', color: 'var(--app-text)' },
};
