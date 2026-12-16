import { KpiCard } from '@/components/common/data-display/KpiCard';
import React from 'react';
import { Users, LogIn, Briefcase, LogOut } from 'lucide-react';
import type { DashboardKpis } from '../api/dashboardApi';

interface DashboardSummaryKpisProps {
  kpis: DashboardKpis;
}

export const DashboardSummaryKpis: React.FC<DashboardSummaryKpisProps> = ({ kpis }) => {
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <KpiCard label="Nhân viên làm việc hôm nay" icon={<Users size={16} />} value={kpis.workingEmployeesCount} detail={`/ ${kpis.totalEmployees} nhân viên`} />
      <KpiCard label="Đã check-in" icon={<LogIn size={16} />} value={kpis.checkInCount} detail="lượt check-in" />
      <KpiCard label="Đang làm việc" icon={<Briefcase size={16} />} value={kpis.currentlyWorkingCount} detail="người tại văn phòng" />
      <KpiCard label="Đã check-out" icon={<LogOut size={16} />} value={kpis.checkOutCount} detail="lượt check-out" />
    </div>
  );
};
