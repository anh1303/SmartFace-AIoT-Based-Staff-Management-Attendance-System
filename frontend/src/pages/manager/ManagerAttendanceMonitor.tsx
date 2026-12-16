import { parseDateFilter, useUrlFilters } from '@/hooks/useUrlFilters';
import { ContentSkeleton } from '@/components/common/feedback/ContentSkeleton';
import { ConfirmAction, useConfirmation } from '@/components/common/overlays/ConfirmAction';
import React, { useState } from 'react';
import { confidenceColor } from '@/features/attendances';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '@/features/auth';
import { useShifts } from '@/features/schedules';
import { useEmployeeContext } from '@/features/employees';
import { getTodayVNString } from '../../utils/dateUtils';
import { config } from '../../config';
import { useDepartmentPositions } from '@/features/employees';
import {
  AttendanceHeader,
  AttendanceFilters,
  DeviceStatusCards,
  AttendanceTable,
  AttendanceEditModal,
  WebRTCPlayer,
  LiveEventFeed,
  useDevices,
  useAttendanceSummaries,
  useAttendanceLocks,
  useAttendanceSocket,
  useAttendancePairs,
  AttendancePairItem,
  EditingItemState,
  exportAttendanceToCSV,
  useRawLogsPagination,
} from '@/features/attendances';
import type { AttendanceRecord } from '@/features/attendances';
import { TableSortIndicator } from '../../components/common/data-display/Table';
import { useTableSort, compareEmployeeNames } from '../../hooks/useTableSort';
import { ChevronLeft, ChevronRight, RefreshCw, FileText } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { fetchAttendanceApi } from '@/features/attendances';

