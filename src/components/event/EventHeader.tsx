import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Megaphone, Moon, Sun } from 'lucide-react';
import { useUser } from '../../contexts/UserContext';
import { useConnectionState } from '../../utils/connection';
import AccountMenu from '../AccountMenu';
import { btn, card, line, muted, secondary } from './ui';

export interface HeaderTab {
  id: string;
  label: string;
  badge?: string;
}

/** Zelfde compacte kop op elk tabblad, zodat je nergens het overzicht kwijt bent. */
export default function EventHeader({ name, location, clock, tabs, active, night, onToggleNight, onAnnounce }: {
  name: string; location?: string | null; clock: string; tabs: HeaderTab[]; active: string;
  night: boolean; onToggleNight: () => void; onAnnounce?: () => void;
}) {
  const { settings, t, languageCode } = useUser();
  const { problem } = useConnectionState();
  const activeRef = useRef<HTMLAnchorElement>(null);

  // Op een gsm past de rij niet: hou het gekozen tabblad in beeld.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [active]);

  return (
    <header className="border-b" style={card}>
      <div className="px-4 md:px-6 pt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {settings.logo_url && (
          <img src={settings.logo_url} alt="" className="w-10 h-10 object-contain rounded-md bg-white p-0.5" referrerPolicy="no-referrer" />
        )}
        <div className="flex-1 min-w-40">
          <h1 className="text-xl font-bold leading-tight break-words">{name}</h1>
          <div className="text-sm" style={muted}>
            <Link to={`/${languageCode}`} className="underline underline-offset-2">{t('common.backToOverview')}</Link>
            {location && <span className="hidden sm:inline">, {location}</span>}
          </div>
        </div>
        <span className="flex items-center gap-2 font-semibold">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: problem ? 'var(--app-danger)' : 'var(--board-free)' }} aria-hidden="true" />
          <span className="hidden sm:inline">{t(problem ? 'header.disconnected' : 'header.connected')}</span>
          <span className="text-2xl font-bold tabular-nums">{clock}</span>
        </span>
        {onAnnounce && (
          <button type="button" onClick={onAnnounce} className={`${btn} flex items-center gap-2`} style={secondary}>
            <Megaphone className="w-4 h-4" aria-hidden="true" /> {t('header.announce')}
          </button>
        )}
        <AccountMenu>
          <button type="button" onClick={onToggleNight} className={`${btn} w-full flex items-center justify-center gap-2`} style={secondary}>
            {night ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            {t(night ? 'board.day' : 'board.night')}
          </button>
        </AccountMenu>
      </div>
      {tabs.length > 0 ? (
        <nav aria-label={t('tab.nav')} className="px-1 md:px-3 mt-1 flex overflow-x-auto">
          {tabs.map((tab) => (
            <Link
              key={tab.id}
              ref={active === tab.id ? activeRef : undefined}
              to={`?tab=${tab.id}`}
              aria-current={active === tab.id ? 'page' : undefined}
              className={`min-h-11 px-3 flex flex-none items-center gap-2 border-b-[3px] whitespace-nowrap ${active === tab.id ? 'font-bold' : 'font-semibold border-transparent'}`}
              style={active === tab.id ? { borderColor: 'var(--app-primary)', color: 'var(--app-primary)' } : muted}
            >
              {tab.label}
              {tab.badge && (
                <span className="px-2 py-0.5 rounded-md border text-sm font-bold" style={{ backgroundColor: '#fdf9b8', borderColor: '#a89f00', color: '#14213d' }}>{tab.badge}</span>
              )}
            </Link>
          ))}
        </nav>
      ) : <div className="h-3" style={line} />}
    </header>
  );
}
