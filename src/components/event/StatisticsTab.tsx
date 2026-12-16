import React, { useState } from 'react';
import { useUser } from '../../contexts/UserContext';
import { todayKey } from '../../utils/eventDates';
import { eventStats, interventionDays } from '../../utils/eventStats';
import type { Spread } from '../../utils/eventStats';
import type { TabProps } from './types';
import { card, field, label, line, muted, panel } from './ui';

const TOP_LOCATIONS = 8;

export default function StatisticsTab({ interventions, now }: TabProps) {
  const { t, settings, languageCode } = useUser();
  const timeZone = settings.timezone || 'Europe/Brussels';
  const days = interventionDays(interventions, timeZone);
  const today = todayKey(timeZone);
  const [day, setDay] = useState<string | null>(days.includes(today) ? today : null);
  const stats = eventStats(interventions, { day, timeZone, now });

  const duration = (seconds: number) => {
    const minutes = Math.round(seconds / 60);
    if (minutes === 0) return t('stats.lessThanMinute');
    return minutes < 60 ? t('stats.minutes', { m: minutes }) : t('stats.hours', { h: Math.floor(minutes / 60), m: minutes % 60 });
  };
  const hour = (value: number) => t('stats.hour', { h: value });
  const amount = (count: number) => t(count === 1 ? 'dashboard.count.interventions.one' : 'dashboard.count.interventions.many', { count });
  const dayName = (key: string) => key === today ? t('common.today')
    : new Intl.DateTimeFormat(languageCode === 'nl' ? 'nl-BE' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));

  const tile = (title: string, value: string, detail: string) => (
    <div className={`${panel} px-5 py-4 flex flex-col gap-1`} style={card}>
      <div className="font-semibold" style={muted}>{title}</div>
      <div className="text-3xl font-bold leading-tight">{value}</div>
      <div className="text-sm" style={muted}>{detail}</div>
    </div>
  );
  const spreadTile = (title: string, value: Spread | null) => value
    ? tile(title, duration(value.median), t('stats.median', { longest: duration(value.longest) }))
    : tile(title, '-', t('stats.noFigures'));

  /** Horizontale balken: één reeks, dus één kleur, met het getal erbij. */
  const bars = (rows: Array<[string, number]>) => {
    const max = Math.max(...rows.map(([, count]) => count), 1);
    return (
      <ul className="flex flex-col gap-2.5">
        {rows.map(([name, count]) => (
          <li key={name} title={`${name}: ${amount(count)}`} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2rem] items-center gap-3">
            <span className="font-semibold break-words">{name}</span>
            <span className="h-4">
              <span className="block h-4 rounded-r" style={{ width: `${(count / max) * 100}%`, backgroundColor: 'var(--app-primary)' }} />
            </span>
            <span className="text-right font-bold tabular-nums">{count}</span>
          </li>
        ))}
      </ul>
    );
  };

  const section = (title: string, children: React.ReactNode, className = '') => (
    <section className={`${panel} p-5 flex flex-col gap-4 min-w-0 ${className}`} style={card}>
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );

  const maxHour = Math.max(...stats.perHour.map(([, count]) => count), 1);
  const otherLocations = stats.locations.slice(TOP_LOCATIONS).reduce((sum, [, count]) => sum + count, 0);
  const locations: Array<[string, number]> = [
    ...stats.locations.slice(0, TOP_LOCATIONS).map(([name, count]): [string, number] => [name || t('board.noLocation'), count]),
    ...(otherLocations > 0 ? [[t('stats.other'), otherLocations] as [string, number]] : []),
  ];

  if (interventions.length === 0) {
    return <p className={`${panel} p-8 text-center`} style={{ ...card, ...muted }}>{t('stats.empty')}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {days.length > 1 || day ? (
        <label className={`${label} !flex-row items-center self-start gap-3`}>{t('stats.period')}
          <select value={day || ''} onChange={(e) => setDay(e.target.value || null)} className="min-h-11 px-3 border rounded-lg font-semibold" style={field}>
            <option value="">{t('stats.wholeEvent')}</option>
            {days.map((key) => <option key={key} value={key}>{dayName(key)}</option>)}
          </select>
        </label>
      ) : null}

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {tile(t('tab.interventions'), String(stats.total), t('stats.openClosed', { open: stats.open, closed: stats.closed }))}
        {spreadTile(t('stats.dispatch'), stats.dispatch)}
        {spreadTile(t('stats.duration'), stats.duration)}
        {stats.busiest
          ? tile(t('stats.busiest'), t('stats.hourRange', { from: stats.busiest.hour, to: (stats.busiest.hour + 1) % 24 }), amount(stats.busiest.count))
          : tile(t('stats.busiest'), '-', t('stats.noFigures'))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        {section(t('stats.perHour'), (
          <div className="overflow-x-auto">
            <ol className="flex items-end min-w-max">
              {stats.perHour.map(([value, count]) => (
                <li key={value} title={`${hour(value)}: ${amount(count)}`} className="flex-1 min-w-10 flex flex-col items-center">
                  <span className="h-44 w-full flex flex-col items-center justify-end border-b" style={{ borderColor: 'var(--app-muted)' }}>
                    {count > 0 && <span className="font-bold">{count}</span>}
                    <span className="w-[calc(100%-0.5rem)] max-w-11 rounded-t" style={{ height: `${(count / maxHour) * 82}%`, backgroundColor: 'var(--app-primary)' }} />
                  </span>
                  <span className="pt-1 text-sm" style={muted}>{hour(value)}</span>
                </li>
              ))}
            </ol>
          </div>
        ), 'lg:col-span-2')}
        {section(t('board.col.urgency'), bars(stats.urgency.map(([key, count]) => [key === 'none' ? t('stats.urgencyNone') : key, count])))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {section(t('stats.where'), bars(locations))}
        {section(t('stats.load'), stats.teams.length === 0 ? <p style={muted}>{t('stats.noFigures')}</p> : (
          <table className="w-full">
            <thead>
              <tr className="text-sm" style={muted}>
                <th scope="col" className="py-1.5 text-left font-semibold border-b" style={line}>{t('stats.team')}</th>
                <th scope="col" className="py-1.5 text-right font-semibold border-b" style={line}>{t('tab.interventions')}</th>
                <th scope="col" className="py-1.5 text-right font-semibold border-b" style={line}>{t('stats.busyTime')}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {stats.teams.map((team) => (
                <tr key={team.id}>
                  <th scope="row" className="py-1.5 text-left font-bold border-b" style={line}>{team.name}</th>
                  <td className="py-1.5 text-right border-b" style={line}>{team.interventions}</td>
                  <td className="py-1.5 text-right border-b" style={line}>{duration(team.seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </div>
  );
}
