import { KpiCard } from '@/components/common/data-display/KpiCard';
import React from 'react';
import { Sparkles, AlertCircle, Lock, Unlock } from 'lucide-react';
import type { BonusPenaltyPolicy, PayrollRecord } from '../../types';
import { useAuth } from '@/features/auth';
import { formatPayrollRateLabel } from '../../utils/payrollUtils';

interface PayrollSummaryCardsProps {
  bonusPenalty: BonusPenaltyPolicy | null;
  isFinalized: boolean;
  allPeriodRecords: PayrollRecord[];
  totalExpense: number;
  onOpenPolicyModal: () => void;
}

export const PayrollSummaryCards: React.FC<PayrollSummaryCardsProps> = ({
  bonusPenalty,
  isFinalized,
  allPeriodRecords,
  totalExpense,
  onOpenPolicyModal,
}) => {
  const { role } = useAuth();
  const isAdmin = role === 'admin';

  const policyAction = isAdmin ? (
    <button type="button" onClick={onOpenPolicyModal} className="min-h-6 text-xs font-medium text-[var(--info-text)] hover:underline">Thay đổi</button>
  ) : <span className="sf-badge" title="Chỉ quản trị viên mới có quyền cấu hình">Admin</span>;
  const effective = bonusPenalty?.effective_period ? `Áp dụng từ ${bonusPenalty.effective_period}` : undefined;
  const rate = (value: number | undefined | null) => value == null ? 'Chưa có cấu hình' : formatPayrollRateLabel(Number(value));

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard label="Hệ số thưởng OT" icon={<Sparkles size={16} />} value={rate(bonusPenalty?.overtime_rate)} action={policyAction} detail={effective} />
      <KpiCard label="Hệ số phạt trễ / sớm" icon={<AlertCircle size={16} />} value={rate(bonusPenalty?.late_early_penalty)} action={policyAction} detail={effective} />
      <KpiCard label="Hệ số phạt nghỉ làm không lý do" icon={<AlertCircle size={16} />} value={rate(bonusPenalty?.absence_penalty_rate)} action={policyAction} detail={effective} />
      <KpiCard label="Trạng thái kỳ lương" icon={isFinalized ? <Lock size={16} /> : <Unlock size={16} />}
        value={isFinalized ? 'Đã niêm phong' : 'Đang soạn thảo'}
        detail={`${new Set(allPeriodRecords.map(record => record.employee_id)).size} nhân viên · Tổng lương ${totalExpense.toLocaleString('vi-VN')} ₫`}
      />
    </div>
  );
};
