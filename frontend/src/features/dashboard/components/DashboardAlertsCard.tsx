import React from 'react';
import { ShieldAlert, AlertTriangle, Clock, ChevronRight, CheckCircle2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardAlerts } from '../api/dashboardApi';

interface DashboardAlertsCardProps {
  alerts: DashboardAlerts;
}

export const DashboardAlertsCard: React.FC<DashboardAlertsCardProps> = ({ alerts }) => {
  const navigate = useNavigate();
  const { overdueEmployees, upcomingShiftNotice } = alerts;

  return (
    <div className="bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-2xl p-5 flex flex-col justify-between shadow-xs transition-colors h-full">
      <div>
        <div className="flex items-center gap-2 mb-4">
          <ShieldAlert className="w-4 h-4 text-amber-500" />
          <h3 className="font-bold text-slate-900 dark:text-white text-sm">
            Chú ý
          </h3>
        </div>

        <div className="space-y-3">
          {overdueEmployees.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('/app/manager/attendance')}
              className="w-full text-left p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/40 hover:border-amber-300 dark:hover:border-amber-700/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 transition-all cursor-pointer group"
            >
              <span className="flex items-start gap-3">
                <span className="w-8 h-8 rounded-lg bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-amber-900 dark:text-amber-200">
                    {overdueEmployees.length} nhân viên chưa check-in
                  </span>
                  <span className="block text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-0.5 font-mono truncate">
                    {overdueEmployees.slice(0, 4).join(', ') +
                      (overdueEmployees.length > 4 ? '...' : '')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-amber-400 group-hover:translate-x-0.5 transition-transform shrink-0 self-center" aria-hidden="true" />
              </span>
            </button>
          )}

          {upcomingShiftNotice && (
            <button
              type="button"
              onClick={() => navigate('/app/manager/schedule')}
              className="w-full text-left p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-800/40 hover:border-blue-300 dark:hover:border-blue-700/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 transition-all cursor-pointer group"
            >
              <span className="flex items-start gap-3">
                <span className="w-8 h-8 rounded-lg bg-blue-500/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-blue-900 dark:text-blue-200">
                    {upcomingShiftNotice.name} sắp bắt đầu
                  </span>
                  <span className="block text-[11px] text-blue-700/80 dark:text-blue-400/80 mt-0.5">
                    Bắt đầu lúc {upcomingShiftNotice.time} (còn{' '}
                    {upcomingShiftNotice.minutesLeft} phút)
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-blue-400 group-hover:translate-x-0.5 transition-transform shrink-0 self-center" aria-hidden="true" />
              </span>
            </button>
          )}

          {overdueEmployees.length === 0 && !upcomingShiftNotice && (
            <div className="p-4 rounded-xl bg-slate-50/60 dark:bg-[var(--bg-hover)]/40 border border-slate-200/60 dark:border-[var(--border-card)] text-slate-400 dark:text-slate-500 text-xs flex items-center justify-center gap-2 text-center py-6">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Không có cảnh báo nào cần xử lý lúc này</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
