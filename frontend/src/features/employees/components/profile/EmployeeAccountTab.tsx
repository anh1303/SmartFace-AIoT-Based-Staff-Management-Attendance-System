import { ConfirmAction, useConfirmation } from '@/components/common/overlays/ConfirmAction';
import { ActionButton } from '@/components/common/feedback/ActionFeedback';
import { Modal } from '@/components/common/overlays/Modal';
import React, { useId, useState } from 'react';
import {
  ShieldCheck,
  User,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Power
} from 'lucide-react';
import type { Employee } from '../../types';
import { resetEmployeePasswordApi } from '../../api/employeeApi';
import { PasswordReauthentication } from '@/features/auth/components/PasswordReauthentication';

interface EmployeeAccountTabProps {
  currentEmp: Employee;
  onUpdateStatus: (newStatus: 'ACTIVE' | 'INACTIVE') => Promise<void> | void;
  showToast: (message: string, type?: 'success' | 'error' | 'warning' | 'info', title?: string) => void;
}

export const EmployeeAccountTab: React.FC<EmployeeAccountTabProps> = ({
  currentEmp,
  onUpdateStatus,
  showToast,
}) => {
  const fieldId = useId();
  const { requestConfirmation, dialog } = useConfirmation();
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [needsPasswordAuth, setNeedsPasswordAuth] = useState(false);

  const isActive = currentEmp.status === 'ACTIVE';
  const username = currentEmp.username || currentEmp.employee_id;

  const handleToggleStatus = () => {
    const nextStatus = isActive ? 'INACTIVE' : 'ACTIVE';
    const label = isActive ? 'Tạm ngưng' : 'Kích hoạt';
    requestConfirmation({
      title: `${label} tài khoản`,
      label,
      danger: isActive,
      description: isActive
        ? `${currentEmp.full_name} (${currentEmp.employee_id}) sẽ không thể đăng nhập hoặc chấm công cho đến khi tài khoản được kích hoạt lại.`
        : `Khôi phục quyền đăng nhập và chấm công cho ${currentEmp.full_name} (${currentEmp.employee_id}).`,
      run: async () => {
        await onUpdateStatus(nextStatus);
        showToast(`Đã cập nhật trạng thái tài khoản của ${currentEmp.full_name}.`, 'success', 'Cập nhật trạng thái tài khoản thành công');
      },
    });
  };

  const handleResetPassword = async () => {
    if (!currentEmp.email) {
      showToast('Nhân viên chưa có email. Vui lòng cập nhật email trước khi đặt lại mật khẩu!', 'error', "Không thể đặt lại mật khẩu");
      setIsConfirmModalOpen(false);
      return;
    }

    setIsResetting(true);
    setNeedsPasswordAuth(false);
    try {
      const res = await resetEmployeePasswordApi(currentEmp.id || currentEmp.employee_id);
      setIsConfirmModalOpen(false);
      showToast(`Đã đặt lại mật khẩu của ${currentEmp.full_name} (${currentEmp.employee_id}). ${res?.message || 'Vui lòng kiểm tra email tài khoản.'}`, 'success', "Đặt lại mật khẩu thành công");
    } catch (err: any) {
      if (err?.code === 'PASSWORD_REQUIRED') {
        setNeedsPasswordAuth(true);
        return;
      }
      showToast(`${currentEmp.full_name} (${currentEmp.employee_id}): ${err?.message || 'Chưa đặt lại được mật khẩu.'} Kiểm tra email và trạng thái tài khoản trước khi thử lại.`, 'error', "Không thể đặt lại mật khẩu");
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Account Settings Bento Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        {/* CARD 1: Thông tin đăng nhập */}
        <div className="bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-2xl p-6 shadow-xs flex flex-col justify-between transition-colors">
          <div>
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 dark:border-[var(--border-card)]">
              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200/60 dark:border-blue-800/40">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Thông tin Tài khoản Đăng nhập
              </h3>
            </div>

            <div className="space-y-4 mt-5">
              {/* Tên tài khoản */}
              <div>
                <label htmlFor={fieldId + "-username"} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  <span>Tên tài khoản</span>
                </label>
                <input
                  id={fieldId + "-username"}
                  type="text"
                  value={username}
                  readOnly
                  disabled
                  className="w-full px-3.5 py-2.5 bg-slate-100/80 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl text-xs font-mono font-bold text-slate-800 dark:text-slate-200 cursor-not-allowed select-all"
                />
              </div>

              {/* Mật khẩu */}
              <div>
                <label htmlFor={fieldId + "-password"} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                  <span>Mật khẩu</span>
                </label>
                <input
                  id={fieldId + "-password"}
                  type="password"
                  value="••••••••••••"
                  readOnly
                  disabled
                  className="w-full px-3.5 py-2.5 bg-slate-100/80 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl text-sm font-mono tracking-widest text-slate-500 dark:text-slate-400 cursor-not-allowed select-none"
                />
              </div>
            </div>
          </div>

          {/* Nút đặt lại mật khẩu */}
          <div className="pt-6 mt-6 border-t border-slate-100 dark:border-[var(--border-card)]">
            <button
              type="button"
              onClick={() => setIsConfirmModalOpen(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-sm shadow-blue-600/25 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>Đặt lại mật khẩu</span>
            </button>
          </div>
        </div>

        {/* CARD 2: Trạng thái & Quyền hoạt động */}
        <div className="bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-2xl p-6 shadow-xs flex flex-col justify-between transition-colors">
          <div>
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 dark:border-[var(--border-card)]">
              <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/40">
                <Power className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Trạng thái Hoạt động
              </h3>
            </div>

            <div className="mt-6 p-4 rounded-xl bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200/80 dark:border-[var(--border-card)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Trạng thái tài khoản
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {isActive
                      ? 'Tài khoản đang Hoạt động bình thường'
                      : 'Tài khoản đang bị Tạm ngưng hoạt động'}
                  </p>
                </div>

                <button type="button" className={`sf-button ${isActive ? 'danger' : 'primary'}`} onClick={handleToggleStatus}>
                  {isActive ? 'Tạm ngưng' : 'Kích hoạt'}
                </button>
              </div>

              {/* Status Indicator Pill */}
              <div className="flex items-center gap-2 pt-3 border-t border-slate-200/60 dark:border-[var(--border-card)]">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Hiện tại:</span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono border ${isActive
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/50'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800/50'
                    }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                  {isActive ? 'Hoạt động' : 'Tạm ngưng'}
                </span>
              </div>
            </div>

            {/* Thông tin giải thích */}
            <div className="mt-4 space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  <b>Hoạt động:</b> Nhân viên được phép đăng nhập, chấm công và nhận lịch làm việc.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                <span>
                  <b>Tạm ngưng:</b> Ngắt toàn bộ phiên đăng nhập, khóa quyền đăng nhập vào hệ thống và từ chối xác thực tại cổng kiểm soát.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL XÁC NHẬN ĐẶT LẠI MẬT KHẨU */}
      <ConfirmAction {...dialog} />
      <Modal
        isOpen={isConfirmModalOpen}
        onClose={() => !isResetting && setIsConfirmModalOpen(false)}
        title="Xác nhận đặt lại mật khẩu?"
        maxWidth="md"
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200/60 dark:border-blue-800/40 shrink-0 flex items-center justify-center">
            <KeyRound className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Hệ thống sẽ tạo mật khẩu ngẫu nhiên mới và gửi thông báo tới email của nhân viên.
          </p>
        </div>

        <div className="p-3.5 bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl text-xs space-y-2">
          <div className="flex justify-between text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">Nhân viên:</span>
            <span className="font-semibold">{currentEmp.full_name} ({currentEmp.employee_id})</span>
          </div>
          <div className="flex justify-between text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">Tài khoản:</span>
            <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">{username}</span>
          </div>
          <div className="flex justify-between text-slate-700 dark:text-slate-300">
            <span className="text-slate-500 dark:text-slate-400">Gửi về email:</span>
            <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[200px]" title={currentEmp.email}>
              {currentEmp.email || '(Chưa có email)'}
            </span>
          </div>
        </div>

        {!currentEmp.email && (
          <div role="alert" className="mt-3 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <span>Nhân viên chưa có địa chỉ email. Vui lòng cập nhật email trước!</span>
          </div>
        )}

        {needsPasswordAuth && (
          <div className="mt-4">
            <PasswordReauthentication
              onComplete={() => {
                setNeedsPasswordAuth(false);
                void handleResetPassword();
              }}
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-slate-100 dark:border-[var(--border-card)]">
          <button
            type="button"
            disabled={isResetting}
            onClick={() => { setNeedsPasswordAuth(false); setIsConfirmModalOpen(false); }}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            Hủy bỏ
          </button>
          <ActionButton
            busyLabel="Đang đặt lại…"
            type="button"
            disabled={isResetting || !currentEmp.email}
            onClick={handleResetPassword}
            className={`px-4 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-2 transition-all cursor-pointer ${isResetting || !currentEmp.email
              ? 'bg-blue-400 cursor-not-allowed'
              : 'bg-blue-600 hover:bg-blue-700 shadow-sm shadow-blue-600/25'
              }`}
          >
            {isResetting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Đang xử lý...</span>
              </>
            ) : (
              <span>Xác nhận đặt lại</span>
            )}
          </ActionButton>
        </div>
      </Modal>
    </div>
  );
};
