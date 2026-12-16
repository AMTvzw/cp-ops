import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useUser } from '../../contexts/UserContext';
import { trackedFetch, useConnectionState } from '../../utils/connection';
import { btn } from './ui';

type Notice = { text: string; undo?: () => Promise<boolean>; error?: boolean };
const NOTICE_MS = 10_000;

/** Eén plek voor elke wijziging: versturen, fout tonen, verversen en ongedaan maken. */
export const useActions = (onRefresh: () => Promise<void>) => {
  const { t } = useUser();
  const { problem } = useConnectionState();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** Geeft de antwoorddata, of null na een zichtbare fout. `onRefused` mag een weigering zelf afhandelen. */
  const send = async (method: string, url: string, body: unknown = {}, onRefused?: (data: any) => boolean): Promise<any | null> => {
    const res = await trackedFetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      if (!onRefused?.(data)) setNotice({ text: t(data?.error || 'board.failed'), error: true });
      void onRefresh();
      return null;
    }
    await onRefresh();
    return data ?? {};
  };

  const run = async (key: string, action: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await action();
    } finally {
      setBusyKey(null);
    }
  };

  const noticeBar = notice && (
    <div
      role={notice.error ? 'alert' : 'status'}
      className={`fixed left-1/2 -translate-x-1/2 ${problem ? 'bottom-40 sm:bottom-24' : 'bottom-16'} z-30 w-max max-w-[calc(100%-2rem)] flex items-center gap-3 pl-5 pr-2 py-2 rounded-xl font-semibold shadow-2xl border border-white/30 text-white`}
      style={{ backgroundColor: notice.error ? '#8f1d14' : '#14213d' }}
    >
      <span>{notice.text}</span>
      {notice.undo && (
        <button
          type="button"
          disabled={busyKey !== null}
          onClick={() => void run('undo', async () => {
            if (await notice.undo!()) setNotice({ text: t('board.undone') });
          })}
          className={`${btn} border-transparent`}
          style={{ backgroundColor: '#f3ec19', color: '#14213d' }}
        >
          {t('board.undo')}
        </button>
      )}
      <button type="button" onClick={() => setNotice(null)} aria-label={t('board.dismiss')} className="w-11 h-11 flex-none flex items-center justify-center">
        <X className="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  );

  return { busyKey, run, send, notify: setNotice, noticeBar };
};

export type Actions = ReturnType<typeof useActions>;
