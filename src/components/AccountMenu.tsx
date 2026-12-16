import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut } from 'lucide-react';
import { useUser } from '../contexts/UserContext';
import LanguageSelector from './LanguageSelector';
import PasswordChangeButton from './PasswordChangeButton';

const item = 'w-full min-h-11 px-4 rounded-lg border border-slate-200 bg-white text-slate-900 font-semibold flex items-center justify-center gap-2 hover:bg-slate-50';

export default function AccountMenu({ children }: { children?: React.ReactNode }) {
  const { user, logout, t } = useUser();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(false);
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-label={t('account.menu', { name: user?.username || '' })}
        onClick={() => setOpen((value) => !value)}
        className="min-h-11 px-4 rounded-lg border border-slate-200 bg-white text-slate-900 font-semibold flex items-center gap-2 hover:bg-slate-50"
      >
        <span className="max-w-32 truncate">{user?.username}</span>
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute right-0 top-13 z-40 w-72 p-4 flex flex-col gap-3 bg-white border border-slate-200 rounded-xl shadow-2xl">
          <div>
            <div className="font-bold text-slate-900 break-words">{user?.username}</div>
            <div className="text-sm text-slate-500">{t(`role.${user?.role || 'VIEWER'}`)}</div>
          </div>
          {children}
          <LanguageSelector showNames className="min-h-11 !text-base" />
          <PasswordChangeButton label={t('password.changeTitle')} className={item} />
          <button type="button" onClick={logout} className={item}>
            <LogOut className="w-4 h-4" aria-hidden="true" /> {t('common.logout')}
          </button>
        </div>
      )}
    </div>
  );
}
