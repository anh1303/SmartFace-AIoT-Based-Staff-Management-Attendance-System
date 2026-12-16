import { useTablePagination } from '@/components/common/data-display/TablePagination';
import { ActionButton } from '@/components/common/feedback/ActionFeedback';
import { AttendanceDayDetails } from './AttendanceDayDetails';
import { confidenceColor } from '../../utils/confidence';
import React, { useState } from 'react';
import { useTableSort, compareEmployeeNames } from '../../../../hooks/useTableSort';
import { ScanFace, Fingerprint, Edit, ChevronDown, ChevronUp, Unlock } from 'lucide-react';
import { AttendancePairItem, AttendanceEventItem } from '../../hooks/records/useAttendancePairs';
import {
  TableContainer,
  TableHead,
  TableHeadRow,
  TableHeadCell,
  TableBody,
  TableEmpty,
} from '../../../../components/common';

interface AttendanceTableProps {
  employeePairs: AttendancePairItem[];
  startDate: string;
  endDate: string;
  onOpenEditModal: (item: AttendancePairItem) => void;
  onUnlockEmployee?: (item: AttendancePairItem) => void;
}

export const AttendanceTable: React.FC<AttendanceTableProps> = ({
  employeePairs,
  startDate,
  endDate,
  onOpenEditModal,
  onUnlockEmployee,
}) => {
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const { sortedRows, sortProps } = useTableSort(employeePairs, {
    name: (a, b) => compareEmployeeNames(a.employee.full_name, b.employee.full_name),
  });
  const { visibleRows, pagination } = useTablePagination(sortedRows);

  const toggleExpand = (rowKey: string) => {
    setExpandedRows(prev => ({ ...prev, [rowKey]: !prev[rowKey] }));
  };

  /**
   * Đồng bộ duy nhất 3 trạng thái:
   * 1. Đúng giờ (xanh lá)
   * 2. Đi muộn (đỏ)
   * 3. Về sớm (đỏ)
   * Nếu chưa có lượt quẹt thì hiển thị "--"
   */
  const renderEventStatusBadge = (ev: AttendanceEventItem) => {
    if (!ev.time || ev.time === '--:--:--') {
      return <span className="text-slate-500 font-mono text-xs">--</span>;
    }

    if (ev.status === 'UNRECORDED' || ev.statusText === 'UNRECORDED') {
      return <span className="sf-badge">UNRECORDED</span>;
    }
    if (ev.status === 'LATE' || ev.statusText === 'Đi muộn' || ev.statusText === 'Đi trễ') {
      return <span className="sf-badge error">Đi muộn</span>;
    }
    if (ev.status === 'EARLY_LEAVE' || ev.statusText === 'Về sớm') {
      return <span className="sf-badge error">Về sớm</span>;
    }
    return <span className="sf-badge success">Đúng giờ</span>;
  };

  /**
   * Render phương thức: icon + Face-id hoặc badge UNRECORDED
   */
  const renderMethod = (ev: AttendanceEventItem) => {
    if (ev.methodLabel === 'UNRECORDED' || !ev.time || ev.time === '--:--:--') {
      return (
        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-300 dark:bg-[var(--bg-hover)] dark:text-slate-200 dark:border-slate-700/60 whitespace-nowrap">
          UNRECORDED
        </span>
      );
    }

    return (
      <div className="flex items-center justify-center gap-1.5 text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap">
        {ev.isFace ? (
          <ScanFace className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
        ) : (
          <Fingerprint className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        )}
        <span className="font-semibold">{ev.methodLabel || 'Face-id'}</span>
      </div>
    );
  };

  const renderScore = (score: number | null) => {
    if (score === null || score === undefined) {
      return <span className="text-slate-500 font-mono text-xs">--</span>;
    }
    return (
      <span className={`${confidenceColor(score)} font-mono font-bold text-xs whitespace-nowrap`}>
        {(score * 100).toFixed(0)}%
      </span>
    );
  };

  return (
    <>
    <TableContainer minWidth="960px">
      <TableHead>
        <TableHeadRow>
          <TableHeadCell width="18%" align="center" className="!py-2.5 !px-2" {...sortProps('name')}>NHÂN VIÊN</TableHeadCell>
          <TableHeadCell width="11%" align="center" className="!py-2.5 !px-1.5">CA LÀM VIỆC</TableHeadCell>
          <TableHeadCell width="8%" align="center" className="!py-2.5 !px-1">SỰ KIỆN</TableHeadCell>
          <TableHeadCell width="9%" align="center" className="!py-2.5 !px-1">THỜI GIAN</TableHeadCell>
          <TableHeadCell width="11%" align="center" className="!py-2.5 !px-1.5">PHƯƠNG THỨC</TableHeadCell>
          <TableHeadCell width="8%" align="center" className="!py-2.5 !px-1">ĐỘ TIN CẬY</TableHeadCell>
          <TableHeadCell width="10%" align="center" className="!py-2.5 !px-1">TRẠNG THÁI</TableHeadCell>
          <TableHeadCell width="9%" align="center" className="!py-2.5 !px-1">TRỄ / SỚM</TableHeadCell>
          <TableHeadCell width="9%" align="center" className="!py-2.5 !px-1">TĂNG CA</TableHeadCell>
          <TableHeadCell width="7%" align="center" isLast className="!py-2.5 !px-1">THAO TÁC</TableHeadCell>
        </TableHeadRow>
      </TableHead>
      <TableBody>
        {employeePairs.length === 0 ? (
          <TableEmpty
            colSpan={10}
            message={`Không tìm thấy bản ghi chấm công nào phù hợp ${
              startDate === endDate ? `cho ngày ${startDate}` : `trong khoảng từ ${startDate} đến ${endDate}`
            }`}
          />
        ) : (
          visibleRows.map((item) => {
            const { employee, shift, events, lateEarlyStr, overtimeStr } = item;
            const checkInEv = events[0] || {
              type: 'CHECK_IN',
              label: 'Check in',
              time: '--:--:--',
              isFace: true,
              methodLabel: 'UNRECORDED',
              device_id: '--',
              score: null,
              status: 'UNRECORDED',
              statusText: '--',
            };
            const checkOutEv = events[1] || {
              type: 'CHECK_OUT',
              label: 'Check out',
              time: '--:--:--',
              isFace: true,
              methodLabel: 'UNRECORDED',
              device_id: '--',
              score: null,
              status: 'UNRECORDED',
              statusText: '--',
            };

            const rowKey = `${employee.employee_id}-${item.date}-${shift.name}`;
            const isExpanded = Boolean(expandedRows[rowKey]);
            const eventTypes = new Set(item.rawEvents.map(event => event.type));
            const isAbsent = Boolean(item.isAbsent || item.status === 'ABSENT');
            const missingCode = item.validIntervals.length === 0 && eventTypes.size === 1
              ? eventTypes.has('CHECK_IN') ? 'MISSING_CHECK_OUT' : eventTypes.has('CHECK_OUT') ? 'UNPAIRED_CHECK_OUT' : null
              : null;

            return (
              <React.Fragment key={rowKey}>
                {/* DÒNG 1: Gồm 5 cột gộp (rowSpan=2) và các thông số VÀO CA */}
                <tr className="hover:bg-slate-50/50 dark:hover:bg-[var(--bg-hover)]/40 transition-colors">
                  {/* Cột 1: NHÂN VIÊN (rowSpan=2) */}
                  <td
                    rowSpan={2}
                    className="py-2.5 px-3 align-middle border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0" title={employee.full_name}>
                      {employee.avatar ? (
                        <img
                          src={employee.avatar}
                          alt={employee.full_name}
                          className="w-8 h-8 rounded-full object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-blue-50 dark:bg-blue-900/40 border border-blue-200 dark:border-blue-700/50 flex items-center justify-center font-bold text-blue-600 dark:text-blue-300 shrink-0 text-xs">
                          {employee.full_name.charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-slate-900 dark:text-white truncate text-xs" title={employee.full_name}>
                          {employee.full_name}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate" title={employee.employee_id}>
                          {employee.employee_id}
                        </p>
                        {isAbsent && (
                          <p className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">
                            Nghỉ làm không lý do
                          </p>
                        )}
                        {missingCode && <p className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">{item.reasonLabels?.[missingCode] || 'Chấm công chưa đầy đủ'}</p>}
                        {!missingCode && item.needsReview && item.reviewReason?.split(',').filter(code => code === 'MISSING_CHECK_OUT' || code === 'UNPAIRED_CHECK_OUT').map(code => (
                          <p key={code} className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">{item.reasonLabels?.[code] || 'Chấm công chưa đầy đủ'}</p>
                        ))}
                        {item.rawEvents && item.rawEvents.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleExpand(rowKey)}
                            aria-expanded={isExpanded}
                            className="mt-0.5 min-h-6 text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 flex items-center gap-0.5 cursor-pointer font-sans"
                          >
                            <span>{isExpanded ? 'Ẩn' : `${item.rawEvents.length} lượt · xem chi tiết`}</span>
                            {isExpanded ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Cột 2: CA LÀM VIỆC (rowSpan=2) - Thu hẹp gọn gàng */}
                  <td
                    rowSpan={2}
                    className="py-2.5 px-2 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]"
                  >
                    <div className="space-y-0.5 flex flex-col items-center justify-center">
                      <span
                        className="inline-block px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[var(--info-surface)] text-[var(--info-text)] border border-[var(--info-border)] whitespace-nowrap"
                        title={item.date}
                      >
                        {item.date}
                      </span>
                      <p className="font-bold text-slate-800 dark:text-slate-200 truncate text-xs w-full" title={shift.name}>
                        {shift.name}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate w-full" title={shift.timeRange}>
                        {shift.timeRange}
                      </p>
                    </div>
                  </td>

                  {/* Cột 3: SỰ KIỆN - Check in (Căn giữa, có đường kẻ đáy) */}
                  <td className="py-2.5 px-2 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    <div className="flex items-center justify-center gap-1.5 text-xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0 shadow-[0_0_6px_rgba(56,189,248,0.6)]"></span>
                      <span className="text-sky-600 dark:text-sky-300 font-medium whitespace-nowrap">Check in</span>
                    </div>
                  </td>

                  {/* Cột 4: THỜI GIAN - Giờ vào (Có đường kẻ đáy) */}
                  <td className="py-2.5 px-2 align-middle text-center font-mono font-semibold text-xs border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)] whitespace-nowrap">
                    {checkInEv.time && checkInEv.time !== '--:--:--' ? (
                      <span className="text-slate-900 dark:text-slate-100">{checkInEv.time}</span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">--:--:--</span>
                    )}
                  </td>

                  {/* Cột 5: PHƯƠNG THỨC - Vào (Có đường kẻ đáy) */}
                  <td className="py-2.5 px-2 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    {renderMethod(checkInEv)}
                  </td>

                  {/* Cột 6: ĐỘ TIN CẬY - Vào (Có đường kẻ đáy) */}
                  <td className="py-2.5 px-1.5 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    {renderScore(checkInEv.score)}
                  </td>

                  {/* Cột 7: TRẠNG THÁI - Vào (Có đường kẻ đáy) */}
                  <td className="py-2.5 px-2 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    {renderEventStatusBadge(checkInEv)}
                  </td>

                  {/* Cột 8: TRỄ / SỚM (rowSpan=2) */}
                  <td
                    rowSpan={2}
                    className="py-2.5 px-2 align-middle text-center font-mono text-xs border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)] whitespace-nowrap"
                  >
                    {item.currentLateEarlySec > 0 ? (
                      <span className="text-rose-600 dark:text-rose-400 font-bold">{lateEarlyStr}</span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">00:00:00</span>
                    )}
                  </td>

                  {/* Cột 9: TĂNG CA (rowSpan=2) */}
                  <td
                    rowSpan={2}
                    className="py-2.5 px-2 align-middle text-center font-mono text-xs border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)] whitespace-nowrap"
                  >
                    {!item.hasCheckedOut && item.hasCheckedIn ? (
                      <span className="text-slate-400 dark:text-slate-500">--:--:--</span>
                    ) : item.currentOTSec > 0 ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">{overtimeStr}</span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">00:00:00</span>
                    )}
                  </td>

                  {/* Cột 10: THAO TÁC (rowSpan=2) */}
                  <td
                    rowSpan={2}
                    className="py-2.5 px-1.5 align-middle text-center border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]"
                  >
                    {item.isApproved ? (
                      <ActionButton busyLabel="Đang mở khóa…"
                        type="button"
                        onClick={() => onUnlockEmployee?.(item)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[var(--bg-hover)] dark:hover:bg-[var(--bg-hover-strong)] border border-slate-200 dark:border-[var(--border-card)] text-xs font-semibold text-amber-700 dark:text-amber-400 transition-all cursor-pointer group whitespace-nowrap"
                        aria-label="Mở khóa ngày công"
                        title="Mở khóa ngày công của nhân viên này để điều chỉnh hoặc xét duyệt lại"
                      >
                        <Unlock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <span>Mở khóa</span>
                      </ActionButton>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenEditModal(item)}
                        className="inline-flex items-center justify-center p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[var(--bg-hover)] dark:hover:bg-[var(--bg-hover-strong)] border border-slate-200 dark:border-[var(--border-card)] transition-all cursor-pointer group"
                        aria-label="Xét duyệt ngày công"
                        title={item.isOffDay ? 'Điều chỉnh hoặc phê duyệt OT ngày nghỉ (OFF)' : 'Chỉnh sửa giờ trễ/sớm và tăng ca'}
                      >
                        <Edit className="w-4 h-4 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-colors" />
                      </button>
                    )}
                  </td>
                </tr>

                {/* DÒNG 2: Chỉ gồm 5 ô tương ứng của HẾT CA (có đường kẻ đáy) */}
                <tr className="hover:bg-slate-50/50 dark:hover:bg-[var(--bg-hover)]/40 transition-colors border-b border-slate-200 dark:border-[var(--border-card)]">
                  {/* Cột 3: SỰ KIỆN - Check out (Căn giữa) */}
                  <td className="py-2.5 px-2 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    <div className="flex items-center justify-center gap-1.5 text-xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-400 shrink-0 shadow-[0_0_6px_rgba(232,121,249,0.6)]"></span>
                      <span className="text-fuchsia-600 dark:text-fuchsia-300 font-medium whitespace-nowrap">Check out</span>
                    </div>
                  </td>

                  {/* Cột 4: THỜI GIAN - Giờ ra */}
                  <td className="py-2.5 px-2 align-middle text-center font-mono font-semibold text-xs border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)] whitespace-nowrap">
                    {checkOutEv.time && checkOutEv.time !== '--:--:--' ? (
                      <span className="text-slate-900 dark:text-slate-100">{checkOutEv.time}</span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">--:--:--</span>
                    )}
                  </td>

                  {/* Cột 5: PHƯƠNG THỨC - Ra */}
                  <td className="py-2.5 px-2 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    {renderMethod(checkOutEv)}
                  </td>

                  {/* Cột 6: ĐỘ TIN CẬY - Ra */}
                  <td className="py-2.5 px-1.5 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    {renderScore(checkOutEv.score)}
                  </td>

                  {/* Cột 7: TRẠNG THÁI - Ra */}
                  <td className="sf-keep-border-r py-2.5 px-2 align-middle text-center border-r border-slate-200 dark:border-[var(--border-card)] border-b border-slate-200 dark:border-[var(--border-card)] bg-white dark:bg-[var(--bg-page)]">
                    {renderEventStatusBadge(checkOutEv)}
                  </td>
                </tr>

                {/* Dòng mở rộng: Chi tiết toàn bộ sự kiện quẹt thẻ gốc (nếu được bấm) */}
                {isExpanded && item.rawEvents && item.rawEvents.length > 0 && (
                  <tr className="bg-slate-50/80 dark:bg-[var(--bg-page)] border-b border-slate-200 dark:border-[var(--border-card)]">
                    <td colSpan={10} className="py-3 px-6">
                      <AttendanceDayDetails item={item} />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })
        )}
      </TableBody>
    </TableContainer>
    {pagination}
    </>
  );
};
