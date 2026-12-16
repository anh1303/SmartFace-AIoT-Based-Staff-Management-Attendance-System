import React, { useMemo, useState, useId } from 'react';
import { Clock } from 'lucide-react';
import {
  AttendanceDayDetails,
  AttendanceLogFilterSelect,
  type AttendanceLogFilter,
  useAttendance,
  useAttendancePairs,
  useAttendanceSummaries,
} from '@/features/attendances';
import { AdjustmentReviewPanel } from '@/features/payrolls';
import type { AttendanceRecord } from '@/features/attendances';
import type { Employee } from '@/features/employees';
import { useShiftContext } from '@/features/schedules';
import { useEmployeeContext } from '@/features/employees';
import { FilterSelect } from '../../components/common/filters/FilterSelect';

interface EmployeeAttendanceTabProps {
  expandedAdjustments?: boolean;
  currentEmp?: Employee;
  startDate: string;
  endDate: string;
  setStartDate: (d: string) => void;
  setEndDate: (d: string) => void;
  quickPreset: 'today' | 'month' | 'all' | 'custom';
  setQuickRange: (preset: 'today' | 'month' | 'all') => void;
  setQuickPreset: (p: 'today' | 'month' | 'all' | 'custom') => void;
  attendanceTypeFilter: string;
  setAttendanceTypeFilter: (t: string) => void;
  attendanceStatusFilter: string;
  setAttendanceStatusFilter: (s: string) => void;
  employeeAttendanceLogs: AttendanceRecord[];
}

