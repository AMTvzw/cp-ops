/** Databasetijden zonder tijdzone zijn UTC. */
export const toMs = (value: string | number | Date | null | undefined): number => {
  if (value == null) return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  const text = value.trim();
  return Date.parse(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text) ? `${text.replace(' ', 'T')}Z` : text);
};

/** 3:07 of 1:03:07, voor een teller die meeloopt. */
export const formatElapsed = (fromMs: number, toMsValue: number) => {
  const total = Math.max(0, Math.floor((toMsValue - fromMs) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
};

export const stepStart = (step: { started_at: string; started_at_ms?: number | null }) => Number(step.started_at_ms) || toMs(step.started_at);
export const stepEnd = (step: { ended_at?: string | null; ended_at_ms?: number | null }) =>
  step.ended_at ? Number(step.ended_at_ms) || toMs(step.ended_at) : null;
