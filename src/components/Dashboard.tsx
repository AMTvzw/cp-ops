import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Megaphone, Plus, Settings } from 'lucide-react';
import { enUS, nl } from 'date-fns/locale';
import { useUser } from '../contexts/UserContext';
import { fetchJsonSafe } from '../utils/http';
import { eventDay, eventPhase, formatEventDates, todayKey } from '../utils/eventDates';
import type { EventPhase } from '../utils/eventDates';
import AccountMenu from './AccountMenu';
import Modal from './Modal';

interface EventCounts {
  interventions: number;
  open: number;
  waiting: number;
  teams: number;
  free_teams: number;
}

interface Event {
  id: number;
  name: string;
  date: string;
  end_date?: string | null;
  location?: string | null;
  /** Niet meegegeven voor viewers. */
  counts?: EventCounts;
}

const REFRESH_MS = 30_000;
const emptyEvent = (date: string) => ({
  name: '', date, end_date: '', location: '', organizer: '', contact_info: '', description: '',
});

const button = 'min-h-11 px-4 rounded-lg font-semibold flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50';
const secondary = `${button} border border-slate-200 bg-white text-slate-900 hover:bg-slate-50`;
const primary = `${button} bg-blue-600 hover:bg-blue-700 text-white`;
const input = 'mt-1 w-full min-h-11 px-3 py-2 rounded-lg border border-slate-200 bg-white font-normal focus:ring-2 focus:ring-blue-500 outline-none';
const panel = 'bg-white border border-slate-200 rounded-xl';

