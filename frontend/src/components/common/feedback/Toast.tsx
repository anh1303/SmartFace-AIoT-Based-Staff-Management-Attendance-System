import React from 'react';
import { createPortal } from 'react-dom';
import { useToast } from '../../../context/ToastContext';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, ChevronDown, X } from 'lucide-react';

export interface ToastContainerProps {
  onOpenNotifications?: () => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ onOpenNotifications }) => {
  const { toasts, removeToast, openNotifications } = useToast();
  const handleOpenNotifications = onOpenNotifications ?? openNotifications;
  if (!toasts.length) return null;
  return createPortal(
    <div data-toast-layer className="fixed top-3 right-4 sm:top-5 sm:right-5 max-h-[45dvh] overflow-y-auto z-[100] flex flex-col gap-2 pointer-events-none w-[calc(100%-2rem)] max-w-md" aria-label="Thông báo mới" aria-live="polite" aria-relevant="additions">
      {toasts.map(toast => {
        const Icon = toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertCircle : toast.type === 'warning' ? AlertTriangle : Info;
        const tone = toast.type === 'success' ? 'text-emerald-700 dark:text-emerald-400' : toast.type === 'error' ? 'text-rose-700 dark:text-rose-400' : toast.type === 'warning' ? 'text-amber-800 dark:text-amber-300' : 'text-blue-700 dark:text-blue-400';
        const title = toast.title || toast.message;
        return <article key={toast.id} className="pointer-events-auto flex items-start gap-2 p-3 rounded-xl border border-slate-200 dark:border-[var(--border-card)] bg-[var(--bg-card)] shadow-lg">
          <button type="button" aria-label={`Mở thông báo: ${title}`} aria-describedby={toast.title && toast.message !== toast.title ? toast.id + "-detail" : undefined} onClick={event => { event.stopPropagation(); removeToast(toast.id); handleOpenNotifications?.(); }} className={`flex flex-1 min-w-0 cursor-pointer items-start gap-3 text-left rounded focus-visible:outline-2 focus-visible:outline-blue-500 ${tone}`}>
            <span className="p-2 rounded-lg bg-slate-100 dark:bg-[var(--bg-page)] shrink-0"><Icon aria-hidden="true" size={18}/></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold [overflow-wrap:anywhere]">{title}</span>{toast.title && toast.message !== toast.title && <span id={toast.id + "-detail"} className="mt-1 block whitespace-pre-line [overflow-wrap:anywhere] text-sm text-[var(--text-muted)]">{toast.message}</span>}</span>
            <ChevronDown aria-hidden="true" size={16} className="mt-1 shrink-0"/>
          </button>
          <button type="button" aria-label="Đóng thông báo" onClick={event => { event.stopPropagation(); removeToast(toast.id); }} className="grid size-11 shrink-0 place-items-center rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white focus-visible:outline-2"><X aria-hidden="true" size={16}/></button>
        </article>;
      })}
    </div>, document.body,
  );
};
