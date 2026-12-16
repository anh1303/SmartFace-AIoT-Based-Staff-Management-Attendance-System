import { ActionButton } from '@/components/common/feedback/ActionFeedback';
import { ReportExportButton, type ReportFormat } from '@/components/common/ReportExportButton';
import React from 'react';
import { Calendar, Sparkles, Lock, Unlock, Banknote } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { PageHeaderBanner } from '../../../../components/common';

interface PayrollHeaderProps {
  selectedPeriod: string;
  onSelectPeriod: (period: string) => void;
  isCalculating: boolean;
  isFinalized: boolean;
  onCalculatePayroll: () => void;
  onOpenFinalizeModal: () => void;
  onOpenUnlockModal: () => void;
  onExportCSV: (format: ReportFormat) => unknown;
  canExport?: boolean;
}

export const PayrollHeader: React.FC<PayrollHeaderProps> = ({
  selectedPeriod,
  onSelectPeriod,
  isCalculating,
  isFinalized,
  onCalculatePayroll,
  onOpenFinalizeModal,
  onOpenUnlockModal,
  onExportCSV,
  canExport = true,
}) => {
  const { role } = useAuth();
  return (
    <PageHeaderBanner
      icon={
        <div className="w-10 h-10 rounded-xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 shadow-inner">
          <Banknote className="w-5 h-5" />
        </div>
      }
      title="Bảng lương"
      titleExtra={
        <div className="h-10 flex items-center gap-2 bg-white/80 dark:bg-[var(--bg-page)] px-3 rounded-xl border border-blue-200/80 dark:border-[var(--border-card)] shadow-inner backdrop-blur-sm">
          <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">Kỳ lương:</span>
          <input
            type="month"
            aria-label="Kỳ lương"
            value={selectedPeriod}
            onChange={(e) => {
              if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) onSelectPeriod(e.target.value);
            }}
            className="h-full min-h-0 bg-transparent text-xs text-slate-900 dark:text-white font-mono font-bold rounded focus-visible:outline-2 focus-visible:outline-blue-500 [color-scheme:light] dark:[color-scheme:dark] cursor-pointer"
          />
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2.5">
            <ActionButton busyLabel="Đang tính lương…"
              type="button"
              disabled={isCalculating || isFinalized}
              onClick={onCalculatePayroll}
              className="h-10 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm shadow-blue-500/20 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
              title={
                isFinalized
                  ? 'Bảng lương đã chốt sổ, hãy mở khóa để tính toán lại'
                  : 'Tự động tính toán lại bảng lương từ dữ liệu chấm công mới nhất'
              }
            >
              <Sparkles className={`w-3.5 h-3.5 ${isCalculating ? 'animate-spin' : 'text-amber-300'}`} />
              <span>{isCalculating ? 'Đang tổng hợp...' : 'Tính lại lương'}</span>
            </ActionButton>

            {isFinalized ? (
              role === 'admin' ? (
                <button
                  type="button"
                  onClick={onOpenUnlockModal}
                  className="h-10 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[var(--bg-page)] dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-2 border border-slate-200 dark:border-[var(--border-card)] transition-colors cursor-pointer shadow-xs"
                >
                  <Unlock className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                  <span>Mở khóa sửa bảng lương</span>
                </button>
              ) : (
                <div
                  title="Kỳ lương đã khóa sổ, chỉ Admin mới có quyền mở khóa để chỉnh sửa"
                  className="h-10 px-3.5 py-2 rounded-xl bg-slate-100/90 dark:bg-[var(--bg-page)] text-slate-600 dark:text-slate-300 text-xs font-semibold flex items-center gap-2 border border-slate-200 dark:border-[var(--border-card)] shadow-xs"
                >
                  <Lock className="w-3.5 h-3.5 text-amber-500" />
                  <span>Đã khóa sổ (Chỉ Admin mở khóa)</span>
                </div>
              )
            ) : (
              <button
                type="button"
                onClick={onOpenFinalizeModal}
                className="h-10 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 shadow-sm shadow-blue-500/20 transition-all cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Chốt kỳ lương</span>
              </button>
            )}
            <ReportExportButton onExport={onExportCSV} disabled={!canExport} />
        </div>
      }
    />
  );
};
