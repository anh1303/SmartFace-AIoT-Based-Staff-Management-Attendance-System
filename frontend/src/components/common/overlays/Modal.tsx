import React, { useRef, useId, useState, useCallback } from 'react';
import { DialogActionContext } from '../feedback/ActionFeedback';
import { createPortal } from 'react-dom';
import { useDialogFocus } from './useDialogFocus';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  describedBy?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  describedBy,
  children,
  maxWidth = 'md'
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const pendingCount = useRef(0);
  const [busy, setBusy] = useState(false);
  const register = useCallback(() => {
    pendingCount.current++; setBusy(true);
    return () => { pendingCount.current--; setBusy(pendingCount.current > 0); };
  }, []);
  const close = () => { if (!pendingCount.current) onClose(); };
  useDialogFocus(ref,isOpen,close);

  if (!isOpen) return null;

  const maxWidthClass = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  }[maxWidth];

  const modalNode = (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`w-full ${maxWidthClass} bg-white dark:bg-[var(--bg-card)] text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90dvh] transition-colors`}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-slate-200/80 dark:border-[var(--border-card)] bg-slate-50/50 dark:bg-[var(--bg-page)]/50 gap-4">
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="text-lg font-bold text-slate-900 dark:text-white font-heading leading-snug break-words" title={title}>
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed break-words" title={subtitle}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label="Đóng hộp thoại"
            className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0">
          <DialogActionContext.Provider value={register}>
            <fieldset disabled={busy} className="min-w-0 border-0 p-0 m-0">{children}</fieldset>
          </DialogActionContext.Provider>
        </div>
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
};
