import { formatPayrollRecord } from './reporting/payroll.format.js'
import { writePayrollBatch, type PayrollBatchRow } from './calculation/payroll.batch.js'
import { approvedAbsenceCount } from './calculation/payroll.absence-count.js'
export { formatPayrollRecord, type RawPayrollRecord } from './reporting/payroll.format.js'
import type { PayrollStatus } from '../../common/constants.js'
import {
  adjustmentFingerprint,
  assertAggregationHealthy,
  roundHours,
  ATTENDANCE_POLICY_VERSION,
  attendancePolicyVersion,
  shiftBounds,
  hasLegacyOvernightBounds,
  prepareAttendance,
  findDailyAttendanceSummaries,
  findDailyAttendanceSummariesForPayroll,
  findAttendanceAdjustments,
  findAttendanceLocks,
  countUnapprovedDailySummaries,
  countPendingAttendanceAdjustments,
  purgeAttendanceForEarlySettlement,
  getSettlementLogsAndSummaries,
} from '../attendance/public.js'
import type { EarlySettlementDto } from './payroll.dto.js'
import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { AppError } from '../../common/AppError.js'
import { DEFAULT_PAYROLL_POLICY, assertResolvedPayroll, currentPayrollPeriod, hasMultiplierSnapshot, nextPayrollPeriod, policyForPeriod } from './calculation/payroll.policy.js'
import { calculateNetSalary } from './calculation/payroll-rates.js'
import { updateBonusPenaltySchema } from './payroll.dto.js'
import { vnDay } from '../../common/utils.js'
import { employeeLockKey, payrollPeriodLockKey } from '../../common/lock-keys.js'
import { buildIdOrCodeWhere } from '../employees/public.js'
import {
  getEmployeeScope,
  getManagedEmployeeIds,
  assertCanManageEmployee,
  monthlyHourlyRate,
  sourceHourlyRate,
  terminateEmployee,
  findEmployeesWithFilter,
} from '../employees/public.js'
import {
  getEmployeeShiftsBeforeCutoff,
  getEmployeeShiftsForEarlySettlement,
  purgeShiftsForEarlySettlement,
  getEmployeeShiftsForDateRange,
} from '../shifts/public.js'
import { payrollOverrides, requiresHoursReconciliation, workingHoursFingerprint } from './calculation/payroll.overrides.js'
import {
  aggregateDailyAttendance,
} from '../attendance/public.js'

function appliedPolicySnapshot(policy: Awaited<ReturnType<typeof policyForPeriod>>, overtimeRate: number, lateRate: number, adjustments: Array<{ id: bigint; kind: string; status: string; amount: unknown; hours: unknown; work_date: Date; source_details: unknown }>) {
  const matches = policy && policy.overtime_rate === overtimeRate && policy.late_early_penalty === lateRate
  return {
    policy: matches ? { id: policy.id, effective_period: policy.effective_period, overtime_rate: policy.overtime_rate, late_early_penalty: policy.late_early_penalty, absence_penalty_rate: policy.absence_penalty_rate } : null,
    applied_overtime_rate: overtimeRate,
    applied_late_penalty_rate: lateRate,
    approved_absences: adjustments.filter(item => item.kind === 'ABSENCE' && item.status === 'APPROVED').map(item => ({
      id: String(item.id), work_date: item.work_date.toISOString().slice(0, 10), hours: Number(item.hours), amount: Number(item.amount), source_details: item.source_details as Prisma.InputJsonValue,
    })),
  }
}

function elapsedPayrollSources<
  T extends { employee_id: string; work_date: Date; calculation_details: unknown }
>(
  summaries: T[],
  shifts: Awaited<ReturnType<typeof getEmployeeShiftsForDateRange>>,
  start: Date, end: Date, asOf = new Date(),
) {
  const today = vnDay(asOf)
  const cutoff = new Date(Math.min(+end, +new Date(`${today}T00:00:00Z`)))
  const inRange = (date: Date) => date >= start && date < cutoff
  const dayKey = (row: { employee_id: string; work_date: Date }) => `${row.employee_id}:${vnDay(row.work_date)}`
  const shiftsByDay = new Map(shifts.map(shift => [dayKey(shift), shift]))
  const shiftFinished = (shift: (typeof shifts)[number]) => shift.shift_type === 'OFF' || +shiftBounds(vnDay(shift.work_date), {
    ...shift, start_time: shift.start_time ?? shift.work_shifts?.start_time, end_time: shift.end_time ?? shift.work_shifts?.end_time,
  }).end <= +asOf
  const elapsedShifts = shifts.filter(shift => inRange(shift.work_date) && shiftFinished(shift))
  const elapsedSummaries = summaries.filter(summary => {
    if (!inRange(summary.work_date)) return false
    const shift = shiftsByDay.get(dayKey(summary))
    if (shift) return shiftFinished(shift)
    const scheduledEnd = (summary.calculation_details as Record<string, unknown> | null)?.scheduledEnd
    return typeof scheduledEnd !== 'string' || +new Date(scheduledEnd) <= +asOf
  })
  return { summaries: elapsedSummaries, shifts: elapsedShifts }
}

function assertOvernightSummariesCurrent(
  summaries: Array<{ employee_id: string; work_date: Date; calculation_details: unknown }>,
  shifts: Array<{ employee_id: string; work_date: Date; shift_type: string | null; start_time: Date | null; end_time: Date | null; work_shifts: { start_time: Date; end_time: Date } | null }>,
) {
  for (const summary of summaries) {
    const shift = shifts.find(row => row.employee_id === summary.employee_id && +row.work_date === +summary.work_date)
    if (shift && hasLegacyOvernightBounds(vnDay(summary.work_date), {
      ...shift, start_time: shift.start_time ?? shift.work_shifts?.start_time, end_time: shift.end_time ?? shift.work_shifts?.end_time,
    }, summary.calculation_details)) {
      throw AppError.conflict('Công ca qua đêm được tính theo quy tắc cũ; cần mở khóa và tổng hợp lại trước khi tính hoặc chốt lương')
    }
  }
}
import {
  assertCanAccessEmployeeDetail,
  assertCannotModifySelfControlData,
  assertCannotModifyOtherManager,
  findEmployeeByIdOrCode,
} from '../employees/public.js'


export async function getBonusPenalty(period = currentPayrollPeriod()) {
  validatePeriod(period)
  const policy = await policyForPeriod(period)
  if (!policy) return null
  return {
    id: policy.id,
    effective_period: policy.effective_period,
    overtime_rate: Number(policy.overtime_rate),
    late_early_penalty: Number(policy.late_early_penalty),
    absence_penalty_rate: Number(policy.absence_penalty_rate),
    description: policy.description || 'Chính sách áp dụng chuẩn từ hệ thống',
  }
}

