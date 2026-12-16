import React, { useState } from 'react';
import { useUser } from '../contexts/UserContext';
import { trackedFetch } from '../utils/connection';
import Modal from './Modal';
import { btn, danger, field, input, label, primary, secondary } from './event/ui';

export interface Announcement {
  message: string;
  bg_color: string;
  is_active: boolean;
}

export const toAnnouncement = (data: { message?: string; bg_color?: string; is_active?: unknown } | null): Announcement => ({
  message: data?.message || '', bg_color: data?.bg_color || '#ef4444', is_active: !!data?.is_active,
});

const COLORS = [['#ef4444', 'red'], ['#f97316', 'orange'], ['#eab308', 'yellow'], ['#3b82f6', 'blue'], ['#1e293b', 'dark']] as const;

/** Melding bewerken, voor alle gebruikers of voor één evenement. */
export default function AnnouncementModal({ title, activeLabel, initial, url, onClose }: {
  title: string; activeLabel: string; initial: Announcement; url: string; onClose: () => void;
}) {
  const { t } = useUser();
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const change = (patch: Partial<Announcement>) => setValue((prev) => ({ ...prev, ...patch }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    const res = await trackedFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    if (res.ok) {
      onClose();
      return;
    }
    const data = await res.json().catch(() => null);
    setError(t(data?.error || 'dashboard.announcementError'));
    setSaving(false);
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <label className={label}>
          {t('dashboard.announcement.message')}
          <textarea
            data-initial-focus
            required={value.is_active}
            maxLength={2000}
            value={value.message}
            onChange={(e) => change({ message: e.target.value })}
            className={`${input} py-2 h-28`}
            style={field}
          />
        </label>
        <fieldset>
          <legend className="font-semibold mb-2">{t('dashboard.announcement.color')}</legend>
          <div className="flex flex-wrap gap-2">
            {COLORS.map(([color, name]) => (
              <button
                key={color}
                type="button"
                aria-label={t(`dashboard.color.${name}`)}
                aria-pressed={value.bg_color === color}
                onClick={() => change({ bg_color: color })}
                className="w-11 h-11 rounded-full border-4"
                style={{ backgroundColor: color, borderColor: value.bg_color === color ? 'var(--app-text)' : 'var(--app-surface)' }}
              />
            ))}
            <input type="color" aria-label={t('dashboard.color.custom')} value={value.bg_color} onChange={(e) => change({ bg_color: e.target.value })} className="w-11 h-11 cursor-pointer" />
          </div>
        </fieldset>
        <label className="flex items-center gap-3 min-h-11 font-semibold">
          <input type="checkbox" checked={value.is_active} onChange={(e) => change({ is_active: e.target.checked })} className="w-5 h-5" />
          {activeLabel}
        </label>
        {error && <p role="alert" className="font-semibold" style={{ color: danger.color }}>{error}</p>}
        <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
          <button type="button" onClick={onClose} disabled={saving} className={`${btn} flex-1`} style={secondary}>{t('common.cancel')}</button>
          <button type="submit" disabled={saving} className={`${btn} flex-1`} style={primary}>{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  );
}
