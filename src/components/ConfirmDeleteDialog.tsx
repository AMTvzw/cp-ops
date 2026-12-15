import React, { useEffect, useId, useRef, useState } from 'react';
import { useUser } from '../contexts/UserContext';

interface Props {
  title: string;
  confirmLabel: string;
  /** Moet exact overgetypt worden voor de knop actief wordt. */
  requiredText?: string;
  children: React.ReactNode;
  onCancel: () => void;
  /** Geeft een foutmelding terug, of null als het gelukt is. */
  onConfirm: () => Promise<string | null>;
}

export default function ConfirmDeleteDialog({ title, confirmLabel, requiredText, children, onCancel, onConfirm }: Props) {
  const { t } = useUser();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = requiredText === undefined || typed.trim() === requiredText.trim();

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    // Veilige start: nooit op de verwijderknop.
    dialog?.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => dialog?.close();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    setError(null);
    const message = await onConfirm();
    // Bij succes sluit de aanroeper het venster.
    if (message) {
      setError(message);
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto bg-white text-slate-900 rounded-2xl p-6 w-[calc(100%-2rem)] max-w-md shadow-2xl max-h-[90vh] overflow-y-auto backdrop:bg-black/60"
    >
      <h2 id={`${id}-title`} className="text-xl font-bold mb-3">{title}</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div id={`${id}-body`} className="text-sm text-slate-600 space-y-3">{children}</div>
        {requiredText !== undefined && (
          <div>
            <label htmlFor={`${id}-input`} className="block text-sm font-medium text-slate-700 mb-1">
              {t('confirm.typeName')} <strong className="text-slate-900 select-none">{requiredText}</strong>
            </label>
            <input
              id={`${id}-input`}
              data-initial-focus
              type="text"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="w-full px-4 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
            />
          </div>
        )}
        {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
        <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
          <button
            type="button"
            data-initial-focus={requiredText === undefined ? '' : undefined}
            onClick={onCancel}
            disabled={busy}
            className="flex-1 min-h-11 px-4 py-2 border border-slate-200 rounded-lg font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={!matches || busy}
            className="flex-1 min-h-11 px-4 py-2 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy ? t('confirm.busy') : confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