export const EmployeeAttendanceTab: React.FC<EmployeeAttendanceTabProps> = ({
  expandedAdjustments = false,
  currentEmp,
  startDate,
  endDate,
  setStartDate,
  setEndDate,
  quickPreset,
  setQuickRange,
  setQuickPreset,
  attendanceTypeFilter,
  setAttendanceTypeFilter,
  attendanceStatusFilter,
  setAttendanceStatusFilter,
  employeeAttendanceLogs: _employeeAttendanceLogs,
}) => {
  const { workShifts } = useShiftContext();
  const { employees } = useEmployeeContext({ loadData: !currentEmp });
  const fieldId = useId();
  const [logFilter, setLogFilter] = useState<AttendanceLogFilter>('ALL');
  const logsQuery = useAttendance({
    employeeId: currentEmp?.employee_id,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    fetchAllPages: true,
  });
  const attendance = logsQuery.attendance;

  const targetEmployees = useMemo(() => {
    if (currentEmp) return [currentEmp];
    return employees;
  }, [currentEmp, employees]);

  const summaryStart = startDate ? new Date(+new Date(`${startDate}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : undefined;
  const summaryEnd = endDate ? new Date(+new Date(`${endDate}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) : undefined;
  const summariesQuery = useAttendanceSummaries(summaryStart, summaryEnd, currentEmp?.employee_id);
  const { customOvertimeMap, customLateEarlyMap, workingHoursMap, summaryMap } = summariesQuery;

  const employeePairs = useAttendancePairs(
    targetEmployees,
    workShifts,
    attendance,
    startDate,
    endDate,
    '',
    attendanceStatusFilter,
    customOvertimeMap,
    customLateEarlyMap,
    'ALL',
    'ALL',
    workingHoursMap,
    summaryMap,
  );

  const recordedPairs = useMemo(() => {
    return employeePairs
      .filter(item => {
        const hasAttendance = item.rawEvents.length > 0;
        if (!hasAttendance) return false;

        if (attendanceTypeFilter === 'CHECK_IN' && !item.rawEvents.some(e => e.type === 'CHECK_IN')) return false;
        if (attendanceTypeFilter === 'CHECK_OUT' && !item.rawEvents.some(e => e.type === 'CHECK_OUT')) return false;

        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [employeePairs, attendanceTypeFilter]);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl p-6 shadow-xs space-y-4 transition-colors">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-heading flex items-center gap-2">
              <Clock className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              Nhật Ký Chấm Công
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setQuickRange('today')}
              className={`px-2.5 py-1 rounded-xl text-xs font-mono transition-colors cursor-pointer ${
                quickPreset === 'today'
                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-700/50 font-semibold'
                  : 'bg-slate-100 dark:bg-[var(--bg-page)] hover:bg-slate-200 dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[var(--border-card)]'
              }`}
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => setQuickRange('month')}
              className={`px-2.5 py-1 rounded-xl text-xs font-mono transition-colors cursor-pointer ${
                quickPreset === 'month'
                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-700/50 font-semibold'
                  : 'bg-slate-100 dark:bg-[var(--bg-page)] hover:bg-slate-200 dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[var(--border-card)]'
              }`}
            >
              Tháng này
            </button>
            <button
              type="button"
              onClick={() => setQuickRange('all')}
              className={`px-2.5 py-1 rounded-xl text-xs font-mono transition-colors cursor-pointer ${
                quickPreset === 'all'
                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-700/50 font-semibold'
                  : 'bg-slate-100 dark:bg-[var(--bg-page)] hover:bg-slate-200 dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[var(--border-card)]'
              }`}
            >
              Tất cả
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-[var(--border-card)]">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${fieldId}-start`} className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Từ ngày
            </label>
            <div className="relative">
              <input
                id={`${fieldId}-start`}
                type="date"
                value={startDate}
                onChange={e => {
                  setStartDate(e.target.value);
                  setQuickPreset('custom');
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${fieldId}-end`} className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Đến ngày
            </label>
            <div className="relative">
              <input
                id={`${fieldId}-end`}
                type="date"
                value={endDate}
                onChange={e => {
                  setEndDate(e.target.value);
                  setQuickPreset('custom');
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
          </div>

          <FilterSelect
            label="Sự kiện:"
            value={attendanceTypeFilter}
            onChange={setAttendanceTypeFilter}
            allLabel="Tất cả sự kiện"
            widthClass="w-[180px]"
            options={[
              { value: 'CHECK_IN', label: 'Vào ca' },
              { value: 'CHECK_OUT', label: 'Hết ca' },
            ]}
          />

          <FilterSelect
            label="Trạng thái:"
            value={attendanceStatusFilter}
            onChange={setAttendanceStatusFilter}
            allLabel="Tất cả trạng thái"
            widthClass="w-[180px]"
            options={[
              { value: 'ON_TIME', label: 'Đúng giờ' },
              { value: 'LATE', label: 'Đi muộn' },
              { value: 'EARLY_LEAVE', label: 'Về sớm' },
            ]}
          />
        </div>
      </div>

      {currentEmp && (
        <details open={expandedAdjustments} className="sf-panel p-4">
          <summary className="text-lg font-semibold">Các khoản thưởng phạt trong kỳ</summary>
          <div className="mt-5">
            <AdjustmentReviewPanel period="ALL" startDate={startDate} endDate={endDate} employeeId={currentEmp.employee_id} workShifts={workShifts} />
          </div>
        </details>
      )}
      <section className="space-y-3">
        <h3 className="font-bold text-slate-900 dark:text-white">Chi tiết các lượt vào / ra theo ngày</h3>
        <AttendanceLogFilterSelect value={logFilter} onChange={setLogFilter} />
        {(logsQuery.isLoading || summariesQuery.isLoading) && <p role="status">Đang tải lịch sử và kết quả công…</p>}
        {(logsQuery.isError || summariesQuery.isError) && (
          <p role="alert" className="text-rose-600 dark:text-rose-400">
            Không tải đủ dữ liệu chấm công.{' '}
            <button
              type="button"
              onClick={() => {
                logsQuery.refetchAttendance();
                summariesQuery.refetch();
              }}
            >
              Thử lại
            </button>
          </p>
        )}
        {recordedPairs.length === 0 && !logsQuery.isLoading && <p className="text-sm text-slate-500">Không có lượt ghi nhận trong khoảng đã chọn.</p>}
        {recordedPairs.map((item, index) => (
          <details open={index === 0} key={`${item.employee.employee_id}-${item.date}`} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[var(--bg-card)] p-4">
            <summary className="cursor-pointer font-semibold text-slate-900 dark:text-white">
              <span className="inline-flex flex-wrap items-center justify-between gap-3 w-[95%]">
                <span>
                  {item.date}
                  <span className="sf-secondary block">
                    {item.shift.name} · {item.shift.timeRange}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-slate-500 font-normal">{item.rawEvents.length} lượt quét</span>
                  <span className="sf-badge blue">{item.workingHours} giờ công</span>
                  {item.needsReview && <span className="sf-badge warning">Cần xác minh</span>}
                </span>
              </span>
            </summary>
            <div className="mt-4">
              <AttendanceDayDetails item={item} filter={logFilter} showFilter={false} />
            </div>
          </details>
        ))}
      </section>
    </div>
  );
};
