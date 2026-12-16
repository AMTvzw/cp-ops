import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useUser } from '../contexts/UserContext';
import type { AidPost, EventInfo, Intervention, Status, Team, TeamType } from '../types';
import { markDataFresh, reportConnectionProblem, resetConnectionState, trackedFetchJson, useConnectionState } from '../utils/connection';
import { openInterventions } from '../utils/interventions';
import { toMs } from '../utils/time';
import AnnouncementModal, { toAnnouncement } from './AnnouncementModal';
import type { Announcement } from './AnnouncementModal';
import ConnectionBanner from './ConnectionBanner';
import LiveBoard from './LiveBoard';
import EventHeader from './event/EventHeader';
import EventTab from './event/EventTab';
import InterventionsTab from './event/InterventionsTab';
import LogbookTab from './event/LogbookTab';
import StatisticsTab from './event/StatisticsTab';
import TeamsTab from './event/TeamsTab';
import ViewerBoard from './event/ViewerBoard';
import type { TabProps } from './event/types';
import { useNotes } from './event/useNotes';

const TABS = ['live', 'interventions', 'teams', 'logs', 'statistics', 'event'] as const;
type Tab = typeof TABS[number];
/** Adressen van vóór de samenvoeging blijven werken, bijvoorbeeld uit een bladwijzer. */
const OLD_TABS: Record<string, Tab> = { info: 'event', settings: 'event', team_status: 'teams' };

const NO_INTERVENTIONS: Intervention[] = [];
const REFRESH_MS = 15_000;
const RETRY_MS = 5_000;

const NIGHT_KEY = 'cp-ops-night';
const NIGHT_VARS = {
  '--app-primary': '#8fb0ff',
  '--app-primary-hover': '#a9c2ff',
  '--app-on-primary': '#0d1526',
  '--app-bg': '#0d1526',
  '--app-surface': '#17223a',
  '--app-surface-alt': '#0d1526',
  '--app-text': '#eef2fa',
  '--app-muted': '#b3bfd6',
  '--app-border': '#33425f',
  '--app-danger': '#ff9d94',
  '--app-danger-text': '#ff9d94',
  '--app-selected': '#22335a',
  '--board-waiting': '#3d3a12',
  '--board-free': '#7fdcae',
};
const DAY_VARS = { '--app-danger-text': '#9c1f18', '--app-selected': '#e3eafa', '--board-waiting': '#fdf9b8', '--board-free': '#1d6b45' };

const readNight = () => {
  try {
    return window.localStorage.getItem(NIGHT_KEY) === '1';
  } catch {
    return false;
  }
};

interface EventData {
  event: EventInfo;
  interventions: Intervention[];
  teams: Team[];
  statuses: Status[];
  teamTypes: TeamType[];
  aidPosts: AidPost[];
}

