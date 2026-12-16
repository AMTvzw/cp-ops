import React from 'react';
import { useUser } from '../../contexts/UserContext';
import { numberOf } from '../../utils/interventions';
import { viewerCards } from '../../utils/teamRows';
import { formatElapsed, stepStart } from '../../utils/time';
import type { TabProps } from './types';
import { card, line, muted, panel, URGENCY_STYLE } from './ui';

/** Enkel kijken: de status van elke ploeg van de eigen hulppost, leesbaar van op afstand. */
export default function ViewerBoard({ interventions, teams, now, formatTime }: TabProps) {
  const { t } = useUser();
  const cards = viewerCards(teams, interventions, now);
  const count = (state: string) => cards.filter((x) => x.state === state).length;
  const posts = [...new Set(teams.map((team) => team.aid_post_name).filter(Boolean))].join(', ');

  if (cards.length === 0) {
    return <p className={`${panel} p-8 text-center text-lg`} style={{ ...card, ...muted }}>{t('viewer.empty')}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-2xl font-bold">{posts ? t('viewer.titlePost', { post: posts }) : t('board.teams')}</h2>
        <p className="text-lg font-semibold">
          {t('viewer.busy', { count: count('busy') })}, <span style={{ color: 'var(--board-free)' }}>{t('viewer.free', { count: count('free') })}</span>
        </p>
      </div>

      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {cards.map(({ team, state, task, statusName, statusColor, since, justChanged, steps }) => (
          <li
            key={team.id}
            aria-label={team.name}
            className={`${panel} overflow-hidden flex flex-col ${justChanged ? 'ring-4' : ''}`}
            style={{ ...card, '--tw-ring-color': 'var(--app-primary)' } as React.CSSProperties}
          >
            <div className="p-5 flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-xl font-bold break-words min-w-0">{team.name}</h3>
                <span className="flex-none font-bold" style={state === 'free' ? { color: 'var(--board-free)' } : state === 'off' ? muted : undefined}>
                  {t(state === 'free' ? 'board.free' : state === 'busy' ? 'board.busy' : 'teams.off')}
                </span>
              </div>
              {state !== 'off' && (
                <div className="flex items-start gap-3" aria-live="polite">
                  <span className="mt-2 md:mt-3 w-4 h-4 flex-none rounded-full border" style={{ backgroundColor: statusColor || 'transparent', borderColor: 'var(--app-muted)' }} aria-hidden="true" />
                  <span className="text-2xl md:text-3xl font-bold leading-snug break-words min-w-0">{statusName || t('timeline.noStatus')}</span>
                </div>
              )}
              {state !== 'off' && since && (
                <p className="tabular-nums" style={muted}>
                  {t('viewer.since', { time: formatTime(since) })} (<span aria-hidden="true">{formatElapsed(since, now)}</span>)
                  {justChanged && <strong className="ml-2" style={{ color: 'var(--app-primary)' }}>{t('viewer.justChanged')}</strong>}
                </p>
              )}
            </div>

            {task && (
              <div className="px-5 py-4 border-t flex flex-col gap-3 flex-1" style={line}>
                <div className="flex items-start gap-3">
                  {task.urgency && <span className="px-2 py-0.5 flex-none rounded-md border font-bold" style={URGENCY_STYLE[task.urgency]}>{task.urgency}</span>}
                  <div className="min-w-0">
                    <div className="text-lg font-bold break-words">{numberOf(task)} {task.title}</div>
                    <div className="font-semibold break-words">{task.location || t('board.noLocation')}</div>
                    {task.description && <div className="break-words whitespace-pre-wrap" style={muted}>{task.description}</div>}
                  </div>
                </div>
                {steps.length > 1 && (
                  <ol aria-label={t('viewer.steps')} className="flex flex-col gap-1">
                    {steps.slice(0, -1).map((step) => (
                      <li key={step.id} className="flex gap-3" style={muted}>
                        <time className="w-12 flex-none font-semibold tabular-nums">{formatTime(stepStart(step))}</time>
                        <span className="min-w-0 break-words">{step.status_name || t('timeline.noStatus')}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {team.members.length > 0 && (
              <p className="px-5 py-3 border-t text-sm break-words" style={{ ...line, ...muted }}>{team.members.map((m) => m.name).join(', ')}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
