import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { useUser } from '../contexts/UserContext';
import { useConnectionState } from '../utils/connection';

const RECOVERED_VISIBLE_MS = 4000;

interface Props {
  onRetry: () => Promise<void>;
  formatTime: (epochMs: number) => string;
}

export default function ConnectionBanner({ onRetry, formatTime }: Props) {
  const { t } = useUser();
  const { problem, lastUpdateAt } = useConnectionState();
  const [retrying, setRetrying] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const hadProblem = useRef(false);

  useEffect(() => {
    if (problem) {
      hadProblem.current = true;
      setRecovered(false);
      return;
    }
    if (!hadProblem.current) return;
    hadProblem.current = false;
    setRecovered(true);
    const timer = window.setTimeout(() => setRecovered(false), RECOVERED_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [problem]);

  const retry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  if (!problem) {
    return recovered ? (
      <div role="status" className="fixed bottom-0 inset-x-0 z-40 bg-emerald-800 text-white px-4 py-3 flex items-center justify-center gap-2 font-semibold">
        <CheckCircle2 className="w-5 h-5" aria-hidden="true" /> {t('connection.recovered')}
      </div>
    ) : null;
  }

  return (
    <>
      {/* Houdt plaats vrij, zodat de balk onderaan niets afdekt */}
      <div className="h-32 sm:h-20" aria-hidden="true" />
      <div className="fixed bottom-0 inset-x-0 z-40 bg-red-800 text-white px-4 py-3 shadow-2xl">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div role="alert" className="flex items-start gap-3">
            <WifiOff className="w-6 h-6 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="font-bold">{t(problem === 'offline' ? 'connection.offline' : 'connection.serverError')}</p>
              <p className="text-sm">
                {lastUpdateAt
                  ? t('connection.staleSince', { time: formatTime(lastUpdateAt) })
                  : t('connection.noData')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={retry}
            disabled={retrying}
            className="min-h-11 px-4 py-2 rounded-lg border border-white font-semibold flex items-center justify-center gap-2 hover:bg-red-900 disabled:opacity-70"
          >
            <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
            {t(retrying ? 'connection.retrying' : 'connection.retry')}
          </button>
        </div>
      </div>
    </>
  );
}
