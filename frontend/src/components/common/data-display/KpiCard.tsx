import type { ReactNode } from 'react';

interface KpiCardProps {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  fullValue?: string;
}

export function KpiCard({ label, value, icon, detail, action, fullValue }: KpiCardProps) {
  return (
    <div className="min-w-0 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[var(--text-sub)]">
          {icon && <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md bg-[var(--info-surface)] text-[var(--info-text)]">{icon}</span>}
          <p className="text-xs font-semibold leading-snug [overflow-wrap:anywhere]">{label}</p>
        </div>
        {action}
      </div>
      <p title={fullValue} className="mt-3 text-xl font-semibold tabular-nums leading-tight text-[var(--text-main)] [overflow-wrap:anywhere]">
        {value}
      </p>
      {detail && <p className="sf-secondary leading-snug">{detail}</p>}
    </div>
  );
}
