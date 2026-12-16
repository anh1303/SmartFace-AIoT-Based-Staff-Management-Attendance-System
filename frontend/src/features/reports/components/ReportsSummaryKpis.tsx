import { KpiCard } from '@/components/common/data-display/KpiCard';
import React from 'react';
import {
  Building2,
  Users,
  CalendarCheck,
  Clock,
  AlertTriangle,
  UserX,
  CheckCircle2,
  Banknote,
} from 'lucide-react';

export interface ReportsSummaryKpisData {
  departmentCount: number;
  employeeCount: number;
  totalShiftsCount: number;
  totalOvertimeHours: number;
  totalLateEarlyHours: number;
  unexcusedAbsenceCount: number;
  onTimePunches: number;
  totalPunches: number;
  onTimeRate: number;
  totalSalary: number;
  selectedPeriod: string;
}

interface ReportsSummaryKpisProps {
  data: ReportsSummaryKpisData;
  hideDepartments?: boolean;
}

export const ReportsSummaryKpis: React.FC<ReportsSummaryKpisProps> = ({ data, hideDepartments = false }) => {
  const kpis = [
    {
      id: 'departments',
      title: 'Phòng ban',
      value: data.departmentCount,
      unit: '',
      icon: Building2,
    },
    {
      id: 'employees',
      title: 'Nhân viên',
      value: data.employeeCount,
      unit: '',
      icon: Users,
    },
    {
      id: 'shifts',
      title: 'Tổng số ca',
      value: data.totalShiftsCount.toLocaleString('vi-VN'),
      unit: 'ca',
      icon: CalendarCheck,
    },
    {
      id: 'overtime',
      title: 'Tăng ca',
      value: data.totalOvertimeHours.toFixed(1),
      unit: 'giờ',
      icon: Clock,
    },
    {
      id: 'late-early',
      title: 'Đi muộn / Về sớm',
      value: data.totalLateEarlyHours.toFixed(1),
      unit: 'giờ',
      icon: AlertTriangle,
    },
    {
      id: 'absent',
      title: 'Nghỉ làm không lý do',
      value: data.unexcusedAbsenceCount,
      unit: 'ca',
      icon: UserX,
    },
    {
      id: 'ontime-rate',
      title: 'Tỉ lệ đúng giờ',
      value: data.totalPunches > 0 ? `${data.onTimeRate.toFixed(1)}%` : '—',
      unit: '',
      icon: CheckCircle2,
    },
    {
      id: 'salary',
      title: 'Tổng lương',
      value: data.totalSalary >= 1000000000
        ? `${(data.totalSalary / 1000000000).toFixed(2)} tỷ`
        : data.totalSalary >= 1000000
          ? `${(data.totalSalary / 1000000).toFixed(1)} tr`
          : `${data.totalSalary.toLocaleString('vi-VN')} ₫`,
      fullValue: `${data.totalSalary.toLocaleString('vi-VN')} ₫`,
      unit: '',
      icon: Banknote,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
      {kpis.filter(kpi => !hideDepartments || kpi.id !== 'departments').map(({ id, title, value, unit, icon: Icon, fullValue }) => (
        <KpiCard key={id} label={title} icon={<Icon size={16} />} value={value} detail={unit} fullValue={fullValue} />
      ))}
    </div>
  );
};
