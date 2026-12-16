import { ContentSkeleton } from '../common/feedback/ContentSkeleton';
import React, { Suspense, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { AlertTriangle, RotateCw, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { AssistantWidget } from '@/features/assistant';
import { useAuth } from '@/features/auth';
import { OperationsProvider } from '@/features/operations';
import { EmployeeProvider } from '@/features/employees';
import { ShiftProvider } from '@/features/schedules';
import { AttendanceProvider } from '@/features/attendances';
import { PayrollProvider } from '@/features/payrolls';

const AuthenticatedProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <OperationsProvider>
    <EmployeeProvider>
      <ShiftProvider>
        <AttendanceProvider>
          <PayrollProvider>{children}</PayrollProvider>
        </AttendanceProvider>
      </ShiftProvider>
    </EmployeeProvider>
  </OperationsProvider>
);

export const AppLayout: React.FC = () => {
  const [open, setOpen] = useState(false);
  const { logoutRetryError, dismissLogoutRetryError, logout, isLoggingOut } = useAuth();
  const navigate = useNavigate();

  const handleRetryLogout = async () => {
    if (isLoggingOut) return;
    const result = await logout();
    if (result.ok) {
      navigate('/login');
    }
  };

  return (
    <AuthenticatedProviders>
      <div className="sf-app">
        <a className="sf-skip" href="#main-content">
          Đến nội dung chính
        </a>
        <Sidebar isOpen={open} onClose={() => setOpen(false)} />
        <div className="sf-main">
          <Topbar onToggleSidebar={() => setOpen(v => !v)} />
          {import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === 'true' && (
            <div className="sf-demo">
              DỮ LIỆU MINH HỌA · Thao tác chỉ thay đổi phiên xem thử, chưa kết nối backend/Pi.
            </div>
          )}
          {logoutRetryError && (
            <div
              role="alert"
              className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-sm dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-100"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <p className="font-medium leading-snug">{logoutRetryError}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={handleRetryLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-800 disabled:opacity-60 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
                >
                  <RotateCw className={`h-3.5 w-3.5 ${isLoggingOut ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {isLoggingOut ? 'Đang thử lại…' : 'Thử lại đăng xuất'}
                </button>
                <button
                  type="button"
                  onClick={dismissLogoutRetryError}
                  aria-label="Đóng thông báo lỗi đăng xuất"
                  className="rounded-lg p-1.5 text-amber-800 transition-colors hover:bg-amber-200/70 dark:text-amber-200 dark:hover:bg-amber-900/60"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
          <main id="main-content" tabIndex={-1} className="sf-content">
            <Suspense fallback={<ContentSkeleton />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
        <AssistantWidget />
      </div>
    </AuthenticatedProviders>
  );
};