export async function updateBonusPenalty(data: {
  overtime_rate?: number
  late_early_penalty?: number
  absence_penalty_rate?: number
  effective_period?: string
  description?: string
}, actorUserId?: string) {
  data = updateBonusPenaltySchema.parse(data)
  const effective_period = data.effective_period ?? nextPayrollPeriod()
  if (effective_period < nextPayrollPeriod()) throw AppError.badRequest('Chính sách mới chỉ được áp dụng từ tháng kế tiếp')
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('payroll-policy'))`
    const duplicate = await tx.bonusPenalty.findFirst({ where: { effective_period } })
    if (duplicate) throw AppError.conflict('Tháng này đã có phiên bản chính sách; không ghi đè phiên bản đã lưu')
    if (!await tx.bonusPenalty.findFirst()) await tx.bonusPenalty.create({ data: {
      ...DEFAULT_PAYROLL_POLICY, effective_period: currentPayrollPeriod(), description: 'Chính sách mặc định trước phiên bản mới',
    } })
    const existing = await policyForPeriod(effective_period, tx)
    const updatedPolicy = await tx.bonusPenalty.create({ data: {
      overtime_rate: data.overtime_rate ?? existing?.overtime_rate ?? DEFAULT_PAYROLL_POLICY.overtime_rate,
      late_early_penalty: data.late_early_penalty ?? existing?.late_early_penalty ?? DEFAULT_PAYROLL_POLICY.late_early_penalty,
      absence_penalty_rate: data.absence_penalty_rate ?? existing?.absence_penalty_rate ?? DEFAULT_PAYROLL_POLICY.absence_penalty_rate,
      effective_period, description: data.description ?? existing?.description ?? 'Chính sách hệ số lương',
    } })

    // A policy update must not silently reprice previous payroll periods.
    await tx.auditLog.create({
      data: {
        userId: actorUserId,
        action: 'UPDATE_BONUS_PENALTY',
        target_table: 'bonus_penalty',
        record_id: String(updatedPolicy.id),
        old_values: existing
          ? {
              overtime_rate: Number(existing.overtime_rate),
              late_early_penalty: Number(existing.late_early_penalty),
              absence_penalty_rate: Number(existing.absence_penalty_rate),
              description: existing.description,
            }
          : undefined,
        new_values: {
          effective_period,
          overtime_rate: Number(updatedPolicy.overtime_rate),
          late_early_penalty: Number(updatedPolicy.late_early_penalty),
          absence_penalty_rate: Number(updatedPolicy.absence_penalty_rate),
          description: updatedPolicy.description,
        },
      },
    })

    return {
      id: updatedPolicy.id,
      effective_period,
      overtime_rate: Number(updatedPolicy.overtime_rate),
      late_early_penalty: Number(updatedPolicy.late_early_penalty),
      absence_penalty_rate: Number(updatedPolicy.absence_penalty_rate),
      description: updatedPolicy.description || '',
    }
  })
}

export async function list(payroll_period?: string, employeeIdOrCode?: string, requester?: { id?: string; role?: string }) {
  const scope = requester ? await getEmployeeScope(requester, 'read') : {}
  if (requester && employeeIdOrCode) await assertCanAccessEmployeeDetail(requester, employeeIdOrCode)
  const rawRecords = await prisma.payrollRecord.findMany({
    where: {
      ...(payroll_period ? { payroll_period } : {}),
      employee: { AND: [scope, employeeIdOrCode ? buildIdOrCodeWhere(employeeIdOrCode) : {}] },
    },
    include: {
      employee: {
        select: {
          employee_code: true,
          full_name: true,
          createdAt: true,
          hourly_rate: true,
          hourly_rate_history: true,
          department: { select: { name: true } },
        },
      },
    },
    orderBy: { payroll_period: 'desc' },
  })
  const records = rawRecords.filter(row => {
    if (row.status !== 'PENDING') return true
    const createdAt = (row.employee as { createdAt?: Date | string | null } | null)?.createdAt
    return !createdAt || vnDay(createdAt).slice(0, 7) <= row.payroll_period
  })
  const pending = records.filter(row => row.status === 'PENDING')
  const pendingEmployeeIds = [...new Set(pending.map(row => row.employeeId))]
  const managedIds = requester
    ? requester.role?.toUpperCase() === 'ADMIN'
      ? new Set<string>(pendingEmployeeIds)
      : await getManagedEmployeeIds(requester, pendingEmployeeIds)
    : new Set<string>()
  if (!pending.length) return records.map(row => formatPayrollRecord({ ...row, can_edit: false }))
  const periods = pending.map(row => row.payroll_period).sort()
  const ids = pendingEmployeeIds
  const dateRange = { gte: validatePeriod(periods[0]).start, lt: validatePeriod(periods.at(-1)!).end }
  const [allSummaries, adjustments, shifts] = await Promise.all([
    findDailyAttendanceSummariesForPayroll({ employeeIds: ids, workDate: dateRange }),
    findAttendanceAdjustments({ employeeIds: ids, workDate: dateRange }),
    getEmployeeShiftsForDateRange(ids, dateRange.gte, dateRange.lt),
  ])
  const { summaries } = elapsedPayrollSources(allSummaries, shifts, dateRange.gte, dateRange.lt)
  return records.map(row => {
    if (row.status !== 'PENDING') return formatPayrollRecord({ ...row, can_edit: false })
    const can_edit = managedIds.has(row.employeeId)
    const source = summaries.filter(s => s.employee_id === row.employeeId && s.work_date.toISOString().slice(0, 7) === row.payroll_period)
    const approvedDates = new Set(source.filter(s => (s as any).review_status === 'APPROVED').map(s => vnDay(s.work_date)))
    const eligibleAdjustments = adjustments.filter(a => a.employee_id === row.employeeId && a.work_date.toISOString().slice(0, 7) === row.payroll_period && a.status === 'APPROVED' && approvedDates.has(vnDay(a.work_date)))
    const details = (row.calculation_details || {}) as Record<string, any>
    const overrides = payrollOverrides(row)
    const requires_reconciliation = requiresHoursReconciliation(overrides.fields, overrides.legacy, workingHoursFingerprint(source))
    const needs_recalculation = details.source_fingerprint !== summaryFingerprint(source) || details.adjustment_fingerprint !== adjustmentFingerprint(eligibleAdjustments)
      || !overrides.fields.hourly_rate && Number(row.hourly_rate) !== monthlyHourlyRate(row.employee, row.payroll_period, row.hourly_rate)
    return formatPayrollRecord({ ...row, can_edit, calculation_details: { ...details, requires_reconciliation, needs_recalculation } })
  })
}

export async function previewItem(idOrPayrollId: string, input: { allowance: number; updated_at: string }, actorUser?: { id?: string; role?: string }) {
  const match = idOrPayrollId.match(/^PR-(\d{4})(\d{2})-(\d+)$/i)
  const id = match?.[3] || idOrPayrollId
  if (!/^\d+$/.test(id)) throw AppError.notFound('Payroll record not found')
  const record = await prisma.payrollRecord.findUnique({ where: { id: BigInt(id) }, include: {
    employee: { include: { department: true, position: true, users: { include: { roles: true } } } },
  } })
  if (!record || match && record.payroll_period !== `${match[1]}-${match[2]}`) throw AppError.notFound('Payroll record not found')
  await assertCanManageEmployee(actorUser, record.employeeId)
  if (['FINALIZED', 'CONFIRMED', 'PAID'].includes(record.status)) throw AppError.conflict('Kỳ lương đã khóa')
  if (input.updated_at !== record.updated_at.toISOString()) throw AppError.conflict('Phiếu lương vừa thay đổi; tải lại trước khi sửa')
  assertResolvedPayroll(record)
  if (!hasMultiplierSnapshot(record)) throw AppError.conflict('Phiếu thiếu snapshot hệ số lương; cần tính lại trước khi sửa')
  const bounds = validatePeriod(record.payroll_period)
  const [allSources, shifts] = await Promise.all([
    findDailyAttendanceSummaries({ employeeId: record.employeeId, workDate: { gte: bounds.start, lt: bounds.end } }, false),
    getEmployeeShiftsForDateRange([record.employeeId], bounds.start, bounds.end),
  ])
  const { summaries: source } = elapsedPayrollSources(allSources, shifts, bounds.start, bounds.end)
  const adjustments = await findAttendanceAdjustments({ employeeId: record.employeeId, workDate: { gte: bounds.start, lt: bounds.end } }, false)
  const approvedDates = new Set(source.filter(s => (s as any).review_status === 'APPROVED').map(s => vnDay(s.work_date)))
  const eligible = adjustments.filter(a => a.status === 'APPROVED' && approvedDates.has(vnDay(a.work_date)))
  const details = (record.calculation_details || {}) as Record<string, any>
  if (details.adjustment_fingerprint !== adjustmentFingerprint(eligible)) throw AppError.conflict('Các khoản OT/phạt đã thay đổi; tính lại lương trước khi chỉnh phiếu')
  const overrides = payrollOverrides(record)
  return { net_salary: calculateNetSalary({
    hourly_rate: overrides.fields.hourly_rate?.value ?? Number(record.hourly_rate),
    total_working_hours: overrides.fields.working_hours?.value ?? Number(record.total_working_hours),
    allowance: input.allowance, total_overtime: Number(record.total_overtime), total_late_early: Number(record.total_late_early),
    total_absence_penalty: Number(record.total_absence_penalty), overtime_rate: Number(record.overtime_rate), late_early_penalty: Number(record.late_penalty_rate),
  }), updated_at: record.updated_at.toISOString() }
}

export async function updateItem(
  idOrPayrollId: string,
  updates: {
    hourly_rate?: number; allowance?: number; total_working_hours?: number; working_hours?: number;
    total_overtime?: number; total_late_early?: number; net_salary?: number; status?: PayrollStatus;
    reason?: string; reconcile_working_hours?: boolean; reset_working_hours?: boolean; updated_at?: string;
  },
  actorUser?: { id?: string; role?: string },
) {
  if (Object.keys(updates).some(key => !['allowance', 'reason', 'updated_at'].includes(key))) {
    throw AppError.badRequest('Phiếu lương chỉ cho phép điều chỉnh phụ cấp')
  }
  const prMatch = idOrPayrollId.match(/^PR-(\d{4})(\d{2})-(\d+)$/i)
  const id = prMatch?.[3] || idOrPayrollId
  if (!/^\d+$/.test(id)) throw AppError.notFound('Payroll record not found')
  const record = await prisma.payrollRecord.findUnique({ where: { id: BigInt(id) }, include: {
    employee: { include: { department: true, position: true, users: { include: { roles: true } } } },
  } })
  if (!record || prMatch && record.payroll_period !== `${prMatch[1]}-${prMatch[2]}`) throw AppError.notFound('Payroll record not found')
  if (actorUser?.role !== 'ADMIN') await assertCanManageEmployee(actorUser, record.employeeId)
  if (['FINALIZED', 'CONFIRMED', 'PAID'].includes(record.status)) throw AppError.conflict('Kỳ lương đã khóa; cần mở khóa trước khi sửa')
  assertResolvedPayroll(record)
  if (updates.reconcile_working_hours && updates.reset_working_hours) throw AppError.badRequest('Chỉ chọn đối chiếu hoặc đặt lại giờ công')
  const reconciling = Boolean(updates.reconcile_working_hours || updates.reset_working_hours)
  const hoursInput = updates.total_working_hours ?? updates.working_hours
  const changedHours = hoursInput !== undefined && roundHours(hoursInput * 3600) !== Number(record.total_working_hours)
  const changedRate = updates.hourly_rate !== undefined && updates.hourly_rate !== Number(record.hourly_rate)
  const changedAllowance = updates.allowance !== undefined && updates.allowance !== Number(record.allowance)
  if ((changedHours || changedRate || changedAllowance || reconciling) && !updates.reason?.trim()) throw AppError.badRequest('Cần lý do điều chỉnh hoặc đối chiếu phiếu lương')
  if (updates.reconcile_working_hours && hoursInput === undefined) throw AppError.badRequest('Cần số giờ công khi xác nhận đối chiếu')
  if (updates.status && updates.status !== record.status) throw AppError.badRequest('Dùng thao tác chốt/mở khóa kỳ để đổi trạng thái')
  if (updates.total_overtime !== undefined && updates.total_overtime !== Number(record.total_overtime) || updates.total_late_early !== undefined && updates.total_late_early !== Number(record.total_late_early)) throw AppError.badRequest('Duyệt từng khoản OT/phạt theo ngày, không sửa tổng kỳ')
  const bounds = validatePeriod(record.payroll_period)
  if (changedHours || reconciling) await aggregateDailyAttendance(bounds.month, bounds.year, record.employeeId)
  const updated = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${record.payroll_period}`}))`
    await assertCanManageEmployee(actorUser, record.employeeId, tx)
    const fresh = await tx.payrollRecord.findUniqueOrThrow({ where: { id: record.id } })
    assertResolvedPayroll(fresh)
    if (+fresh.updated_at !== +record.updated_at || updates.updated_at && updates.updated_at !== fresh.updated_at.toISOString()) throw AppError.conflict('Phiếu lương vừa thay đổi; tải lại trước khi sửa')
    if (['FINALIZED', 'CONFIRMED', 'PAID'].includes(fresh.status)) throw AppError.conflict('Kỳ lương đã khóa')
    const [allSources, shifts] = await Promise.all([
      findDailyAttendanceSummaries({ employeeId: record.employeeId, workDate: { gte: bounds.start, lt: bounds.end } }, false, tx),
      getEmployeeShiftsForDateRange([record.employeeId], bounds.start, bounds.end, tx),
    ])
    const { summaries: source } = elapsedPayrollSources(allSources, shifts, bounds.start, bounds.end)
    const adjustments = await findAttendanceAdjustments({ employeeId: record.employeeId, workDate: { gte: bounds.start, lt: bounds.end } }, false, tx)
    const approvedDates = new Set(source.filter(s => (s as any).review_status === 'APPROVED').map(s => vnDay(s.work_date)))
    const eligibleAdjustments = adjustments.filter(a => a.status === 'APPROVED' && approvedDates.has(vnDay(a.work_date)))
    const oldDetails = (fresh.calculation_details || {}) as Record<string, any>
    if (oldDetails.adjustment_fingerprint !== adjustmentFingerprint(eligibleAdjustments)) throw AppError.conflict('Các khoản OT/phạt đã thay đổi; tính lại lương trước khi chỉnh phiếu')
    const sourceFingerprint = summaryFingerprint(source)
    if ((changedHours || changedRate) && !reconciling && oldDetails.source_fingerprint !== sourceFingerprint) throw AppError.conflict('Công đã thay đổi; tính lại lương trước khi điều chỉnh')
    const basis = workingHoursFingerprint(source)
    const overrides = payrollOverrides(fresh)
    if (overrides.legacy && reconciling && updates.hourly_rate === undefined) throw AppError.badRequest('Phiếu chỉnh tay cũ cần xác nhận cả lương giờ khi đối chiếu')
    if (overrides.fields.working_hours && requiresHoursReconciliation(overrides.fields, overrides.legacy, basis) && changedHours && !reconciling) throw AppError.conflict('Công chỉnh tay cần thao tác đối chiếu rõ ràng')
    if (updates.reset_working_hours) delete overrides.fields.working_hours
    else if (changedHours || updates.reconcile_working_hours) overrides.fields.working_hours = {
      value: roundHours(hoursInput! * 3600), basis_fingerprint: basis, reason: updates.reason!.trim(),
    }
    if (changedRate || overrides.legacy && reconciling) overrides.fields.hourly_rate = { value: updates.hourly_rate!, reason: updates.reason!.trim() }
    const legacy = overrides.legacy && !reconciling
    const requires_reconciliation = requiresHoursReconciliation(overrides.fields, legacy, basis)
    const total_working_hours = overrides.fields.working_hours?.value ?? (reconciling ? source.reduce((n, row) => n + Number(row.total_working_hours), 0) : Number(fresh.total_working_hours))
    const hourly_rate = overrides.fields.hourly_rate?.value ?? Number(fresh.hourly_rate)
    const allowance = updates.allowance ?? Number(fresh.allowance)
    if (!hasMultiplierSnapshot(fresh)) throw AppError.conflict('Phiếu thiếu snapshot hệ số lương; cần tính lại trước khi sửa')
    const net_salary = calculateNetSalary({ hourly_rate, total_working_hours, allowance,
      total_overtime: Number(fresh.total_overtime), total_late_early: Number(fresh.total_late_early), total_absence_penalty: Number(fresh.total_absence_penalty),
      overtime_rate: Number(fresh.overtime_rate), late_early_penalty: Number(fresh.late_penalty_rate),
    })
    const calculation_details = { ...oldDetails, manual: false, field_overrides: overrides.fields,
      legacy_manual_unresolved: legacy, requires_reconciliation,
      hours_source_fingerprint: basis, source_working_hours: source.reduce((n, row) => n + Number(row.total_working_hours), 0),
      // An allowance edit never acknowledges attendance changes or a stale manual-hours basis.
      source_fingerprint: reconciling || changedHours ? sourceFingerprint : oldDetails.source_fingerprint,
      needs_recalculation: !reconciling && !changedHours && oldDetails.source_fingerprint !== sourceFingerprint
        || !overrides.fields.hourly_rate && Number(fresh.hourly_rate) !== monthlyHourlyRate(record.employee, record.payroll_period, fresh.hourly_rate),
      reason: updates.reason?.trim() || oldDetails.reason || 'PAYROLL_EDIT',
    }
    const result = await tx.payrollRecord.update({ where: { id: fresh.id }, data: {
      hourly_rate, total_working_hours, allowance, net_salary, calculation_details, updated_at: new Date(),
    }, include: { employee: { include: { department: true } } } })
    await tx.auditLog.create({ data: { userId: actorUser?.id, action: reconciling ? 'RECONCILE_PAYROLL_HOURS' : 'UPDATE_PAYROLL_RECORD', target_table: 'payroll_records', record_id: String(fresh.id),
      old_values: { hourly_rate: Number(fresh.hourly_rate), total_working_hours: Number(fresh.total_working_hours), allowance: Number(fresh.allowance), net_salary: Number(fresh.net_salary), field_overrides: oldDetails.field_overrides || null },
      new_values: { hourly_rate, total_working_hours, allowance, net_salary, field_overrides: overrides.fields, requires_reconciliation, reason: updates.reason || 'PAYROLL_EDIT' },
    } })
    return result
  })
  return { ...formatPayrollRecord(updated), reason: updates.reason }
}

function summaryFingerprint(rows: Array<{ id: bigint; total_working_hours: unknown; overtime: unknown; late_early: unknown; overtime_status: string; policy_version: string | null; calculation_details: unknown; requires_review: boolean; review_status?: string }>) {
  return createHash('sha256').update(JSON.stringify([...rows].sort((a,b) => a.id < b.id ? -1 : 1).map(r => [String(r.id), String(r.total_working_hours), String(r.overtime), String(r.late_early), r.overtime_status, (r as any).review_status ?? 'NONE', r.policy_version, r.requires_review, (r.calculation_details as Record<string, unknown> | null)?.fingerprint]))).digest('hex')
}

function validatePeriod(period: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw AppError.badRequest('Kỳ lương phải có dạng YYYY-MM hợp lệ')
  const [year, month] = period.split('-').map(Number)
  if (year < 2000 || year > 2100) throw AppError.badRequest('Năm phải từ 2000 đến 2100')
  return { year, month, start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 1)) }
}

export async function finalizePeriod(period: string, actorUserId?: string, actorRole?: string) {
  const bounds = validatePeriod(period)
  const actor = { id: actorUserId, role: actorRole }
  if (!['ADMIN', 'MANAGER'].includes(actorRole || '')) throw AppError.forbidden()

  const employeeScope = await getEmployeeScope(actor, 'manage')
  const pendingRecords = await prisma.payrollRecord.findMany({ where: { payroll_period: period, status: 'PENDING', employee: employeeScope } })
  for (const record of pendingRecords) assertResolvedPayroll(record)
  await aggregateDailyAttendance(bounds.month, bounds.year, undefined, undefined, employeeScope)
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${period}`}))`
    await assertAggregationHealthy(tx, period)
    const currentScope = await getEmployeeScope(actor, 'manage', tx)
    const allRows = await tx.payrollRecord.findMany({ where: { payroll_period: period, employee: currentScope }, include: { employee: { include: { users: { include: { roles: true } }, department: true, position: true } } } })
    const rows = allRows.filter(row => row.status === 'PENDING')
    if (!rows.length) throw AppError.badRequest('Chưa có bảng lương thuộc quyền được chốt')
    for (const row of rows) if (actorRole !== 'ADMIN') {
      assertCannotModifySelfControlData(actor, row.employee.user_id, 'chốt lương của mình')
      assertCannotModifyOtherManager(actor, row.employee, 'chốt lương')
    }
    const lockedRows = await findAttendanceLocks(
      { workDate: { gte: bounds.start, lt: bounds.end }, isLocked: true },
      tx
    )
    const lockedWorkDates = lockedRows.map((l: { work_date: Date }) => l.work_date)
    const periodPolicy = await policyForPeriod(period, tx)
    const pending = await countUnapprovedDailySummaries(
      { employeeIds: rows.map(r => r.employeeId), workDate: { gte: bounds.start, lt: bounds.end } },
      tx
    )
    const pendingAdjustments = await countPendingAttendanceAdjustments(
      { employeeIds: rows.map(r => r.employeeId), workDate: { gte: bounds.start, lt: bounds.end } },
      tx
    )
    if (pendingAdjustments) throw AppError.conflict('Còn khoản OT/phạt chờ duyệt trước khi chốt lương')
    if (pending) throw AppError.conflict('Còn ngày công chưa được chốt (APPROVED) hoặc cần xác minh trước khi chốt lương')

    const empIds = rows.map(r => r.employeeId)
    const [allSources, allShifts, allAdjustments] = await Promise.all([
      findDailyAttendanceSummaries({ employeeIds: empIds, workDate: { gte: bounds.start, lt: bounds.end } }, false, tx),
      getEmployeeShiftsForDateRange(empIds, bounds.start, bounds.end, tx),
      findAttendanceAdjustments({ employeeIds: empIds, workDate: { gte: bounds.start, lt: bounds.end } }, false, tx),
    ])
    assertOvernightSummariesCurrent(allSources, allShifts)

    for (const row of rows.filter(r => r.status === 'PENDING')) {
      const source = allSources.filter(s => s.employee_id === row.employeeId)
      const overrides = payrollOverrides(row)
      if (overrides.legacy || overrides.fields.working_hours || overrides.fields.hourly_rate) throw AppError.conflict('Phiếu cũ có giờ công hoặc đơn giá chỉnh tay; cần đối chiếu dữ liệu trước khi chốt')
      if (requiresHoursReconciliation(overrides.fields, overrides.legacy, workingHoursFingerprint(source))) throw AppError.conflict('Công chỉnh tay cần đối chiếu với nguồn mới trước khi chốt lương')
      if (source.some(s => !lockedWorkDates.some(date => +date === +s.work_date) && s.policy_version !== attendancePolicyVersion(s.work_date.toISOString().slice(0, 10)))) throw AppError.conflict('Cần tổng hợp lại ngày công theo chính sách đúng ngày hiệu lực')
      if (source.some(s => { const details = s.calculation_details as Record<string, unknown> | null; return details && !details.off && +new Date(String(details.scheduledEnd)) > Date.now() })) throw AppError.conflict('Còn ca chưa kết thúc, bao gồm ca qua đêm; chưa thể chốt lương')
      const shifts = allShifts.filter(s => s.employee_id === row.employeeId)
      for (const s of shifts) {
        const { end: shiftEnd, off, isZeroDuration } = shiftBounds(vnDay(s.work_date), { ...s, start_time: s.start_time ?? s.work_shifts?.start_time, end_time: s.end_time ?? s.work_shifts?.end_time })
        if (!off && !isZeroDuration && +shiftEnd > Date.now()) {
          throw AppError.conflict('Còn ca chưa kết thúc, bao gồm ca qua đêm; chưa thể chốt lương')
        }
      }
      const approvedDateSet = new Set(source.filter(s => (s as any).review_status === 'APPROVED').map(s => vnDay(s.work_date)))
      const eligibleAdjustments = allAdjustments.filter(a => a.employee_id === row.employeeId && a.status === 'APPROVED' && approvedDateSet.has(vnDay(a.work_date)))
      const rowDetails = (row.calculation_details as Record<string, any> | null) || {}
      if (rowDetails.needs_recalculation) {
        throw AppError.conflict('Dữ liệu công/khoản đã được mở khóa hoặc sửa đổi; cần tính lại bảng lương trước khi chốt')
      }
      if (rowDetails.adjustment_fingerprint !== adjustmentFingerprint(eligibleAdjustments)) {
        throw AppError.conflict('Các khoản OT/phạt đã thay đổi; cần tính lại lương')
      }
      if (rowDetails.source_fingerprint !== summaryFingerprint(source)) {
        throw AppError.conflict('Công/OT đã thay đổi sau lần tính lương; cần tính lại hoặc rà soát phiếu chỉnh tay trước khi chốt')
      }
      if (!overrides.fields.hourly_rate && Number(row.hourly_rate) !== monthlyHourlyRate(row.employee, period, row.hourly_rate)) {
        throw AppError.conflict('Mức lương giờ nhân viên đã thay đổi; cần tính lại bảng lương trước khi chốt')
      }
      assertResolvedPayroll(row)
      if (!hasMultiplierSnapshot(row)) {
        throw AppError.conflict('Thiếu snapshot hệ số lương; cần tính lại bảng lương trước khi chốt')
      }
      await tx.payrollRecord.update({ where: { id: row.id }, data: { calculation_details: {
        ...((row.calculation_details as Prisma.JsonObject | null) || {}),
        applied_policy_snapshot: appliedPolicySnapshot(periodPolicy, Number(row.overtime_rate), Number(row.late_penalty_rate), eligibleAdjustments),
      } } })
    }
    if (rows.some(r => (r.calculation_details as Record<string, unknown> | null)?.policy !== ATTENDANCE_POLICY_VERSION)) throw AppError.conflict('Cần tính lại bảng lương cũ theo chính sách đã chốt')

    // Kiểm tra độc lập ngày kết thúc kỳ: Ngày cuối cùng của tháng phải qua hết (sang ngày 1 tháng sau) mới được chốt định kỳ
    const now = new Date()
    const todayVN = vnDay(now)
    const periodEndVN = `${period}-${String(new Date(bounds.year, bounds.month, 0).getDate()).padStart(2, '0')}`
    if (todayVN <= periodEndVN) {
      throw AppError.conflict('Kỳ lương chưa kết thúc. Chỉ có thể chốt sau khi ngày làm việc cuối cùng của kỳ đã kết thúc (sang ngày 1 tháng sau) hoặc dùng quy trình quyết toán sớm.')
    }

    await tx.payrollRecord.updateMany({ where: { id: { in: rows.map(r => r.id) }, status: 'PENDING' }, data: { status: 'FINALIZED' } })
    await tx.auditLog.create({ data: { userId: actorUserId, action: 'FINALIZE_PAYROLL_PERIOD', target_table: 'payroll_records', record_id: period, new_values: { period } } })
  }, { maxWait: 20000, timeout: 60000 })
  return list(period, undefined, { id: actorUserId, role: actorRole })
}

async function settlementImpact(tx: Prisma.TransactionClient, employeeId: string, cutoffDate: string, periodEnd: Date) {
  const nextDay = new Date(`${cutoffDate}T00:00:00Z`)
  nextDay.setUTCDate(nextDay.getUTCDate() + 1)
  const cutoffDayVN = new Date(`${cutoffDate}T00:00:00+07:00`)
  const [attendanceData, shifts] = await Promise.all([
    getSettlementLogsAndSummaries(employeeId, cutoffDate, cutoffDayVN, tx, nextDay.toISOString().slice(0, 10)),
    getEmployeeShiftsForEarlySettlement(employeeId, tx),
  ])
  const { logs, summaries, adjustments } = attendanceData
  const schedule = shifts.map(s => ({ ...s, start_time: s.start_time ?? s.work_shifts?.start_time, end_time: s.end_time ?? s.work_shifts?.end_time }))
  const prepared = prepareAttendance(logs, schedule)
  const pairedDates = new Map(prepared.pairing.pairs.flatMap(pair => [[pair.inId, pair.workDate], [pair.outId, pair.workDate]] as [string, string][]))
  const scanDates = logs.filter(log => log.status === 'VALID').map(log => pairedDates.get(String(log.id)) ?? (log.work_date ? log.work_date.toISOString().slice(0, 10) : prepared.workDate(log.event_time))).filter(date => date > cutoffDate)
  const worked = summaries.filter(s => Number(s.total_working_hours) > 0 || Number(s.overtime) > 0 || Number(s.overtime_candidate_hours) > 0)
  const approved = adjustments.filter(a => a.status === 'APPROVED')
  const conflictDates = [...new Set([
    ...scanDates,
    ...worked.map(s => s.work_date.toISOString().slice(0, 10)),
    ...approved.map(a => a.work_date.toISOString().slice(0, 10)),
  ])].sort()
  return {
    blocked: conflictDates.length > 0,
    conflict_dates: conflictDates,
    worked_hours_after_cutoff: worked.reduce((sum, s) => sum + Number(s.total_working_hours), 0),
    approved_adjustments_after_cutoff: approved.length,
    shift_dates_after_cutoff: [...new Set(shifts.filter(s => s.work_date >= nextDay).map(s => s.work_date.toISOString().slice(0, 10)))].sort(),
    adjustments_to_remove: adjustments.filter(a => a.work_date < periodEnd).map(a => ({ date: a.work_date.toISOString().slice(0, 10), kind: a.kind, status: a.status, hours: Number(a.hours), amount: Number(a.amount) })),
  }
}

export async function previewEarlySettlement(data: EarlySettlementDto, actorUserId?: string, actorRole?: string) {
  if (!['ADMIN', 'MANAGER'].includes(actorRole || '')) throw AppError.forbidden()
  const bounds = validatePeriod(data.period)
  if (data.cutoffDate.slice(0, 7) !== data.period || data.cutoffDate > vnDay(new Date())) throw AppError.badRequest('Ngày quyết toán phải thuộc kỳ và không ở tương lai')
  const employee = await findEmployeeByIdOrCode(data.employeeId)
  if (!employee) throw AppError.notFound('Không tìm thấy nhân viên')
  await assertCanManageEmployee({ id: actorUserId, role: actorRole }, employee.id)
  return settlementImpact(prisma, employee.id, data.cutoffDate, bounds.end)
}

export async function finalizeEarlySettlement(
  data: EarlySettlementDto,
  actorUserId?: string,
  actorRole?: string
) {
  const { employeeId, period, cutoffDate, reason } = data
  if (!['ADMIN', 'MANAGER'].includes(actorRole || '')) throw AppError.forbidden()
  const bounds = validatePeriod(period)
  if (cutoffDate.slice(0, 7) !== period) {
    throw AppError.badRequest('Ngày quyết toán (cutoffDate) phải thuộc kỳ lương đã chọn')
  }
  const now = new Date()
  const todayVN = vnDay(now)
  if (cutoffDate > todayVN) {
    throw AppError.badRequest('Không thể quyết toán sớm cho ngày trong tương lai')
  }

  const actor = { id: actorUserId, role: actorRole }
  const emp = await findEmployeeByIdOrCode(employeeId)
  if (!emp) throw AppError.notFound('Không tìm thấy nhân viên')
  await assertCanManageEmployee(actor, emp.id)
  if (actorRole !== 'ADMIN') {
    assertCannotModifySelfControlData(actor, emp.user_id, 'quyết toán lương của mình')
    assertCannotModifyOtherManager(actor, emp, 'quyết toán lương')
  }

  // 1. Tổng hợp công từ đầu kỳ đến ngày cutoffDate
  const priorRecord = await prisma.payrollRecord.findFirst({ where: { payroll_period: period, employeeId: emp.id } })
  assertResolvedPayroll(priorRecord)
  await aggregateDailyAttendance(bounds.month, bounds.year, emp.id, undefined)
  const policy = await policyForPeriod(period)

  // 2. Thực hiện transaction quyết toán sớm
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${payrollPeriodLockKey(period)}))`
    await assertAggregationHealthy(tx, period)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${employeeLockKey(emp.id)}))`
    await assertCanManageEmployee(actor, emp.id, tx)

    const record = await tx.payrollRecord.findFirst({
      where: { payroll_period: period, employeeId: emp.id },
      include: { employee: true },
    })
    if (!record) throw AppError.notFound('Chưa tạo phiếu lương cho nhân viên trong kỳ này')
    if (['FINALIZED', 'CONFIRMED', 'PAID'].includes(record.status)) {
      throw AppError.conflict('Phiếu lương của nhân viên đã ở trạng thái chốt hoặc đã thanh toán')
    }
    assertResolvedPayroll(record)
    const oldOverrides = payrollOverrides(record)
    if (oldOverrides.legacy || oldOverrides.fields.working_hours || oldOverrides.fields.hourly_rate) throw AppError.conflict('Phiếu cũ có giờ công hoặc đơn giá chỉnh tay; cần đối chiếu dữ liệu trước khi chốt')
    if (!hasMultiplierSnapshot(record) && !policy) throw AppError.conflict('Chưa có chính sách hệ số được xác minh cho kỳ này')

    const cutoffDateUtc = new Date(`${cutoffDate}T00:00:00Z`)
    const cutoffDateNextDay = new Date(+cutoffDateUtc + 86400000)

    const impact = await settlementImpact(tx, emp.id, cutoffDate, bounds.end)
    if (impact.blocked) throw AppError.conflict(`Còn công thực tế hoặc khoản đã duyệt sau ngày quyết toán: ${impact.conflict_dates.join(', ')}. Cần đối soát trước khi quyết toán.`)

    // Kiểm tra các khoản chưa duyệt hoặc ngày cần review trước cutoffDate
    const pendingSummaries = await countUnapprovedDailySummaries({
      employeeId: emp.id,
      workDate: { gte: bounds.start, lt: cutoffDateNextDay },
    }, tx)
    if (pendingSummaries > 0) {
      throw AppError.conflict('Còn ngày công cần xác minh hoặc OT chờ duyệt trước ngày quyết toán')
    }

    const pendingAdjustments = await countPendingAttendanceAdjustments({
      employeeId: emp.id,
      workDate: { gte: bounds.start, lt: cutoffDateNextDay },
    }, tx)
    if (pendingAdjustments > 0) {
      throw AppError.conflict('Còn khoản phạt/OT chờ duyệt trước ngày quyết toán')
    }

    const shiftsBeforeCutoff = await getEmployeeShiftsBeforeCutoff(emp.id, bounds.start, cutoffDateNextDay, tx)
    for (const s of shiftsBeforeCutoff) {
      const { end, off, isZeroDuration } = shiftBounds(vnDay(s.work_date), { ...s, start_time: s.start_time ?? s.work_shifts?.start_time, end_time: s.end_time ?? s.work_shifts?.end_time })
      if (!off && !isZeroDuration && +end > Date.now()) throw AppError.conflict('Còn ca chưa kết thúc; chưa thể quyết toán')
    }

    const settlementSummaries = await findDailyAttendanceSummaries({ employeeId: emp.id, workDate: { gte: bounds.start, lt: cutoffDateNextDay } }, false, tx)
    assertOvernightSummariesCurrent(settlementSummaries, shiftsBeforeCutoff)
    const settlementOverrides = payrollOverrides(record)
    if (requiresHoursReconciliation(settlementOverrides.fields, settlementOverrides.legacy, workingHoursFingerprint(settlementSummaries))) {
      throw AppError.conflict('Công chỉnh tay cần đối chiếu với nguồn mới trước khi chốt lương')
    }

    const removedAdjustments = await findAttendanceAdjustments({ employeeId: emp.id, workDate: { gte: cutoffDateNextDay, lt: bounds.end } }, false, tx)
    const tomorrow = new Date(`${todayVN}T00:00:00Z`)
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
    const futurePeriodStart = new Date(Math.max(+bounds.end, +tomorrow))

    // Xóa/hủy các ca làm việc và tổng hợp tương lai sau cutoffDate của nhân viên này qua shifts module contract
    const { shiftsInPeriod, futureShifts } = await purgeShiftsForEarlySettlement(
      emp.id,
      cutoffDateNextDay,
      bounds.end,
      futurePeriodStart,
      tx
    )
    await purgeAttendanceForEarlySettlement(emp.id, { gte: cutoffDateNextDay, lt: bounds.end }, tx)

    // Gọi lại logic tính toán của generate cho riêng nhân viên đó trong cùng transaction đến cutoffDate
    const summaries = settlementSummaries
    const approvedSummaries = summaries.filter(s => (s as any).review_status === 'APPROVED')
    const approvedDateSet = new Set(approvedSummaries.map(s => vnDay(s.work_date)))
    const adjustments = await findAttendanceAdjustments({
      employeeId: emp.id,
      workDate: { gte: bounds.start, lt: cutoffDateNextDay },
    }, false, tx)
    const approved = adjustments.filter(a => a.status === 'APPROVED' && approvedDateSet.has(vnDay(a.work_date)))
    const overrides = payrollOverrides(record)
    const basis = workingHoursFingerprint(summaries)
    const requires_reconciliation = requiresHoursReconciliation(overrides.fields, overrides.legacy, basis)
    const source_working_hours = summaries.reduce((n, row) => n + Number(row.total_working_hours), 0)
    const total_working_hours = overrides.fields.working_hours?.value ?? source_working_hours
    const total_late_early = approved.filter(a => a.kind === 'LATE_EARLY').reduce((n, a) => n + Number(a.hours), 0)
    const total_overtime = approved.filter(a => a.kind === 'OVERTIME').reduce((n, a) => n + Number(a.hours), 0)
    const total_absence_penalty = approved.filter(a => a.kind === 'ABSENCE').reduce((n, a) => n + Number(a.amount), 0)
    const hourly_rate = overrides.fields.hourly_rate?.value ?? monthlyHourlyRate(record.employee, period, record.hourly_rate)
    const allowance = Number(record.allowance ?? 1500000)
    const overtime_rate = Number(record.overtime_rate ?? policy!.overtime_rate)
    const late_penalty_rate = Number(record.late_penalty_rate ?? policy!.late_early_penalty)

    const net_salary = calculateNetSalary({
      hourly_rate,
      total_working_hours,
      total_overtime,
      total_late_early,
      allowance,
      overtime_rate,
      late_early_penalty: late_penalty_rate,
      total_absence_penalty,
    })

    // Cập nhật phiếu lương sang FINALIZED kèm thông tin quyết toán sớm và các số liệu tính toán lại
    const existingDetails = (record.calculation_details as Record<string, unknown> | null) || {}
    const updated = await tx.payrollRecord.update({
      where: { id: record.id },
      data: {
        hourly_rate,
        total_working_hours,
        total_overtime,
        total_late_early,
        total_absence_penalty,
        allowance,
        net_salary,
        overtime_rate,
        late_penalty_rate,
        status: 'FINALIZED',
        calculation_details: {
          ...existingDetails,
          rate_snapshot_status: 'MULTIPLIER',
          manual: false,
          field_overrides: overrides.fields,
          legacy_manual_unresolved: overrides.legacy,
          requires_reconciliation,
          source_working_hours,
          hours_source_fingerprint: basis,
          source_fingerprint: summaryFingerprint(summaries),
          adjustment_fingerprint: adjustmentFingerprint(approved),
          approved_absence_count: approvedAbsenceCount(approved, shiftsBeforeCutoff, summaries, cutoffDateNextDay.toISOString().slice(0, 10)),
          applied_policy_snapshot: appliedPolicySnapshot(policy, overtime_rate, late_penalty_rate, approved),
          early_settlement: {
            is_early_settlement: true,
            cutoff_date: cutoffDate,
            reason: reason.trim(),
            finalized_by: actorUserId,
            finalized_at: now.toISOString(),
          },
        },
      },
    })

    const previousEmployeeStatus = record.employee.status
    await terminateEmployee(emp.id, tx)

    await tx.auditLog.create({
      data: {
        userId: actorUserId,
        action: 'FINALIZE_EARLY_SETTLEMENT',
        target_table: 'payroll_records',
        record_id: String(record.id),
        old_values: { employee_status: previousEmployeeStatus, removed_adjustments: JSON.parse(JSON.stringify(removedAdjustments, (_key, value) => typeof value === 'bigint' ? String(value) : value)), removed_shifts: JSON.parse(JSON.stringify([...shiftsInPeriod, ...futureShifts], (_key, value) => typeof value === 'bigint' ? String(value) : value)) },
        new_values: {
          employeeId: emp.id,
          period,
          cutoffDate,
          total_working_hours,
          net_salary,
          reason: reason.trim(),
          employee_status: 'TERMINATED',
        },
      },
    })

    return updated
  })
}

export async function unlockPeriod(period: string, actorUserId?: string, actorUser?: { id?: string; role?: string }) {
  validatePeriod(period)
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${period}`}))`
    const rows = await tx.payrollRecord.findMany({ where: { payroll_period: period } })
    const eligible = rows.filter(row => !(row.calculation_details as Record<string, any> | null)?.early_settlement?.is_early_settlement)
    if (eligible.some(row => row.status === 'PAID')) throw AppError.conflict('Kỳ đã trả cần quy trình điều chỉnh riêng, không được ghi đè')
    for (const row of eligible) if ((row.calculation_details as Record<string, unknown> | null)?.rate_snapshot_status === 'UNRESOLVED') assertResolvedPayroll(row)
    await tx.payrollRecord.updateMany({ where: { id: { in: eligible.map(row => row.id) } }, data: { status: 'PENDING' } })
    await tx.auditLog.create({ data: { userId: actorUserId, action: 'UNLOCK_PAYROLL_PERIOD', target_table: 'payroll_records', record_id: period, new_values: { period } } })
  })
  return list(period, undefined, actorUser ?? (actorUserId ? { id: actorUserId, role: 'ADMIN' } : undefined))
}

export async function generate(payroll_period: string, employeeId?: string, actorUserId?: string, actorUser?: { id?: string; role?: string }) {
  const { year, month, start, end } = validatePeriod(payroll_period)
  const calculatedAt = new Date()
  const today = vnDay(calculatedAt)
  // Current-day attendance is not eligible until the following Vietnamese day.
  const calculationEnd = new Date(Math.min(+end, +new Date(`${today}T00:00:00Z`)))
  const calculationRange = calculationEnd > start ? {
    start_date: start.toISOString().slice(0, 10),
    end_date: new Date(+calculationEnd - 86400000).toISOString().slice(0, 10),
    as_of: calculatedAt.toISOString(),
    is_partial: payroll_period === today.slice(0, 7),
  } : null
  if (payroll_period > today.slice(0, 7)) throw AppError.badRequest('Không tính lương cho kỳ tương lai')
  if (!actorUser || !['ADMIN', 'MANAGER'].includes(actorUser.role || '')) throw AppError.forbidden()
  const employeeScope = await getEmployeeScope(actorUser, 'manage')
  if (employeeId) await assertCanManageEmployee(actorUser, employeeId)
  const priorRecords = await prisma.payrollRecord.findMany({ where: { payroll_period, employee: employeeId ? { AND: [employeeScope, buildIdOrCodeWhere(employeeId)] } : employeeScope } })
  for (const record of priorRecords) if (record.status === 'PENDING') assertResolvedPayroll(record)
  await aggregateDailyAttendance(month, year, employeeId, undefined, employeeScope)
  const policy = await policyForPeriod(payroll_period)
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${payroll_period}`}))`
    const currentScope = await getEmployeeScope(actorUser, 'manage', tx)
    if (employeeId) await assertCanManageEmployee(actorUser, employeeId, tx)
    const employees = await findEmployeesWithFilter({
      AND: [
        currentScope,
        employeeId ? buildIdOrCodeWhere(employeeId) : {
          OR: [
            { status: 'ACTIVE' },
            { daily_attendance_summary: { some: { work_date: { gte: start, lt: calculationEnd } } } },
          ],
        },
      ],
    }, { includeUsersAndRoles: true }, tx)
    const employeeIds = employees.map(emp => emp.id)
    const [existingRecords, allSummaries, allAdjustments, allShifts] = employeeIds.length ? await Promise.all([
      tx.payrollRecord.findMany({ where: { payroll_period, employeeId: { in: employeeIds } } }),
      findDailyAttendanceSummaries({ employeeIds, workDate: { gte: start, lt: calculationEnd } }, false, tx),
      findAttendanceAdjustments({ employeeIds, workDate: { gte: start, lt: calculationEnd }, status: 'APPROVED' }, false, tx),
      getEmployeeShiftsForDateRange(employeeIds, start, calculationEnd, tx),
    ]) : [[], [], [], []]
    const { summaries: elapsedSummaries, shifts: elapsedShifts } = elapsedPayrollSources(allSummaries, allShifts, start, calculationEnd, calculatedAt)
    assertOvernightSummariesCurrent(elapsedSummaries.filter(summary => summary.review_status === 'APPROVED'), elapsedShifts)
    const writes: PayrollBatchRow[] = []
    const employeesById = new Map(employees.map(emp => [emp.id, emp]))
    for (const emp of employees) {
      const empCreatedDay = emp.createdAt ? vnDay(emp.createdAt) : null
      const periodEndDay = vnDay(end)
      if (empCreatedDay && empCreatedDay >= periodEndDay) {
        continue // Bỏ qua nhân viên tạo hồ sơ sau kỳ tính lương
      }

      const existing = existingRecords.find(record => record.employeeId === emp.id) ?? null
      if (existing && ['FINALIZED', 'CONFIRMED', 'PAID'].includes(existing.status)) {
        if (employeeId) throw AppError.conflict('Kỳ lương đã khóa/đã trả')
        continue
      }
      assertResolvedPayroll(existing)
      if ((!existing || !hasMultiplierSnapshot(existing)) && !policy) throw AppError.conflict('Chưa có chính sách hệ số được xác minh cho kỳ này')
      const summaries = elapsedSummaries.filter(summary => summary.employee_id === emp.id)
      const approvedSummaries = summaries.filter(s => (s as any).review_status === 'APPROVED')
      const approvedDateSet = new Set(approvedSummaries.map(s => vnDay(s.work_date)))
      const adjustments = allAdjustments.filter(adjustment => adjustment.employee_id === emp.id)
      const approved = adjustments.filter(a => a.status === 'APPROVED' && approvedDateSet.has(vnDay(a.work_date)))
      const overrides = payrollOverrides(existing)
      const basis = workingHoursFingerprint(approvedSummaries)
      const requires_reconciliation = false
      const source_working_hours = approvedSummaries.reduce((n, row) => n + Number(row.total_working_hours), 0)
      const total_working_hours = source_working_hours
      const total_late_early = approved.filter(a => a.kind === 'LATE_EARLY').reduce((n, a) => n + Number(a.hours), 0)
      const total_overtime = approved.filter(a => a.kind === 'OVERTIME').reduce((n, a) => n + Number(a.hours), 0)
      const total_absence_penalty = approved.filter(a => a.kind === 'ABSENCE').reduce((n, a) => n + Number(a.amount), 0)
      const hourly_rate = sourceHourlyRate(emp, payroll_period, existing?.hourly_rate, Boolean(overrides.fields.hourly_rate))
      const allowance = existing ? Number(existing.allowance) : 1500000
      const overtime_rate = Number(existing?.overtime_rate ?? policy!.overtime_rate)
      const late_penalty_rate = Number(existing?.late_penalty_rate ?? policy!.late_early_penalty)
      const net_salary = calculateNetSalary({ hourly_rate, total_working_hours, total_overtime, total_late_early, allowance,
        overtime_rate, late_early_penalty: late_penalty_rate, total_absence_penalty })
      const data = { hourly_rate, total_working_hours, total_overtime, total_late_early, total_absence_penalty, allowance, net_salary,
        overtime_rate, late_penalty_rate, status: 'PENDING' as const, calculation_details: {
          manual: false, field_overrides: {}, legacy_manual_unresolved: false, requires_reconciliation,
          previous_manual_overrides: overrides.legacy || overrides.fields.working_hours || overrides.fields.hourly_rate ? { fields: overrides.fields, legacy: overrides.legacy, hourly_rate: Number(existing?.hourly_rate), total_working_hours: Number(existing?.total_working_hours) } : (existing?.calculation_details as Record<string, any> | null)?.previous_manual_overrides ?? null,
          rate_snapshot_status: 'MULTIPLIER',
          source_working_hours, hours_source_fingerprint: basis, needs_recalculation: false,
          reason: (existing?.calculation_details as Record<string, any> | null)?.reason ?? null,
          policy: ATTENDANCE_POLICY_VERSION, policy_id: policy?.id ?? null, generated_at: calculatedAt.toISOString(), calculation_range: calculationRange,
          source_fingerprint: summaryFingerprint(summaries), adjustment_fingerprint: adjustmentFingerprint(approved),
          adjustment_ids: approved.map(a => String(a.id)), summary_ids: approvedSummaries.map(s => String(s.id)),
          overtime_rate, late_penalty_rate,
          approved_absence_count: approvedAbsenceCount(approved, elapsedShifts.filter(s => s.employee_id === emp.id), summaries, calculationEnd.toISOString().slice(0, 10)),
          applied_policy_snapshot: appliedPolicySnapshot(policy, overtime_rate, late_penalty_rate, approved),
          pending_review_days: summaries.filter(s => (s as any).review_status !== 'APPROVED').map(s => s.work_date.toISOString().slice(0, 10)),
        } }
      writes.push({ employeeId: emp.id, payroll_period, ...data })
    }
    const results = await writePayrollBatch(tx, writes)
    await tx.auditLog.create({ data: { userId: actorUserId, action: 'GENERATE_PAYROLL', target_table: 'payroll_records', record_id: payroll_period,
      new_values: { employee_count: results.length, employeeId: employeeId || 'ALL', calculation_range: calculationRange } } })
    return results.map(record => formatPayrollRecord({ ...record, can_edit: true, employee: employeesById.get(record.employeeId) }))
  }, { timeout: 60000, maxWait: 20000 })
}
