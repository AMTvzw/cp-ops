import React, { useEffect, useId, useRef } from 'react';

interface Props {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

/** Native dialog: focus blijft binnen het venster en Escape sluit het. */
export default function Modal({ title, wide = false, onClose, children }: Props) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-auto bg-white text-slate-900 rounded-2xl p-6 w-[calc(100%-2rem)] ${wide ? 'max-w-2xl' : 'max-w-md'} shadow-2xl max-h-[90vh] overflow-y-auto backdrop:bg-black/60`}
    >
      <h2 id={titleId} className="text-2xl font-bold mb-5">{title}</h2>
      {children}
    </dialog>
  );
}
