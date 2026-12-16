import { differenceInCalendarDays, format, isValid, parseISO, subDays } from 'date-fns';
import type { Locale } from 'date-fns';
import { enUS, nl } from 'date-fns/locale';

export type EventPhase = 'current' | 'planned' | 'past';

interface DatedEvent {
  date: string;
  end_date?: string | null;
  counts?: { open: number };
}

export const todayKey = (timeZone: string, now = new Date()) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return format(now, 'yyyy-MM-dd');
  }
};

const startKey = (event: DatedEvent) => String(event.date || '').slice(0, 10);
const endKey = (event: DatedEvent) => String(event.end_date || event.date || '').slice(0, 10);

export const eventPhase = (event: DatedEvent, today: string): EventPhase => {
  if (startKey(event) > today) return 'planned';
  if (endKey(event) >= today) return 'current';
  // Loopt een evenement uit tot na middernacht, dan blijft het bovenaan zolang er iets openstaat.
  const yesterday = format(subDays(parseISO(today), 1), 'yyyy-MM-dd');
  return endKey(event) === yesterday && (event.counts?.open || 0) > 0 ? 'current' : 'past';
};

/** Dag x van y, of null buiten de geplande dagen of bij een evenement van één dag. */
export const eventDay = (event: DatedEvent, today: string) => {
  const total = differenceInCalendarDays(parseISO(endKey(event)), parseISO(startKey(event))) + 1;
  const day = differenceInCalendarDays(parseISO(today), parseISO(startKey(event))) + 1;
  return total > 1 && day >= 1 && day <= total ? { day, total } : null;
};

export const formatEventDates = (event: DatedEvent, locale: Locale, until: string) => {
  const start = parseISO(startKey(event));
  const end = parseISO(endKey(event));
  if (!isValid(start)) return event.date;
  const full = (date: Date) => format(date, 'd MMMM yyyy', { locale });
  if (!isValid(end) || startKey(event) === endKey(event)) return full(start);
  const pattern = start.getFullYear() !== end.getFullYear() ? 'd MMMM yyyy'
    : start.getMonth() !== end.getMonth() ? 'd MMMM' : 'd';
  return `${format(start, pattern, { locale })} ${until} ${full(end)}`;
};

export const dateLocale = (languageCode: string) => (languageCode === 'nl' ? nl : enUS);