export default function Dashboard() {
  const { hasRole, settings, t, languageCode } = useUser();
  const navigate = useNavigate();
  const isAdmin = hasRole(['ROOT', 'ADMIN']);
  const isViewer = hasRole(['VIEWER']);
  const today = todayKey(settings.timezone || 'Europe/Brussels');
  const locale = languageCode === 'nl' ? nl : enUS;

  const [events, setEvents] = useState<Event[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [newEvent, setNewEvent] = useState<ReturnType<typeof emptyEvent> | null>(null);
  const [announcement, setAnnouncement] = useState<{ message: string; bg_color: string; is_active: boolean } | null>(null);

  const fetchEvents = async () => {
    try {
      const { response, data } = await fetchJsonSafe<Event[]>('/api/events');
      if (!response.ok || !Array.isArray(data)) throw new Error(`HTTP ${response.status}`);
      setEvents(data);
      setLoadFailed(false);
    } catch (err) {
      console.error('Error fetching events:', err);
      setLoadFailed(true);
    }
  };

  useEffect(() => {
    void fetchEvents();
    const interval = window.setInterval(() => {
      if (!document.hidden) void fetchEvents();
    }, REFRESH_MS);
    return () => window.clearInterval(interval);
  }, []);

  /** Geeft de antwoorddata terug, of null na een zichtbare foutmelding. */
  const post = async (url: string, body: unknown, fallback: string): Promise<any | null> => {
    setSaving(true);
    setFormError('');
    try {
      const { response, data } = await fetchJsonSafe<any>(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.ok) return data ?? {};
      setFormError(response.status < 500 && data?.error ? t(data.error) : t(fallback));
    } catch {
      setFormError(t('dashboard.noResponse'));
    } finally {
      setSaving(false);
    }
    return null;
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEvent || saving) return;
    const created = await post('/api/events', { ...newEvent, name: newEvent.name.trim() }, 'dashboard.eventCreateError');
    // Logische volgende stap: ploegen instellen.
    if (created?.id) navigate(`/${languageCode}/event/${created.id}?tab=teams`);
  };

  const openAnnouncement = async () => {
    setFormError('');
    try {
      const { response, data } = await fetchJsonSafe<{ message?: string; bg_color?: string; is_active?: unknown }>('/api/announcements');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setAnnouncement({ message: data?.message || '', bg_color: data?.bg_color || '#ef4444', is_active: !!data?.is_active });
    } catch {
      // Niet openen met een leeg formulier: opslaan zou dan de bestaande melding wissen.
      setLoadFailed(true);
    }
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announcement || saving) return;
    if (await post('/api/announcements', announcement, 'dashboard.announcementError')) setAnnouncement(null);
  };

  const openNewEvent = () => {
    setFormError('');
    setNewEvent(emptyEvent(today));
  };

  const byPhase: Record<EventPhase, Event[]> = { current: [], planned: [], past: [] };
  for (const event of events || []) byPhase[eventPhase(event, today)].push(event);
  byPhase.planned.sort((a, b) => a.date.localeCompare(b.date));

  const eventUrl = (event: Event, live = false) => `/${languageCode}/event/${event.id}${live && !isViewer ? '?tab=live' : ''}`;
  const dates = (event: Event) => formatEventDates(event, locale, t('dashboard.until'));
  const amount = (count: number, key: string) => t(count === 1 ? `${key}.one` : `${key}.many`, { count });

  const stat = (value: number, label: string, highlight = false) => (
    <div className={`rounded-lg px-4 py-3 ${highlight ? 'bg-[#fdf9b8] text-[#14213d]' : 'bg-slate-50 text-slate-900'}`}>
      <div className="text-3xl font-bold leading-tight tabular-nums">{value}</div>
      <div className="text-sm sm:text-[15px] font-medium">{label}</div>
    </div>
  );

  const currentCard = (event: Event) => {
    const day = eventDay(event, today);
    return (
      <section key={event.id} aria-label={event.name} className="bg-white border-2 border-blue-600 rounded-xl p-4 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <div className="font-bold text-emerald-800">
              {day ? t('dashboard.nowDay', day) : t('dashboard.now')}
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 break-words">{event.name}</h2>
            <div className="text-slate-500">{[event.location, dates(event)].filter(Boolean).join(', ')}</div>
          </div>
          <Link to={eventUrl(event, true)} className={`${primary} min-h-13 px-6 text-lg w-full sm:w-auto`}>
            {t(isViewer ? 'dashboard.openEvent' : 'dashboard.openLive')}
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </Link>
        </div>
        {event.counts && (
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {stat(event.counts.open, t('dashboard.stat.open'))}
            {stat(event.counts.waiting, t('dashboard.stat.waiting'), event.counts.waiting > 0)}
            {stat(event.counts.free_teams, t('dashboard.stat.free'))}
          </div>
        )}
      </section>
    );
  };

  const openWarning = (event: Event) => (event.counts?.open || 0) > 0 && (
    <span className="inline-block ml-2 px-2 rounded-md bg-[#fdf9b8] text-[#14213d] text-sm font-semibold whitespace-nowrap">
      {t('dashboard.stillOpen', { count: event.counts!.open })}
    </span>
  );

  const eventList = (title: string, list: Event[]) => {
    if (list.length === 0) return null;
    const withCounts = list.some((event) => event.counts);
    const th = 'px-4 py-3 text-sm font-semibold text-slate-500 border-b border-slate-200';
    const td = 'px-4 py-3.5 align-top border-b border-slate-200 group-last:border-b-0';
    return (
      <section className="flex flex-col gap-2.5">
        <h2 className="text-xl font-bold text-slate-900">{title}</h2>
        <table className={`hidden lg:table w-full table-fixed text-left border-separate border-spacing-0 ${panel}`}>
          <thead>
            <tr>
              <th scope="col" className={`${th} w-[34%]`}>{t('dashboard.col.event')}</th>
              <th scope="col" className={`${th} w-[24%]`}>{t('dashboard.col.date')}</th>
              <th scope="col" className={th}>{t('dashboard.col.location')}</th>
              {withCounts && <th scope="col" className={`${th} text-right w-32`}>{t('dashboard.interventions')}</th>}
              {withCounts && <th scope="col" className={`${th} text-right w-24`}>{t('dashboard.teams')}</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((event) => (
              <tr key={event.id} className="group relative hover:bg-slate-50">
                <th scope="row" className={`${td} font-normal break-words`}>
                  {/* De link bedekt de hele rij, zodat je overal kan klikken. */}
                  <Link to={eventUrl(event)} className="text-[17px] font-bold text-blue-600 underline underline-offset-2 after:absolute after:inset-0">{event.name}</Link>
                  {openWarning(event)}
                </th>
                <td className={td}>{dates(event)}</td>
                <td className={`${td} break-words`}>{event.location || '-'}</td>
                {withCounts && <td className={`${td} text-right font-semibold tabular-nums`}>{event.counts?.interventions ?? '-'}</td>}
                {withCounts && <td className={`${td} text-right font-semibold tabular-nums`}>{event.counts?.teams ?? '-'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <ul className={`lg:hidden ${panel} overflow-hidden`}>
          {list.map((event) => (
            <li key={event.id} className="border-t border-slate-200 first:border-t-0">
              <Link to={eventUrl(event)} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                <span className="flex-1 min-w-0">
                  <span className="block text-[17px] font-bold text-slate-900 break-words">{event.name}{openWarning(event)}</span>
                  <span className="block text-sm text-slate-500">{dates(event)}</span>
                  {event.counts && (
                    <span className="block text-sm text-slate-500">
                      {amount(event.counts.interventions, 'dashboard.count.interventions')}, {amount(event.counts.teams, 'dashboard.count.teams')}
                    </span>
                  )}
                </span>
                <ChevronRight className="w-5 h-5 flex-none text-slate-500" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  const formFooter = (onCancel: () => void, submitLabel: string) => (
    <>
      {formError && <p role="alert" className="text-sm font-medium text-red-700">{formError}</p>}
      <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
        <button type="button" onClick={onCancel} disabled={saving} className={`${secondary} flex-1`}>{t('common.cancel')}</button>
        <button type="submit" disabled={saving} className={`${primary} flex-1`}>{submitLabel}</button>
      </div>
    </>
  );

  const eventField = (
    key: Exclude<keyof ReturnType<typeof emptyEvent>, 'description'>,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> & { 'data-initial-focus'?: boolean } = {},
    className = '',
  ) => (
    <label className={`block font-medium text-slate-700 ${className}`}>
      {label}
      <input
        type="text"
        maxLength={255}
        {...props}
        value={newEvent?.[key] || ''}
        onChange={(e) => setNewEvent((prev) => prev && { ...prev, [key]: e.target.value })}
        className={input}
      />
    </label>
  );

  return (
    <div>
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 md:px-6 py-3 flex flex-wrap items-center gap-2">
          {settings.logo_url && (
            <img src={settings.logo_url} alt="" className="w-11 h-11 object-contain rounded-md" referrerPolicy="no-referrer" />
          )}
          <span className="flex-1 min-w-24 pl-1 text-xl font-bold text-slate-900 break-words">{settings.app_name}</span>
          {isAdmin && (
            <div className="order-last sm:order-none w-full sm:w-auto flex gap-2">
              <button type="button" onClick={() => void openAnnouncement()} className={`${secondary} flex-1`}>
                <Megaphone className="w-4 h-4" aria-hidden="true" /> {t('dashboard.globalAnnouncement')}
              </button>
              <Link to={`/${languageCode}/users`} className={`${secondary} flex-1`}>
                <Settings className="w-4 h-4" aria-hidden="true" /> {t('common.manage')}
              </Link>
            </div>
          )}
          <AccountMenu />
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 md:px-6 py-6 md:py-7 flex flex-col gap-6 md:gap-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold text-slate-900">{t('dashboard.events')}</h1>
          {isAdmin && (
            <button type="button" onClick={openNewEvent} className={`${primary} px-5`}>
              <Plus className="w-4 h-4" aria-hidden="true" /> {t('dashboard.newEventModal')}
            </button>
          )}
        </div>

        {loadFailed && (
          <div role="alert" className="rounded-xl bg-red-800 text-white p-4 flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">{t(events ? 'dashboard.refreshFailed' : 'dashboard.loadFailed')}</span>
            <button type="button" onClick={() => void fetchEvents()} className={`${button} border border-white hover:bg-red-900`}>{t('connection.retry')}</button>
          </div>
        )}

        {!events && !loadFailed && <p role="status" className="text-slate-500">{t('common.loading')}</p>}

        {events && events.length === 0 && (
          <div className={`${panel} p-8 text-center flex flex-col items-center gap-4`}>
            <p className="text-lg font-semibold text-slate-900">{t(isAdmin ? 'dashboard.noEvents' : 'dashboard.noAccessToday')}</p>
            {isAdmin && <button type="button" onClick={openNewEvent} className={primary}>{t('dashboard.createFirstEvent')}</button>}
          </div>
        )}

        {events && events.length > 0 && (
          <>
            {byPhase.current.map(currentCard)}
            {byPhase.current.length === 0 && (
              <section className={`${panel} p-5 sm:p-6`}>
                <h2 className="text-xl font-bold text-slate-900">{t('dashboard.nothingNow')}</h2>
                <p className="text-slate-500 mt-1">{t('dashboard.nothingNowHint')}</p>
              </section>
            )}
            {eventList(t('dashboard.planned'), byPhase.planned)}
            {eventList(t('dashboard.past'), byPhase.past)}
          </>
        )}
      </main>

      {newEvent && (
        <Modal wide title={t('dashboard.newEventModal')} onClose={() => setNewEvent(null)}>
          <form onSubmit={handleCreateEvent} className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {eventField('name', t('dashboard.form.name'), { required: true, 'data-initial-focus': true }, 'sm:col-span-2')}
              {eventField('date', t('dashboard.form.start'), { type: 'date', required: true })}
              {eventField('end_date', t('dashboard.form.end'), { type: 'date', min: newEvent.date })}
              {eventField('location', t('dashboard.form.location'))}
              {eventField('organizer', t('dashboard.form.organizer'))}
              {eventField('contact_info', t('dashboard.form.contact'), {}, 'sm:col-span-2')}
              <label className="block font-medium text-slate-700 sm:col-span-2">
                {t('dashboard.form.description')}
                <textarea
                  value={newEvent.description}
                  onChange={(e) => setNewEvent((prev) => prev && { ...prev, description: e.target.value })}
                  className={`${input} h-24`}
                />
              </label>
            </div>
            {formFooter(() => setNewEvent(null), t('dashboard.form.create'))}
          </form>
        </Modal>
      )}

      {announcement && (
        <Modal title={t('dashboard.globalAnnouncement')} onClose={() => setAnnouncement(null)}>
          <form onSubmit={handleSaveAnnouncement} className="flex flex-col gap-4">
            <label className="block font-medium text-slate-700">
              {t('dashboard.announcement.message')}
              <textarea
                data-initial-focus
                required={announcement.is_active}
                maxLength={2000}
                value={announcement.message}
                onChange={(e) => setAnnouncement((prev) => prev && { ...prev, message: e.target.value })}
                className={`${input} h-28`}
              />
            </label>
            <fieldset>
              <legend className="font-medium text-slate-700 mb-2">{t('dashboard.announcement.color')}</legend>
              <div className="flex flex-wrap gap-2">
                {([['#ef4444', 'red'], ['#f97316', 'orange'], ['#eab308', 'yellow'], ['#3b82f6', 'blue'], ['#1e293b', 'dark']] as const).map(([color, name]) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={t(`dashboard.color.${name}`)}
                    aria-pressed={announcement.bg_color === color}
                    onClick={() => setAnnouncement((prev) => prev && { ...prev, bg_color: color })}
                    className={`w-11 h-11 rounded-full border-4 ${announcement.bg_color === color ? 'border-slate-900' : 'border-white'}`}
                    style={{ backgroundColor: color }}
                  />
                ))}
                <input
                  type="color"
                  aria-label={t('dashboard.color.custom')}
                  value={announcement.bg_color}
                  onChange={(e) => setAnnouncement((prev) => prev && { ...prev, bg_color: e.target.value })}
                  className="w-11 h-11 cursor-pointer"
                />
              </div>
            </fieldset>
            <label className="flex items-center gap-3 min-h-11 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={announcement.is_active}
                onChange={(e) => setAnnouncement((prev) => prev && { ...prev, is_active: e.target.checked })}
                className="w-5 h-5"
              />
              {t('dashboard.announcement.active')}
            </label>
            {formFooter(() => setAnnouncement(null), t('common.save'))}
          </form>
        </Modal>
      )}
    </div>
  );
}
