import React from 'react';
import { Printer } from 'lucide-react';
import { Modal } from '../../../components/common/overlays/Modal';
import type { PayrollRecord } from '@/features/payrolls';
import type { Employee } from '@/features/employees';
import { PayslipBreakdown } from '@/features/payrolls';

interface EmployeePayslipModalProps {
  payslip: PayrollRecord | null;
  onClose: () => void;
  currentEmp: Employee;
  hourlyRate: number;
  otRate: number;
  penaltyRate: number;
}

export const EmployeePayslipModal: React.FC<EmployeePayslipModalProps> = ({
  payslip,
  onClose,
  currentEmp,
  otRate,
  penaltyRate,
}) => {
  if (!payslip) return null;

  return (
    <Modal
      isOpen={Boolean(payslip)}
      onClose={onClose}
      title={`Phiếu Lương Chi Tiết - Kỳ ${payslip.period || payslip.payroll_period}`}
      subtitle="Đối chiếu thu nhập, phụ cấp và các khoản đã duyệt."
      maxWidth="2xl"
    >
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200/80 dark:border-[var(--border-card)] flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-slate-900 dark:text-white">
              {currentEmp.full_name} ({currentEmp.employee_id})
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {currentEmp.department} • {currentEmp.position}
            </p>
          </div>
          <span
            className={`text-xs font-mono px-3 py-1 rounded-lg border font-medium ${
              payslip.status === 'PAID'
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/50'
                : payslip.status === 'FINALIZED'
                ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/50'
                : payslip.status === 'CONFIRMED'
                ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/50'
                : 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/50'
            }`}
          >
            {payslip.status === 'PAID'
              ? 'ĐÃ THANH TOÁN'
              : payslip.status === 'FINALIZED'
              ? 'ĐÃ CHỐT'
              : payslip.status === 'CONFIRMED'
              ? 'ĐÃ XÁC NHẬN'
              : 'CHỜ DUYỆT'}
          </span>
        </div>

        <PayslipBreakdown record={payslip} otRate={otRate} penaltyRate={penaltyRate} />

        <div className="pt-2 flex justify-end gap-2 border-t border-slate-100 dark:border-[var(--border-card)]">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-xl text-xs bg-slate-100 hover:bg-slate-200 dark:bg-[var(--bg-page)] dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[var(--border-card)] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>In phiếu lương</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-colors shadow-sm shadow-blue-600/20 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </Modal>
  );
};