/** Haalt de gegevens op, toont de kop en geeft alles door aan het gekozen tabblad. */
export default function EventDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { hasRole, settings, languageCode, t } = useUser();
  const isViewer = hasRole(['VIEWER']);
  const { problem } = useConnectionState();
  const [data, setData] = useState<EventData | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [night, setNight] = useState(readNight);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const refreshing = useRef(false);
  const lastRequest = useRef(0);

  const requested = params.get('tab') || '';
  const tab: Tab = OLD_TABS[requested] || (TABS.includes(requested as Tab) ? requested as Tab : 'live');

  const refresh = async () => {
    const request = ++lastRequest.current;
    const get = <T,>(path: string) => trackedFetchJson<T>(`/api/events/${id}${path}`);
    try {
      const results = await Promise.all([
        get<EventInfo>(''), get<Intervention[]>('/interventions'), get<Team[]>('/teams'),
        get<Status[]>('/statuses'), get<TeamType[]>('/team-types'), get<AidPost[]>('/aid-posts'),
      ]);
      // Intussen is er een nieuwere vraag vertrokken: dit antwoord kan verouderd zijn.
      if (request !== lastRequest.current) return;
      const codes = results.map(({ response }) => response.status);
      if (codes.includes(401)) {
        navigate(`/${languageCode}`);
        return;
      }
      // Serverfout: laat de laatst bekende gegevens staan in plaats van lijsten leeg te maken.
      if (codes.some((code) => code >= 500)) {
        reportConnectionProblem(codes.some((code) => [502, 503, 504].includes(code)) ? 'offline' : 'server');
        return;
      }
      const [event, interventions, teams, statuses, teamTypes, aidPosts] = results.map((result) => result.data) as
        [EventInfo, Intervention[], Team[], Status[], TeamType[], AidPost[]];
      // Geen toegang (meer) tot dit evenement, of het bestaat niet.
      if (codes.some((code) => code !== 200) || !event) {
        setData(null);
        return;
      }
      setData({ event, interventions, teams, statuses, teamTypes, aidPosts });
      markDataFresh();
    } catch (error) {
      console.error(error);
    }
  };

  // De automatische verversing slaat een beurt over als de vorige nog loopt.
  const poll = async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      await refresh();
    } finally {
      refreshing.current = false;
    }
  };

  useEffect(() => {
    resetConnectionState();
    setData(null);
    setLoading(true);
    void refresh().finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    const interval = window.setInterval(() => void poll(), problem ? RETRY_MS : REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [id, problem]);

  useEffect(() => {
    const offline = () => reportConnectionProblem('offline');
    const online = () => void poll();
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, [id]);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const formatter = (options: Intl.DateTimeFormatOptions) => (value: string | number | Date) =>
    new Intl.DateTimeFormat(languageCode === 'nl' ? 'nl-BE' : 'en-GB', {
      hour: '2-digit', minute: '2-digit', timeZone: settings.timezone || 'Europe/Brussels', ...options,
    }).format(new Date(toMs(value)));
  const formatTime = formatter({});
  const formatClock = formatter({ second: '2-digit' });

  const toggleNight = () => {
    setNight(!night);
    try {
      window.localStorage.setItem(NIGHT_KEY, night ? '0' : '1');
    } catch {
      // Geen opslag beschikbaar: de keuze geldt dan enkel voor dit bezoek.
    }
  };

  const openAnnouncement = async () => {
    const result = await trackedFetchJson<Parameters<typeof toAnnouncement>[0]>(`/api/events/${id}/announcement`).catch(() => null);
    // Niet openen met een leeg formulier: opslaan zou dan de bestaande melding wissen.
    if (result?.response.ok) setAnnouncement(toAnnouncement(result.data));
  };

  const notes = useNotes(data?.interventions || NO_INTERVENTIONS, refresh);

  const banner = <ConnectionBanner onRetry={poll} formatTime={formatClock} />;
  if (!data) {
    return (
      <div className="p-8 text-center">
        {loading ? t('common.loading') : problem ? t('connection.waiting') : t('event.notFound')}
        {banner}
      </div>
    );
  }

  const tabProps: TabProps = { ...data, now, formatTime, onRefresh: refresh, notes };
  const waitingCount = openInterventions(data.interventions).filter((i) => i.teams.length === 0).length;
  const tabs = isViewer ? [] : TABS.map((key) => ({
    id: key,
    label: t(`tab.${key}`),
    badge: key === 'live' && tab !== 'live' && waitingCount > 0
      ? t(waitingCount === 1 ? 'tab.waiting.one' : 'tab.waiting.many', { count: waitingCount })
      : undefined,
  }));

  return (
    <div
      className="min-h-screen pb-24"
      style={{
        ...(night ? NIGHT_VARS : DAY_VARS),
        colorScheme: night ? 'dark' : 'light',
        backgroundColor: 'var(--app-bg)',
        color: 'var(--app-text)',
      } as React.CSSProperties}
    >
      <EventHeader
        name={data.event.name}
        location={data.event.location}
        clock={formatClock(now)}
        tabs={tabs}
        active={tab}
        night={night}
        onToggleNight={toggleNight}
        onAnnounce={isViewer ? undefined : () => void openAnnouncement()}
      />
      <main className="px-4 md:px-6 py-5">
        {isViewer ? <ViewerBoard {...tabProps} /> : (
          <>
            {tab === 'live' && <LiveBoard {...tabProps} night={night} onToggleNight={toggleNight} />}
            {tab === 'interventions' && <InterventionsTab {...tabProps} />}
            {tab === 'teams' && <TeamsTab {...tabProps} />}
            {tab === 'logs' && <LogbookTab {...tabProps} />}
            {tab === 'statistics' && <StatisticsTab {...tabProps} />}
            {tab === 'event' && <EventTab {...tabProps} />}
          </>
        )}
      </main>
      {banner}
      {announcement && (
        <AnnouncementModal
          title={t('event.announcement')}
          activeLabel={t('event.announcementActive')}
          initial={announcement}
          url={`/api/events/${id}/announcement`}
          onClose={() => setAnnouncement(null)}
        />
      )}
    </div>
  );
}
