import { useUrlFilters } from '@/hooks/useUrlFilters';
import { ContentSkeleton } from '@/components/common/feedback/ContentSkeleton';
import React, { useState, useEffect } from 'react';
import { usePayrollContext } from '@/features/payrolls';
import { useEmployeeContext } from '@/features/employees';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '@/features/auth';
import type { PayrollRecord } from '@/features/payrolls';
import { logger } from '../../utils/logger';
import { nextPayrollPolicyPeriod } from '@/features/payrolls';
import { useDepartmentPositions } from '@/features/employees';
import {
  PayrollHeader,
  PayrollSummaryCards,
  PayrollTable,
  PayrollItemEditModal,
  EditingPayrollItem,
  PayrollPolicyModal,
  PolicyFormData,
  PayrollFinalizeModal,
  PayrollUnlockModal,
  EarlySettlementModal,
  buildPayrollItemUpdates,
  earlySettlementPayrollApi,
  fetchBonusPenaltyApi,
  fetchPayrollExportApi,
} from '@/features/payrolls';
import { exportToExcel } from '@/utils/excelExport';

const payrollLogger = logger.child('ManagerPayroll');

export const ManagerPayroll: React.FC = () => {
  const { role, currentUser } = useAuth();
  const {
    payroll,
    isLoadingPayroll,
    payrollError,
    bonusPenalty,
    selectedPeriod,
    setSelectedPeriod,
    generatePayroll,
    updatePayrollItem,
    finalizePayrollPeriod,
    unlockPayrollPeriod,
    updateBonusPenalty,
  } = usePayrollContext();
  const { params: searchParams, update } = useUrlFilters();
  const linkedPeriod = searchParams.get('period');
  useEffect(() => {
    if (linkedPeriod && /^\d{4}-(0[1-9]|1[0-2])$/.test(linkedPeriod)) setSelectedPeriod(linkedPeriod);
  }, [linkedPeriod, setSelectedPeriod]);
  const { employees } = useEmployeeContext();
  const { showToast } = useToast();

  const isManager = role === 'manager';
  const managerDept = currentUser?.department;

  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [confirmUnlockOpen, setConfirmUnlockOpen] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);
  const searchTerm = searchParams.get('search') || '';
  const setSearchTerm = (value: string) => update({ search: value || null });
  const departmentFilter = (isManager && managerDept) || searchParams.get('department') || 'ALL';
  const positionFilter = searchParams.get('position') || 'ALL';
  const setDepartmentFilter = (department: string) => update({ department: department === 'ALL' ? null : department, position: null });
  const setPositionFilter = (position: string) => update({ position: position === 'ALL' ? null : position });

  const {
    departmentOptions,
    positionOptions,
  } = useDepartmentPositions({
    employees,
    isManager,
    managerDept,
    departmentFilter,
  });

  // Modal state for Bonus Penalty Policy
  const [isPolicyModalOpen, setIsPolicyModalOpen] = useState(false);
  const [policyData, setPolicyData] = useState<PolicyFormData>({
    overtime_rate: 2.0,
    late_early_penalty: 1.5,
    absence_penalty_rate: 2.0,
    effective_period: nextPayrollPolicyPeriod(),
    description: '',
  });

  const handleOpenPolicyModal = async () => {
    if (role !== 'admin') {
      showToast('Chỉ Quản trị viên (Admin) mới có quyền cấu hình hệ số thưởng OT và phạt đi trễ!', 'error', "Không thể tải chính sách lương");
      return;
    }
    try {
      const effectivePeriod = nextPayrollPolicyPeriod();
      const base = await fetchBonusPenaltyApi(effectivePeriod);
      if (!base) throw new Error('Chưa xác định chính sách cho kỳ hiệu lực');
      setPolicyData({
        overtime_rate: Number(base.overtime_rate),
        late_early_penalty: Number(base.late_early_penalty),
        absence_penalty_rate: Number(base.absence_penalty_rate),
        description: base.description || '',
        effective_period: effectivePeriod,
      });
      setIsPolicyModalOpen(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không tải được chính sách', 'error', "Không thể tải chính sách lương");
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'admin') {
      showToast('Chỉ Quản trị viên (Admin) mới có quyền cấu hình hệ số thưởng OT và phạt đi trễ!', 'error', "Không thể cập nhật chính sách lương");
      setIsPolicyModalOpen(false);
      return;
    }
    await updateBonusPenalty(policyData);
    setIsPolicyModalOpen(false);
  };

  // Modal State for Editing a Payroll line item
  const [editingItem, setEditingItem] = useState<EditingPayrollItem | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);
  const [earlySettlementRecord, setEarlySettlementRecord] = useState<PayrollRecord | null>(null);

  // All records for the selected period (authoritative scope comes directly from the payroll API)
  const allPeriodRecords = payroll.filter(
    (p) => p.period === selectedPeriod || p.payroll_period === selectedPeriod
  );
  const controlledPeriodRecords = allPeriodRecords.filter(
    (p) => Boolean(p.can_edit) || p.status !== 'PENDING'
  );
  const isFinalized =
    controlledPeriodRecords.length > 0 && controlledPeriodRecords.every((p) => p.status !== 'PENDING');
  const isPeriodExportEligible =
    allPeriodRecords.some((record) => {
      const details = record.calculation_details as { early_settlement?: { is_early_settlement?: boolean } } | null | undefined;
      return !details?.early_settlement?.is_early_settlement;
    }) &&
    allPeriodRecords.every((record) => ['FINALIZED', 'CONFIRMED', 'PAID'].includes(record.status));
  const canExport = !isLoadingPayroll && !payrollError && isPeriodExportEligible;

  // Compute metrics
  const totalExpense = allPeriodRecords.reduce((sum, r) => sum + (r.net_salary || 0), 0);

  // Filter records by selected period, search term, and position/department
  const currentRecords = allPeriodRecords.filter((p) => {
    const emp = employees.find((e) => e.employee_id === p.employee_id);
    const dept = p.department || emp?.department || '';
    const pos = emp?.position || '';

    if (departmentFilter !== 'ALL' && dept !== departmentFilter) {
      return false;
    }

    if (positionFilter !== 'ALL' && pos !== positionFilter) {
      return false;
    }

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const matchName = (emp?.full_name || p.employee_name || '').toLowerCase().includes(term);
      const matchId = (p.employee_id || '').toLowerCase().includes(term);
      const matchDept = dept.toLowerCase().includes(term);
      const matchPos = pos.toLowerCase().includes(term);
      if (!matchName && !matchId && !matchDept && !matchPos) return false;
    }

    return true;
  });

  const handleOpenEdit = (record: PayrollRecord) => {
    if (record.status !== 'PENDING') {
      showToast('Bảng lương kỳ này đã bị Khóa. Cần mở khóa kỳ trước khi sửa phiếu lương!', 'error', "Không thể chỉnh sửa phiếu lương");
      return;
    }
    if (!record.can_edit) {
      showToast('Bạn không có quyền chỉnh sửa phiếu lương này!', 'error', "Không thể chỉnh sửa phiếu lương");
      return;
    }
    const emp = employees.find((e) => e.employee_id === record.employee_id);

    setEditingItem({
      record,
      empName: emp?.full_name || record.employee_name || record.employee_id,
      allowance: record.allowance ?? 0,
      reason: '',
    });
  };

  const handleConfirmEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;

    if (editingItem.record.status !== 'PENDING') {
      showToast(`Không thể chỉnh sửa phiếu lương ở trạng thái ${editingItem.record.status}. Chỉ có thể chỉnh sửa khi ở trạng thái PENDING (Chờ duyệt)!`, 'error', "Không thể cập nhật phiếu lương");
      return;
    }

    if (!editingItem.record.can_edit) {
      showToast('Bạn không có quyền chỉnh sửa phiếu lương này!', 'error', "Không thể cập nhật phiếu lương");
      return;
    }

    try {
      setIsSavingItem(true);
      await updatePayrollItem(editingItem.record.payroll_id, buildPayrollItemUpdates(editingItem));

      showToast(`Đã cập nhật phụ cấp của ${editingItem.empName} (${editingItem.record.employee_id}) trong kỳ ${selectedPeriod}. Lý do: ${editingItem.reason}`, 'success', "Cập nhật phiếu lương thành công");
      setEditingItem(null);
    } catch (err: any) {
      payrollLogger.error('Lỗi khi cập nhật phiếu lương:', err);
      showToast(`${editingItem.empName} (${editingItem.record.employee_id}), kỳ ${selectedPeriod}: ${err.message || 'Chưa lưu được phiếu lương.'} Kiểm tra trạng thái kỳ lương trước khi lưu lại.`, 'error', "Không thể cập nhật phiếu lương");
    } finally {
      setIsSavingItem(false);
    }
  };

  const handleFinalizeConfirm = async () => {
    await finalizePayrollPeriod(selectedPeriod);
    setConfirmFinalizeOpen(false);
  };

  const handleEarlySettlementConfirm = async (cutoffDate: string, reason: string) => {
    if (!earlySettlementRecord) return;
    try {
      await earlySettlementPayrollApi({
        employeeId: earlySettlementRecord.employee_id,
        period: selectedPeriod,
        cutoffDate,
        reason,
      });
      showToast(`Đã quyết toán sớm kỳ ${selectedPeriod} cho ${earlySettlementRecord.employee_name || earlySettlementRecord.employee_id} (${earlySettlementRecord.employee_id}) đến ngày ${cutoffDate.split('-').reverse().join('/')}. Lý do: ${reason}`, 'success', "Quyết toán lương sớm thành công");
      setEarlySettlementRecord(null);
      await generatePayroll(selectedPeriod);
    } catch (err: any) {
      showToast(err.message || 'Lỗi khi quyết toán sớm', 'error', "Không thể quyết toán lương sớm");
      throw err;
    }
  };

  const handleUnlockConfirm = async () => {
    if (role !== 'admin') {
      showToast('Chỉ Quản trị viên (Admin) mới có quyền mở khóa bảng lương!', 'error', "Không thể mở khóa bảng lương");
      setConfirmUnlockOpen(false);
      return;
    }
    await unlockPayrollPeriod(selectedPeriod);
    setConfirmUnlockOpen(false);
  };

  const handleCalculatePayroll = async () => {
    try {
      setIsCalculating(true);
      await generatePayroll(selectedPeriod);
    } catch (error: any) {
      payrollLogger.error('Lỗi khi tính toán bảng lương:', error);
    } finally {
      setIsCalculating(false);
    }
  };

  const handleExportCSV = async (format: 'excel' | 'pdf') => {
    if (!canExport) {
      showToast('Chỉ xuất báo cáo khi kỳ lương đã chốt và dữ liệu đã sẵn sàng.', 'error', "Không thể xuất báo cáo");
      return;
    }
    if (currentRecords.length === 0) {
      showToast(`Không có phiếu lương nào khớp bộ lọc hiện tại trong kỳ ${selectedPeriod} để xuất báo cáo!`, 'error', "Không thể xuất báo cáo");
      return;
    }

    const recordIds = currentRecords
      .map((r) => String(r.payroll_id || r.id || ''))
      .filter(Boolean);
    if (recordIds.length === 0) {
      showToast(`Không có phiếu lương hợp lệ trong kỳ ${selectedPeriod} để xuất báo cáo!`, 'error', "Không thể xuất báo cáo");
      return;
    }

    let recordsToExport: PayrollRecord[];
    try {
      recordsToExport = await fetchPayrollExportApi(selectedPeriod, recordIds);
    } catch (err: any) {
      showToast(err?.message || 'Kỳ lương chưa đủ điều kiện xuất báo cáo chính thức.', 'error', "Không thể xuất báo cáo");
      return;
    }

    if (!recordsToExport.length) {
      showToast('Không có dữ liệu bảng lương trong phạm vi được phép xuất.', 'error', "Không thể xuất báo cáo");
      return;
    }

    const headers = [
      'Mã NV',
      'Họ và Tên',
      'Kỳ Lương',
      'Lương Theo Giờ (VNĐ)',
      'Tổng Giờ Làm (h)',
      'Số Giờ Tăng Ca (h)',
      'Số Giờ Đi Trễ / Về Sớm (h)',
      'Phạt Vắng Ca (VNĐ)',
      'Phụ Cấp (VNĐ)',
      'Thực Lĩnh Net (VNĐ)',
      'Trạng Thái',
    ];

    const rows = recordsToExport.map((r) => {
      const name = r.employee_name || r.employee_id;
      const statusStr = r.status === 'PAID'
        ? 'Đã Thanh Toán'
        : r.status === 'FINALIZED'
        ? 'Đã Chốt'
        : r.status === 'CONFIRMED'
        ? 'Đã Xác Nhận'
        : 'Đang Soạn Thảo';

      return [
        r.employee_id,
        name,
        r.period || r.payroll_period || selectedPeriod,
        r.hourly_rate || 0,
        r.total_working_hours || 0,
        r.total_overtime ?? 0,
        r.total_late_early ?? 0,
        r.total_absence_penalty || 0,
        r.allowance || 0,
        r.net_salary || 0,
        statusStr,
      ];
    });

    return exportToExcel({
      format,
      sheetName: `Kỳ lương ${selectedPeriod}`,
      headers,
      rows,
      fileName: `Bang_luong_chi_tiet_ky_${selectedPeriod}.xlsx`,
    }).then(saved => { if (saved) showToast(`Đã lưu báo cáo bảng lương kỳ ${selectedPeriod} sang file Excel (.xlsx)!`, 'success', "Xuất báo cáo thành công"); })
      .catch(() => showToast('Không thể lưu báo cáo.', 'error', "Không thể xuất báo cáo"));
  };

  return (
    <div className="space-y-6">
      {payrollError && <p className="sf-feedback error" role="alert">Không thể tải bảng lương: {payrollError.message}</p>}
      {/* Bento Top Header */}
      <PayrollHeader
        selectedPeriod={selectedPeriod}
        onSelectPeriod={period => { setSelectedPeriod(period); update({ period }, false); }}
        isCalculating={isCalculating}
        isFinalized={isFinalized}
        onCalculatePayroll={handleCalculatePayroll}
        onOpenFinalizeModal={() => setConfirmFinalizeOpen(true)}
        onOpenUnlockModal={() => setConfirmUnlockOpen(true)}
        onExportCSV={handleExportCSV}
        canExport={canExport}
      />

      {/* 3 Bento Metric Cards */}
      <PayrollSummaryCards
        bonusPenalty={bonusPenalty}
        isFinalized={isFinalized}
        allPeriodRecords={allPeriodRecords}
        totalExpense={totalExpense}
        onOpenPolicyModal={handleOpenPolicyModal}
      />

      <div>

      {/* Bento Table with Search & Position Filter */}
      {isLoadingPayroll ? <ContentSkeleton label="Đang tải bảng lương…" /> : payrollError ? null : <PayrollTable
        selectedPeriod={selectedPeriod}
        currentRecords={currentRecords}
        allPeriodRecords={allPeriodRecords}
        employees={employees}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        departmentFilter={departmentFilter}
        onDepartmentFilterChange={(val) => {
          if (isManager && managerDept && val !== managerDept && val !== 'ALL') {
            return;
          }
          setDepartmentFilter(val);
        }}
        departmentOptions={departmentOptions}
        allDepartmentLabel={isManager ? '' : 'Tất cả phòng ban'}
        positionFilter={positionFilter}
        onPositionFilterChange={setPositionFilter}
        positionOptions={positionOptions}
        isFinalized={isFinalized}
        onOpenEdit={handleOpenEdit}
        onOpenEarlySettlement={(record) => setEarlySettlementRecord(record)}
      />}

      </div>

      {/* EDIT MODAL: Modifying fields with live formula preview */}
      <PayrollItemEditModal
        editingItem={editingItem}
        onClose={() => setEditingItem(null)}
        onChangeEditingItem={setEditingItem}
        onConfirmSave={handleConfirmEditSave}
        absenceLabel={editingItem?.record.approved_absence_count == null ? 'Chưa có dữ liệu' : `${editingItem.record.approved_absence_count} ca`}
        selectedPeriod={selectedPeriod}
        isSubmitting={isSavingItem}
      />

      {/* Confirmation Modal: Finalize */}
      <PayrollFinalizeModal
        isOpen={confirmFinalizeOpen}
        onClose={() => setConfirmFinalizeOpen(false)}
        selectedPeriod={selectedPeriod}
        totalExpense={totalExpense}
        employeeCount={new Set(allPeriodRecords.map(record => record.employee_id)).size}
        onConfirm={handleFinalizeConfirm}
      />

      {/* Confirmation Modal: Unlock */}
      <PayrollUnlockModal
        isOpen={confirmUnlockOpen}
        onClose={() => setConfirmUnlockOpen(false)}
        selectedPeriod={selectedPeriod}
        onConfirm={handleUnlockConfirm}
      />

      {/* Modal: Edit Bonus / Penalty Policy */}
      <PayrollPolicyModal
        isOpen={isPolicyModalOpen}
        onClose={() => setIsPolicyModalOpen(false)}
        policyData={policyData}
        onChangePolicyData={setPolicyData}
        onSavePolicy={handleSavePolicy}
      />

      {/* Modal: Early Settlement for offboarding employee */}
      <EarlySettlementModal
        isOpen={Boolean(earlySettlementRecord)}
        onClose={() => setEarlySettlementRecord(null)}
        selectedPeriod={selectedPeriod}
        record={earlySettlementRecord}
        employeeName={
          employees.find((e) => e.employee_id === earlySettlementRecord?.employee_id)?.full_name ||
          earlySettlementRecord?.employee_name ||
          earlySettlementRecord?.employee_id ||
          ''
        }
        onConfirm={handleEarlySettlementConfirm}
      />
    </div>
  );
};
export default ManagerPayroll;
