import { useTablePagination } from '@/components/common/data-display/TablePagination';
import { Avatar } from '../../../../components/common/data-display/Avatar';
import React from 'react';
import { useTableSort, compareEmployeeNames, compareEmployeeCodes } from '../../../../hooks/useTableSort';
import { useMutationState } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ScanFace, Fingerprint, Lock } from 'lucide-react';
import type { Employee } from '../../types';
import { useAuth } from '@/features/auth';
import { useToast } from '../../../../context/ToastContext';
import { isAnotherManager } from '../../utils/permissionUtils';
import {
  TableContainer,
  TableHead,
  TableHeadRow,
  TableHeadCell,
  TableBody,
  TableRow,
  TableCell,
  TableEmpty,
  CodeBadge,
  StatusBadge,
  ActionEditButton,
} from '../../../../components/common';

interface EmployeeTableProps {
  filteredEmployees: Employee[];
  onOpenEdit: (emp: Employee) => void;
  onOpenStatusToggle: (emp: Employee) => void;
}

export const EmployeeTable: React.FC<EmployeeTableProps> = ({
  filteredEmployees,
  onOpenEdit,
  onOpenStatusToggle,
}) => {
  const navigate = useNavigate();
  const { sortedRows, sortProps } = useTableSort(filteredEmployees, {
    name: (a, b) => compareEmployeeNames(a.full_name, b.full_name),
    code: (a, b) => compareEmployeeCodes(a.employee_id, b.employee_id),
    rate: (a, b) => (a.hourly_rate ?? 0) - (b.hourly_rate ?? 0),
  });
  const { visibleRows, pagination } = useTablePagination(sortedRows);
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const creating = useMutationState({ filters: { mutationKey: ['employee-write', 'create'], status: 'pending' }, select: mutation => ({ id: mutation.mutationId, draft: mutation.state.variables as Employee }) });
  const updating = useMutationState({ filters: { mutationKey: ['employee-write', 'update'], status: 'pending' }, select: mutation => (mutation.state.variables as { id: string }).id });

  const handleRowClick = (emp: Employee) => {
    if (isAnotherManager(emp, currentUser)) {
      showToast(
        `Quản lý không có quyền xem trang chi tiết của Quản lý khác (${emp.full_name})!`,
        'error',
        "Không thể xem hồ sơ nhân viên");
      return;
    }
    navigate(`/app/manager/employee-detail?id=${emp.employee_id}`);
  };

  return (
    <>
    <TableContainer minWidth="1000px">
      <TableHead>
        <TableHeadRow>
          <TableHeadCell width="230px" align="center" {...sortProps('name')}>Nhân viên</TableHeadCell>
          <TableHeadCell width="110px" {...sortProps('code')}>Mã NV</TableHeadCell>
          <TableHeadCell width="180px">Phòng ban & Chức vụ</TableHeadCell>
          <TableHeadCell width="210px">Liên hệ</TableHeadCell>
          <TableHeadCell width="120px">Sinh trắc AI</TableHeadCell>
          <TableHeadCell width="140px" {...sortProps('rate')}>Lương theo giờ</TableHeadCell>
          <TableHeadCell width="120px">Trạng thái</TableHeadCell>
          <TableHeadCell width="100px" isLast>Thao tác</TableHeadCell>
        </TableHeadRow>
      </TableHead>
      <TableBody>
        {creating.map(item => <TableRow key={`pending-${item.id}`}><TableCell colSpan={8}><span role="status">{item.draft.full_name} · Đang tạo nhân viên… Chưa thể phân lịch hoặc đăng ký sinh trắc học.</span></TableCell></TableRow>)}
        {filteredEmployees.length === 0 ? (
          <TableEmpty colSpan={8} message="Không tìm thấy nhân viên nào phù hợp." />
        ) : (
          visibleRows.map((emp) => {
            const restricted = isAnotherManager(emp, currentUser);

            return (
              <TableRow key={emp.employee_id}>
                {/* Employee Profile */}
                <TableCell align="left" className="px-5">
                  <button
                    type="button"
                    aria-disabled={restricted || undefined}
                    onClick={() => handleRowClick(emp)}
                    className={`w-full flex items-center gap-3.5 group min-w-0 text-left rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${restricted ? 'cursor-not-allowed opacity-90' : 'cursor-pointer'
                      }`}
                    title={
                      restricted
                        ? `Quản lý khác (${emp.full_name}) - Không có quyền xem chi tiết`
                        : emp.full_name
                    }
                  >
                    <span className="relative shrink-0">
                      <Avatar src={emp.avatar} name={emp.full_name} size={40} />
                      {restricted && (
                        <span
                          className="absolute -bottom-1 -right-1 bg-amber-500 text-white rounded-full p-0.5 shadow-xs"
                          title="Quản lý khác (Bị giới hạn quyền)"
                        >
                          <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1 block">
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`font-bold text-xs sm:text-sm truncate ${restricted
                            ? 'text-slate-800 dark:text-slate-200'
                            : 'text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors'
                            }`}
                          title={emp.full_name}
                        >
                          {emp.full_name}
                          {(updating.includes(emp.employee_id) || updating.includes(emp.id || '')) && <span className="ml-2 text-xs font-normal" role="status">Đang lưu…</span>}
                        </span>
                        {restricted && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-1 py-0.2 rounded border border-amber-300/80 dark:border-amber-800/40">
                            Quản lý khác
                          </span>
                        )}
                      </span>
                      <span
                        className="block text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate"
                        title={`Ngày vào: ${new Date(emp.created_at).toLocaleDateString('vi-VN')}`}
                      >
                        Ngày vào: {new Date(emp.created_at).toLocaleDateString('vi-VN')}
                      </span>
                    </span>
                  </button>
                    </TableCell>

                    {/* ID */}
                    <TableCell>
                      {restricted ? (
                        <CodeBadge variant="slate" title="Không có quyền xem chi tiết quản lý khác">
                          <Lock className="w-3 h-3 text-slate-400" />
                          <span>{emp.employee_id}</span>
                        </CodeBadge>
                      ) : (
                        <CodeBadge
                          variant="purple"
                          onClick={() => handleRowClick(emp)}
                          title={emp.employee_id}
                        >
                          {emp.employee_id}
                        </CodeBadge>
                      )}
                    </TableCell>

                    {/* Department & Position */}
                    <TableCell>
                      <p className="font-semibold text-slate-900 dark:text-white truncate" title={emp.department || ''}>
                        {emp.department}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={emp.position || ''}>
                        {emp.position}
                      </p>
                    </TableCell>

                    {/* Contact */}
                    <TableCell className="font-mono text-[11px]">
                      <p className="text-slate-800 dark:text-slate-200 font-medium truncate" title={emp.email || ''}>
                        {emp.email}
                      </p>
                      <p className="text-slate-400 dark:text-slate-500 truncate" title={emp.phone || ''}>
                        {emp.phone}
                      </p>
                    </TableCell>

                    {/* Biometrics */}
                    <TableCell>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          aria-label={`Face ID của ${emp.full_name}`}
                          disabled={restricted}
                          onClick={() => {
                            if (restricted) return;
                            navigate(`/app/manager/biometrics?employee_id=${emp.employee_id}`);
                          }}
                          title={
                            restricted
                              ? 'Không có quyền truy cập sinh trắc học của quản lý khác'
                              : emp.face_enrolled
                                ? 'Face ID: Đã đăng ký (Bấm để cập nhật)'
                                : 'Face ID: Chưa đăng ký (Bấm để đăng ký)'
                          }
                          className={`p-1.5 rounded-lg border transition-all ${restricted
                            ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-400 border-slate-200 dark:border-slate-800'
                            : emp.face_enrolled
                              ? 'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-500/30 hover:bg-blue-100 dark:hover:bg-blue-500/20 shadow-xs cursor-pointer hover:scale-105'
                              : 'bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700/50 hover:bg-slate-200 dark:hover:bg-[var(--bg-hover-strong)] hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer hover:scale-105'
                            }`}
                        >
                          <ScanFace className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Vân tay của ${emp.full_name}`}
                          disabled={restricted}
                          onClick={() => {
                            if (restricted) return;
                            navigate(
                              `/app/manager/biometrics?employee_id=${emp.employee_id}&tab=fingerprint`
                            );
                          }}
                          title={
                            restricted
                              ? 'Không có quyền truy cập sinh trắc học của quản lý khác'
                              : emp.fingerprint_enrolled
                                ? 'Vân tay: Đã đăng ký (Bấm để cập nhật)'
                                : 'Vân tay: Chưa đăng ký (Bấm để đăng ký)'
                          }
                          className={`p-1.5 rounded-lg border transition-all ${restricted
                            ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-400 border-slate-200 dark:border-slate-800'
                            : emp.fingerprint_enrolled
                              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 shadow-xs cursor-pointer hover:scale-105'
                              : 'bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700/50 hover:bg-slate-200 dark:hover:bg-[var(--bg-hover-strong)] hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer hover:scale-105'
                            }`}
                        >
                          <Fingerprint className="w-4 h-4" />
                        </button>
                      </div>
                    </TableCell>

                    {/* Hourly Rate */}
                    <TableCell className="font-mono text-slate-900 dark:text-white font-semibold text-xs">
                      {(emp.hourly_rate ?? 0).toLocaleString('vi-VN')} ₫
                    </TableCell>

                    {/* Status Toggle */}
                    <TableCell>
                      <StatusBadge
                        status={emp.status}
                        disabled={restricted}
                        onClick={() => {
                          if (restricted) return;
                          onOpenStatusToggle(emp);
                        }}
                        title={restricted ? 'Không có quyền thay đổi trạng thái quản lý khác' : undefined}
                      />
                    </TableCell>

                    {/* Action */}
                    <TableCell isLast>
                      <ActionEditButton
                        disabled={restricted}
                        onClick={() => {
                          if (restricted) return;
                          onOpenEdit(emp);
                        }}
                        title={restricted ? 'Không có quyền chỉnh sửa quản lý khác' : undefined}
                      />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
      </TableBody>
    </TableContainer>
    {pagination}
    </>
  );
};