export const ManagerAttendanceMonitor: React.FC = () => {
  const employeeState = useEmployeeContext();
  const { employees } = employeeState;
  const { showToast } = useToast();
  const { role, currentUser, isInitializing } = useAuth();
  const isManager = role === 'manager';
  const managerDept = currentUser?.department;

  const { params: searchParams, update } = useUrlFilters();
  const linkedDate = parseDateFilter(searchParams.get('date')) || getTodayVNString();
  const readDate = (key: string) => searchParams.get(key) === '' ? '' : parseDateFilter(searchParams.get(key)) || linkedDate;
  const startDate = readDate('start');
  const endDate = readDate('end');
  const setDateRange = (start: string, end: string) => update({ start, end, date: null }, false);
  const searchTerm = searchParams.get('search') || searchParams.get('employeeId') || '';
  const setSearchTerm = (value: string) => update({ search: value || null, employeeId: null });

  const adjacentDate = (date: string, days: number) => {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  };
  const validRange = Boolean(startDate && endDate) && startDate <= endDate;
  const rangeStart = validRange ? adjacentDate(startDate, -1) : undefined;
  const rangeEnd = validRange ? adjacentDate(endDate, 1) : undefined;

  const shiftState = useShifts(
    Boolean(currentUser) && !isInitializing && validRange,
    rangeStart && rangeEnd ? { startDate: rangeStart, endDate: rangeEnd } : undefined,
  );
  const { workShifts } = shiftState;

  const attendanceQuery = useQuery({
    queryKey: ['attendance', { startDate, endDate, fetchAllPages: true }],
    queryFn: () => fetchAttendanceApi({ startDate: rangeStart, endDate: rangeEnd, fetchAllPages: true }),
    enabled: Boolean(currentUser) && validRange,
  });
  const attendance = attendanceQuery.data || [];

  const todayStr = getTodayVNString();
  const includesToday = validRange && startDate <= todayStr && todayStr <= endDate;
  const { liveEvents, isLoadingEvents, eventsError, refetchEvents } = useAttendanceSocket({
    showToast,
    externalTodayLogs: includesToday ? attendanceQuery : undefined,
  });
  const departmentFilter = (isManager && managerDept) || searchParams.get('department') || 'ALL';
  const positionFilter = searchParams.get('position') || 'ALL';
  const setDepartmentFilter = (department: string) => update({ department: department === 'ALL' ? null : department, position: null });
  const setPositionFilter = (position: string) => update({ position: position === 'ALL' ? null : position });
  const statusFilter = searchParams.get('status') || 'ALL';
  const setStatusFilter = (value: string) => update({ status: value === 'ALL' ? null : value });

  const { departmentOptions, positionOptions } = useDepartmentPositions({
    employees,
    isManager,
    managerDept,
    departmentFilter,
  });

  const showHardware = role === 'admin' && config.iotHardwareEnabled;
  const { devices, isError: isDevicesError } = useDevices(showHardware);
  const { isDateLocked, toggleLockAsync, isLoading: locksLoading, isError: locksError, refetch: refetchLocks } = useAttendanceLocks();
  // useAttendanceSummaries lấy đúng khoảng ngày đang xem [startDate, endDate]
  const { customOvertimeMap, customLateEarlyMap, workingHoursMap, summaryMap, adjustAttendance, unlockEmployeeAttendance, refetch: refetchSummaries, isLoading: summariesLoading, isError: summariesError } = useAttendanceSummaries(startDate, endDate);

  const getDatesInRange = (startStr: string, endStr: string): string[] => {
    const dates: string[] = [];
    const curr = new Date(`${startStr}T00:00:00Z`);
    const end = new Date(`${endStr}T00:00:00Z`);
    while (curr <= end) {
      dates.push(curr.toISOString().slice(0, 10));
      curr.setUTCDate(curr.getUTCDate() + 1);
    }
    return dates;
  };

  const datesInRange = getDatesInRange(startDate, endDate);
  const isCurrentDateLocked = datesInRange.length > 0 && datesInRange.every(d => isDateLocked(d));
  const previewReady = !shiftState.isLoading && !shiftState.isError
    && !employeeState.isLoading && !employeeState.isError
    && !attendanceQuery.isLoading && !attendanceQuery.isError
    && !summariesLoading && !summariesError;
  const lockDataReady = validRange && !locksLoading && !locksError && (isCurrentDateLocked || previewReady);
  const today = getTodayVNString();
  const todayRequiresShift = datesInRange.includes(today) && !isCurrentDateLocked;
  const canLock = lockDataReady && (!todayRequiresShift || workShifts.some(shift => shift.date === today && shift.shift_type !== 'OFF'));
  const canExport = isCurrentDateLocked && !locksLoading && !locksError && previewReady;

  // useAttendancePairs tiêu thụ giờ, cặp và cờ rà soát từ backend summary
  const employeePairs = useAttendancePairs(
    employees,
    workShifts,
    attendance,
    startDate,
    endDate,
    searchTerm,
    statusFilter,
    customOvertimeMap,
    customLateEarlyMap,
    departmentFilter,
    positionFilter,
    workingHoursMap,
    summaryMap
  );

  // Danh sách toàn hệ thống (không lọc) để tính chính xác cảnh báo chốt ca cho toàn bộ nhân sự
  const allEmployeePairs = useAttendancePairs(
    employees,
    workShifts,
    attendance,
    startDate,
    endDate,
    '',
    'ALL',
    customOvertimeMap,
    customLateEarlyMap,
    'ALL',
    'ALL',
    workingHoursMap,
    summaryMap
  );

  // Edit Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<EditingItemState | null>(null);

  const handleOpenEditModal = (item: AttendancePairItem) => {
    // Cho phép mở modal nếu nhân viên có ca làm việc (!isUnassigned), hoặc có chấm công, hoặc là ngày OFF, hoặc đã có OT
    const hasWorkShift = !item.isUnassigned;
    const hasScanData = item.hasCheckedIn || item.hasCheckedOut || item.rawEvents.length > 0;
    if (!hasWorkShift && !hasScanData && !item.isOffDay && item.currentOTSec === 0) {
      showToast('Không có dữ liệu ca hoặc chấm công để điều chỉnh', 'error', "Không thể cập nhật chấm công");
      return;
    }
    setEditingItem({
      employee: item.employee,
      shiftName: item.shift.name,
      shiftTimeRange: item.shift.timeRange,
      start_time: item.shift.start_time,
      end_time: item.shift.end_time,
      inTime: item.events[0]?.time || '--:--:--',
      outTime: item.events[1]?.time || '--:--:--',
      initialOTSec: item.initialOTSec,
      currentOTSec: item.currentOTSec,
      initialLateEarlySec: item.initialLateEarlySec,
      currentLateEarlySec: item.currentLateEarlySec,
      date: item.date,
      isOffDay: item.isOffDay || item.isUnassigned,
      rawWorkSeconds: item.rawWorkSeconds,
    });
    setIsEditModalOpen(true);
  };

  const { requestConfirmation, dialog } = useConfirmation();

  const handleToggleLock = async () => {
    if (role !== 'admin' || !startDate || !canLock) return;
    const targetLockState = !isCurrentDateLocked;
    const dates = getDatesInRange(startDate, endDate);

    const range = dates.length === 1 ? `ngày ${startDate}` : `${dates.length} ngày (từ ${startDate} đến ${endDate})`;
    const affected = targetLockState ? allEmployeePairs.filter(item => {
      if (item.isOffDay || item.isUnassigned) return false;
      const missingPunch = item.hasCheckedIn !== item.hasCheckedOut;
      const reviewReasons = ['MISSING_CHECK_OUT', 'NO_VALID_PAIR', 'INVALID_PAIR', 'FLAGGED_EVENT', 'UNPAIRED_CHECK_OUT', 'UNDER_MINIMUM_SHIFT', 'UNDER_HALF_SHIFT'];
      return missingPunch || (item.needsReview && item.reviewReason?.split(',').some(reason => reviewReasons.includes(reason)));
    }) : [];
    const examples = affected.slice(0, 5).map(item =>
      `• ${item.employee.full_name} (${item.employee.employee_id}) · ${item.date} · ${item.shift.name}`
    ).join('\n');
    const extra = affected.length > 5 ? `\nVà ${affected.length - 5} ca khác.` : '';
    const warning = affected.length ? `\n\n${affected.length} ca thiếu lượt hoặc lỗi chấm công sẽ bị tính đi trễ/về sớm toàn ca, không tính công.\n\n${examples}${extra}` : '';
    const label = targetLockState ? 'Chốt ca' : 'Mở khóa';
    requestConfirmation({
      title: `${label} toàn hệ thống`,
      label,
      danger: targetLockState,
      description: `Phạm vi ${range}, áp dụng cho tất cả nhân viên, kể cả những người ngoài bộ lọc hiện tại.${warning}`,
      run: () => updateLockedDates(dates, targetLockState),
    });
  };

  const updateLockedDates = async (dates: string[], targetLockState: boolean) => {
    const completedDates: string[] = [];
    try {
      for (const d of dates) {
        await toggleLockAsync(d, targetLockState);
        completedDates.push(d);
      }
      refetchSummaries();
    } catch (err: any) {
      const message = `Đã xử lý ${completedDates.length}/${dates.length} ngày. ${err.message || 'Chưa cập nhật được ngày tiếp theo.'} Vui lòng kiểm tra trạng thái trước khi thử lại.`;
      showToast(message, 'error', "Không thể cập nhật trạng thái ngày công");
      refetchSummaries();
    }
  };

  const handleExportCSV = (format: 'excel' | 'pdf') => {
    if (!canExport) {
      showToast('Chỉ xuất sau khi đã chốt ca và dữ liệu sẵn sàng', 'error', "Không thể xuất báo cáo");
      return;
    }
    const dateLabel = startDate === endDate ? startDate : `${startDate}_den_${endDate}`;
    return exportAttendanceToCSV(employeePairs, dateLabel, showToast, format);
  };

  const handleSaveAdjustments = async (payload: {
    employeeId: string;
    date: string;
    late_early: number;
    overtime: number;
    reason: string;
  }) => {
    // Đợi API thành công rồi mới báo thành công; nếu lỗi sẽ ném ra để Modal giữ form
    await adjustAttendance(payload);
    const employee = employees.find(e => e.employee_id === payload.employeeId || e.id === payload.employeeId);
    showToast(`Đã điều chỉnh ngày công ${payload.date.split('-').reverse().join('/')} của ${employee?.full_name || payload.employeeId} (${payload.employeeId}): tăng ca ${payload.overtime} giờ, trễ/về sớm ${payload.late_early} giờ. Lý do: ${payload.reason}`, 'success', 'Điều chỉnh chấm công thành công');
  };

  const handleUnlockEmployee = (item: AttendancePairItem) => {
    requestConfirmation({
      title: 'Mở khóa ngày công',
      label: 'Mở khóa',
      description: `Mở khóa ngày công ${item.date} của ${item.employee.full_name} để xét duyệt lại.`,
      run: async () => {
        await unlockEmployeeAttendance({ employeeId: item.employee.employee_id, date: item.date });
        refetchSummaries();
      },
    });
  };

  // PHÂN TRANG RAW LOGS: Xem lịch sử quẹt thẻ toàn hệ thống không bị giới hạn ở 5000 bản ghi
  const { sortProps: rawLogSortProps } = useTableSort<AttendanceRecord, 'name'>([], {
    name: (a, b) => compareEmployeeNames(a.employee_name || a.employee_id, b.employee_name || b.employee_id),
  });
  const {
    showRawLogs,
    setShowRawLogs,
    rawLogPage,
    rawLogsData,
    hasMoreRawLogs,
    isLoadingRawLogs,
    loadRawLogsPage,
  } = useRawLogsPagination({
    startDate,
    endDate,
    pageSize: 50,
    employeeNameSort: rawLogSortProps('name')['aria-sort'],
    showToast,
  });

  return (
    <div className="space-y-6">
      <AttendanceHeader
        startDate={startDate}
        endDate={endDate}
        isCurrentDateLocked={isCurrentDateLocked}
        onToggleLock={handleToggleLock}
        onExportCSV={handleExportCSV}
        canLock={canLock}
        canExport={canExport}
      />

      {(locksError || shiftState.isError || employeeState.isError || attendanceQuery.isError || summariesError) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          <span>Không thể tải {[
            locksError && 'trạng thái khóa ngày',
            shiftState.isError && 'lịch làm việc',
            employeeState.isError && 'danh sách nhân viên',
            attendanceQuery.isError && 'lượt quẹt',
            summariesError && 'tổng hợp công',
          ].filter(Boolean).join(', ')}. Vui lòng tải lại dữ liệu để xuất Excel đầy đủ.</span>
          <button type="button" className="underline font-semibold cursor-pointer" onClick={() => {
            if (locksError) refetchLocks();
            if (shiftState.isError) shiftState.refetchShifts();
            if (employeeState.isError) employeeState.refetchEmployees();
            if (attendanceQuery.isError) attendanceQuery.refetch();
            if (summariesError) refetchSummaries();
          }}>Thử tải lại</button>
        </div>
      )}

      {(attendanceQuery.isError || attendanceQuery.isLoading) && (
        <div role="alert" className="p-4 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-semibold">Lưu ý:</span>
            <span>{attendanceQuery.isError ? 'Không thể tải đầy đủ lượt quẹt cho khoảng ngày đã chọn.' : 'Đang tải lượt quẹt cho khoảng ngày đã chọn.'}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowRawLogs(true)}
            className="px-3 py-1 bg-amber-600 text-white hover:bg-amber-700 rounded-lg text-xs font-medium whitespace-nowrap transition-colors"
          >
            Mở nhật ký
          </button>
        </div>
      )}

      {showHardware && <DeviceStatusCards devices={devices} isError={isDevicesError} />}

      {/* AIoT Realtime Gate Camera & Live Events Section */}
      <div className={showHardware ? 'grid grid-cols-1 lg:grid-cols-3 gap-6 items-start' : ''}>
        {showHardware && <div className="lg:col-span-2">
          <WebRTCPlayer
            deviceId="PI4_FRONT_GATE"
            deviceName="Cổng Kiểm Soát — Raspberry Pi 4 Edge AI"
            showToast={showToast}
          />
        </div>}
        <div className="lg:col-span-1 min-w-0">
          <LiveEventFeed
            events={liveEvents}
            isLoading={isLoadingEvents}
            isError={eventsError}
            onRetry={refetchEvents}
          />
        </div>
      </div>

      {/* Bộ lọc chấm công */}
      <AttendanceFilters
        startDate={startDate}
        onDateRangeChange={setDateRange}
        endDate={endDate}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        departmentFilter={departmentFilter}
        setDepartmentFilter={setDepartmentFilter}
        departmentOptions={departmentOptions}
        positionFilter={positionFilter}
        setPositionFilter={setPositionFilter}
        positionOptions={positionOptions}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
      />

      {/* Bảng công tổng hợp chính */}
      {validRange && (attendanceQuery.isLoading || shiftState.isLoading || employeeState.isLoading || summariesLoading) ? <ContentSkeleton label="Đang tải ngày công…" /> : <AttendanceTable
        employeePairs={employeePairs}
        startDate={startDate}
        endDate={endDate}
        onOpenEditModal={handleOpenEditModal}
        onUnlockEmployee={handleUnlockEmployee}
      />}


      {/* Mục phân trang lịch sử Raw Logs (Khắc phục việc dừng âm thầm ở 5.000 bản ghi) */}
      {showRawLogs && (
        <div className="bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl p-6 shadow-sm space-y-4 animate-in fade-in duration-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-[var(--border-card)] pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-blue-600" />
                Lịch Sử Quẹt Thẻ Toàn Hệ Thống (Raw Logs Phân Trang)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Khoảng ngày: <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">{startDate} → {endDate}</span> • Đang xem trang {rawLogPage}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadRawLogsPage(rawLogPage, true)}
                disabled={isLoadingRawLogs}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-[var(--bg-page)] transition-colors cursor-pointer disabled:opacity-50"
                aria-label="Làm mới" title="Làm mới"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingRawLogs ? 'animate-spin' : ''}`} />
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={rawLogPage <= 1 || isLoadingRawLogs}
                  onClick={() => loadRawLogsPage(rawLogPage - 1)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-[var(--bg-page)] hover:bg-slate-200 dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Trang trước</span>
                </button>
                <span className="px-3 py-1 text-xs font-mono font-bold text-blue-600 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 rounded-xl border border-blue-200 dark:border-blue-800">
                  {rawLogPage}
                </span>
                <button
                  type="button"
                  disabled={!hasMoreRawLogs || isLoadingRawLogs}
                  onClick={() => loadRawLogsPage(rawLogPage + 1)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-[var(--bg-page)] hover:bg-slate-200 dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <span>Trang sau</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[var(--border-card)]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[var(--bg-page)] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-[var(--border-card)]">
                <tr>
                  <th className="py-2.5 px-3">Thời gian ghi nhận</th>
                  <th aria-sort={rawLogSortProps('name')['aria-sort']} className="relative py-2.5 px-3"><button type="button" onClick={rawLogSortProps('name').onSort} className="inline-flex w-full items-center justify-center px-3 text-center cursor-pointer focus-visible:outline-blue-500">Nhân viên<TableSortIndicator direction={rawLogSortProps('name')['aria-sort']} /></button></th>
                  <th className="py-2.5 px-3">Loại sự kiện</th>
                  <th className="py-2.5 px-3">Phương thức</th>
                  <th className="py-2.5 px-3">Thiết bị</th>
                  <th className="py-2.5 px-3">Điểm tin cậy</th>
                  <th className="py-2.5 px-3">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[var(--border-card)]">
                {rawLogsData.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-400">
                      {isLoadingRawLogs ? 'Đang nạp dữ liệu từ CSDL...' : 'Không có bản ghi nhật ký nào trong trang này'}
                    </td>
                  </tr>
                ) : (
                  rawLogsData.map((log, idx) => (
                    <tr key={log.attendance_id || idx} className="hover:bg-slate-50/50 dark:hover:bg-[var(--bg-hover)]/30">
                      <td className="py-2.5 px-3 font-mono text-slate-900 dark:text-white font-medium">
                        {log.timestamp}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">
                        {log.employee_name || log.employee_id}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          log.type === 'CHECK_IN'
                            ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400'
                            : 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                        }`}>
                          {log.type === 'CHECK_IN' ? 'Vào ca (CHECK_IN)' : 'Hết ca (CHECK_OUT)'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">{log.method}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">{log.device_id || '--'}</td>
                      <td className={`py-2.5 px-3 font-mono ${confidenceColor(log.verification_score)}`}>
                        {log.verification_score !== undefined && log.verification_score !== null
                          ? `${(log.verification_score * 100).toFixed(0)}%`
                          : '--'}
                      </td>
                      <td className="py-2.5 px-3">{log.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmAction {...dialog} />
      <AttendanceEditModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        editingItem={editingItem}
        onSave={handleSaveAdjustments}
      />
    </div>
  );
};
