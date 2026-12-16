import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { formatShiftTime } from '../../shifts/public.js';
import { getAssistantDataPort } from './assistant.data-port.js';
import type { AssistantCitation, AssistantToolExecutionResult } from '../assistant.types.js';
import { canReadManagementData, canReadPersonalData } from '../security/assistant.access.js';
import { forbiddenOutcome, invalidArgsOutcome } from '../security/assistant.rules.js';
import { MANAGED_PERSONAL_TOOLS } from './assistant.tool-catalog.js';
import { round2 } from './assistant.numbers.js';
import { addDaysIso, resolveDateRange, vnToday } from '../conversation/assistant.time.js';
import {
  attendanceSummaryArgsSchema, dateRangeArgsSchema, employeeSearchSchema, MAX_ATTENDANCE_RANGE_DAYS, MAX_DETAIL_ITEMS,
  payrollCalculationRangeSchema, payrollDetailArgsSchema,
} from './assistant.tool-schemas.js';

const MAX_SCHEDULE_RANGE_DAYS = 31;

function extractCompactShiftCheck(
  date: string,
  details: unknown,
): {
  actualWorkedHours: number | null;
  actualWorkedSeconds: number | null;
  scheduledHours: number | null;
  meetsMinimumShift: boolean | null;
  minimumRatio: '2/3' | '1/2';
} {
  const minimumRatio: '2/3' | '1/2' = date >= '2026-10-29' ? '2/3' : '1/2';
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    return {
      actualWorkedHours: null,
      actualWorkedSeconds: null,
      scheduledHours: null,
      meetsMinimumShift: null,
      minimumRatio,
    };
  }
  const rec = details as Record<string, unknown>;
  const actualSec =
    typeof rec.actualWorkedSecondsInShift === 'number'
      ? rec.actualWorkedSecondsInShift
      : typeof rec.actual_worked_seconds_in_shift === 'number'
        ? rec.actual_worked_seconds_in_shift
        : null;
  const scheduledSec =
    typeof rec.scheduledShiftSeconds === 'number'
      ? rec.scheduledShiftSeconds
      : typeof rec.scheduled_shift_seconds === 'number'
        ? rec.scheduled_shift_seconds
        : null;
  const meets =
    typeof rec.meetsMinimumShift === 'boolean'
      ? rec.meetsMinimumShift
      : typeof rec.meets_minimum_shift === 'boolean'
        ? rec.meets_minimum_shift
        : actualSec !== null && scheduledSec !== null && scheduledSec > 0
          ? date >= '2026-10-29'
            ? actualSec * 3 >= scheduledSec * 2
            : actualSec * 2 >= scheduledSec
          : null;

  return {
    actualWorkedHours: actualSec !== null ? round2(actualSec / 3600) : null,
    actualWorkedSeconds: actualSec,
    scheduledHours: scheduledSec !== null ? round2(scheduledSec / 3600) : null,
    meetsMinimumShift: meets,
    minimumRatio,
  };
}

function unlinkedProfileOutcome(): AssistantToolExecutionResult {
  return {
    isError: false,
    payload: {
      scope: 'SELF',
      linked: false,
      message: 'Tài khoản hiện tại chưa liên kết với hồ sơ nhân viên đang hoạt động.',
    },
    citations: [],
  };
}

export async function executePersonalTool(
  toolName: string, argsObj: object, actor: AuthUser,
): Promise<AssistantToolExecutionResult | undefined> {
  const role = (actor?.role || '').toUpperCase();
  const selfBase = canReadManagementData(role) ? '/app/manager' : '/app/employee';
  const personalTool = Object.hasOwn(MANAGED_PERSONAL_TOOLS, toolName)
    ? MANAGED_PERSONAL_TOOLS[toolName as keyof typeof MANAGED_PERSONAL_TOOLS] : toolName;
  if (personalTool === 'get_my_attendance_summary' || personalTool === 'get_my_payroll_detail' ||
    personalTool === 'get_my_schedule') {
    if (!canReadPersonalData(role) || !actor?.id) {
      return forbiddenOutcome();
    }
    const managedLookup = personalTool !== toolName;
    if (managedLookup && !canReadManagementData(role)) return forbiddenOutcome();

    const port = getAssistantDataPort();
    const today = vnToday();
    const search = managedLookup ? employeeSearchSchema.safeParse((argsObj as Record<string, unknown>).employee) : undefined;
    if (search && !search.success) return invalidArgsOutcome('Cần nhập tên hoặc mã nhân viên.');
    const matches = search?.success ? await port.findEmployeeProfiles({ id: actor.id, role }, search.data) : undefined;
    if (matches && matches.length !== 1) {
      return {
        isError: false,
        payload: { found: false, ambiguous: matches.length > 1,
          candidates: matches.slice(0, 5).map(({ employeeCode, department }) => ({ employeeCode, department })) },
        citations: [],
      };
    }
    const target = matches?.[0];
    const subject = target ? { employeeCode: target.employeeCode, fullName: target.fullName } : undefined;
    const detailPath = target ? `/app/manager/employees/${target.employeeUuid}` : null;

    if (personalTool === 'get_my_attendance_summary') {
      const parsed = attendanceSummaryArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return invalidArgsOutcome(parsed.error.issues[0]?.message || 'Tham số khoảng ngày không hợp lệ.');
      }
      const rangeRes = resolveDateRange(
        parsed.data.from,
        parsed.data.to,
        `${today.slice(0, 7)}-01`,
        today,
        MAX_ATTENDANCE_RANGE_DAYS,
      );
      if (!rangeRes.ok) {
        return invalidArgsOutcome(rangeRes.message);
      }

      const identity = target ?? await port.resolveEmployeeIdentity(actor.id);
      if (!identity) {
        return unlinkedProfileOutcome();
      }

      const rows = await port.getDailySummaries(
        {
          employeeId: identity.employeeUuid,
          startDate: rangeRes.effectiveRange.from,
          endDate: rangeRes.effectiveRange.to,
        },
        { id: actor.id, role },
        'read',
      );

      let workDays = 0;
      let totalWorkingHours = 0;
      let lateStatusDays = 0;
      let earlyLeaveStatusDays = 0;
      let penalizedLateEarlyHours = 0;
      let approvedOvertimeHours = 0;
      let pendingOvertimeHours = 0;
      let absentDays = 0;
      let needsReviewDays = 0;

      for (const r of rows) {
        if (r.total_working_hours > 0) workDays += 1;
        totalWorkingHours += r.total_working_hours;
        if (r.status === 'LATE' || r.status === 'LATE_AND_EARLY') lateStatusDays += 1;
        if (r.status === 'EARLY_LEAVE' || r.status === 'LATE_AND_EARLY') earlyLeaveStatusDays += 1;
        penalizedLateEarlyHours += r.late_early;
        approvedOvertimeHours += r.overtime;
        if (r.overtime_status === 'PENDING') pendingOvertimeHours += r.overtime_candidate_hours;
        if (r.is_absent || r.status === 'ABSENT') absentDays += 1;
        if (r.requires_review || r.status === 'INCOMPLETE') needsReviewDays += 1;
      }

      const sortedRows = parsed.data.metrics ? [] : [...rows].sort((a, b) => {
        const aNotable =
          a.requires_review ||
          a.is_absent ||
          a.status !== 'PRESENT' ||
          a.overtime_status === 'PENDING' ||
          a.late_early > 0 ||
          a.overtime > 0
            ? 1
            : 0;
        const bNotable =
          b.requires_review ||
          b.is_absent ||
          b.status !== 'PRESENT' ||
          b.overtime_status === 'PENDING' ||
          b.late_early > 0 ||
          b.overtime > 0
            ? 1
            : 0;
        if (bNotable !== aNotable) return bNotable - aNotable;
        return b.date.localeCompare(a.date);
      });

      const notableDays = sortedRows.slice(0, MAX_DETAIL_ITEMS).map((r) => ({
        date: r.date,
        status: r.status,
        workingHours: round2(r.total_working_hours),
        lateEarlyHours: round2(r.late_early),
        approvedOvertimeHours: round2(r.overtime),
        pendingOvertimeHours: r.overtime_status === 'PENDING' ? round2(r.overtime_candidate_hours) : 0,
        overtimeStatus: r.overtime_status,
        reviewStatus: r.review_status,
        requiresReview: r.requires_review,
        reviewReason: r.review_reason,
        policyVersion: r.policy_version,
        isAbsent: r.is_absent,
        isShiftEnded: r.is_shift_ended,
        shiftCheck: extractCompactShiftCheck(r.date, r.calculation_details),
      }));

      const periodLabel = `${rangeRes.effectiveRange.from}..${rangeRes.effectiveRange.to}`;
      const metrics = {
        workDays,
        totalWorkingHours: round2(totalWorkingHours),
        lateStatusDays,
        earlyLeaveStatusDays,
        penalizedLateEarlyHours: round2(penalizedLateEarlyHours),
        approvedOvertimeHours: round2(approvedOvertimeHours),
        pendingOvertimeHours: round2(pendingOvertimeHours),
        absentDays,
        needsReviewDays,
      };
      return {
        isError: false,
        payload: {
          scope: subject ? 'EMPLOYEE' : 'SELF',
          ...(subject ? { subject } : {}),
          linked: true,
          requestedRange: rangeRes.requestedRange,
          effectiveRange: rangeRes.effectiveRange,
          clamped: rangeRes.clamped,
          hasData: rows.length > 0,
          totalRecordCount: rows.length,
          ...(parsed.data.metrics
            ? { metrics: Object.fromEntries([...new Set([...parsed.data.metrics, 'needsReviewDays' as const])]
                .map(metric => [metric, metrics[metric]])) }
            : { metrics, notableDays, displayedCount: notableDays.length, truncated: rows.length > notableDays.length }),
        },
        citations: [
          {
            id: `attendance:${target?.employeeCode ?? 'self'}:${periodLabel}`,
            kind: 'attendance',
            label: target ? 'Bảng chấm công nhân viên' : 'Bảng chấm công của tôi',
            targetPath: detailPath ? `${detailPath}?tab=attendance` : `${selfBase}/attendance`,
            ...(target ? { subject: target.employeeCode } : {}),
            period: periodLabel,
          },
        ],
      };
    }

    if (personalTool === 'get_my_payroll_detail') {
      const parsed = payrollDetailArgsSchema.safeParse(argsObj);
      if (!parsed.success) {
        return invalidArgsOutcome(parsed.error.issues[0]?.message || 'Kỳ lương không hợp lệ (định dạng YYYY-MM).');
      }
      const period = parsed.data.period ?? today.slice(0, 7);
      const payrollCitation: AssistantCitation = {
        id: `payroll:${target?.employeeCode ?? 'self'}:${period}`,
        kind: 'payroll',
        label: `Bảng lương kỳ ${period}`,
        targetPath: detailPath ? `${detailPath}?tab=payroll&period=${period}` : `${selfBase}/payroll?period=${period}`,
        ...(target ? { subject: target.employeeCode } : {}),
        period,
      };

      const identity = target ?? await port.resolveEmployeeIdentity(actor.id);
      if (!identity) {
        const result = unlinkedProfileOutcome();
        if (canReadManagementData(role)) {
          result.citations = [{ ...payrollCitation, kind: 'navigation', label: `Mở bảng lương kỳ ${period}` }];
        }
        return result;
      }

      const rows = await port.listPayrolls(period, identity.employeeUuid, { id: actor.id, role });
      const row = rows.find((r) => r.period === period) ?? null;
      const range = payrollCalculationRangeSchema.safeParse(row?.calculation_range);

      return {
        isError: false,
        payload: {
          scope: subject ? 'EMPLOYEE' : 'SELF',
          ...(subject ? { subject } : {}),
          linked: true,
          period,
          found: Boolean(row),
          payslip: row && parsed.data.view === 'net_salary'
            ? {
                status: row.status,
                netSalary: row.net_salary,
                needsRecalculation: row.needs_recalculation,
                requiresReconciliation: row.requires_reconciliation,
              }
            : row ? {
                status: row.status,
                period: row.period,
                calculationRange: range.success ? range.data : null,
                hourlyRate: row.hourly_rate,
                totalWorkingHours: row.total_working_hours,
                approvedOvertimeHours: row.total_overtime,
                penalizedLateEarlyHours: row.total_late_early,
                approvedAbsenceCount: row.approved_absence_count,
                totalAbsencePenalty: row.total_absence_penalty,
                allowance: row.allowance,
                overtimeMultiplier: row.overtime_rate,
                latePenaltyMultiplier: row.late_penalty_rate,
                breakdown: row.breakdown ? {
                  base_salary: row.breakdown.base_salary,
                  overtime_pay: row.breakdown.overtime_pay,
                  late_early_deduction: row.breakdown.late_early_deduction,
                  absence_deduction: row.breakdown.absence_deduction,
                  allowance: row.breakdown.allowance,
                  net_salary: row.breakdown.net_salary,
                } : null,
                netSalary: row.net_salary,
                needsRecalculation: row.needs_recalculation,
                requiresReconciliation: row.requires_reconciliation,
                updatedAt: row.updated_at ?? null,
              }
            : null,
        },
        citations: [payrollCitation],
      };
    }

    // get_my_schedule
    const parsed = dateRangeArgsSchema.safeParse(argsObj);
    if (!parsed.success) {
      return invalidArgsOutcome(parsed.error.issues[0]?.message || 'Tham số khoảng ngày lịch ca không hợp lệ.');
    }
    const rangeRes = resolveDateRange(
      parsed.data.from,
      parsed.data.to,
      today,
      addDaysIso(today, 6),
      MAX_SCHEDULE_RANGE_DAYS,
    );
    if (!rangeRes.ok) {
      return invalidArgsOutcome(rangeRes.message);
    }

    const identity = target ?? await port.resolveEmployeeIdentity(actor.id);
    if (!identity) {
      return unlinkedProfileOutcome();
    }

    const employeeIds: [string] = [identity.employeeUuid];
    if (employeeIds.length !== 1 || !employeeIds[0]) {
      return unlinkedProfileOutcome();
    }

    const shifts = await port.getEmployeeShiftsByFilter({
      employeeIds,
      workDate: {
        gte: new Date(`${rangeRes.effectiveRange.from}T00:00:00.000Z`),
        lte: new Date(`${rangeRes.effectiveRange.to}T00:00:00.000Z`),
      },
    });

    const mapped = shifts
      .map((s) => {
        const date =
          s.work_date instanceof Date
            ? s.work_date.toISOString().slice(0, 10)
            : String(s.work_date).slice(0, 10);
        const isOff = (s.shift_type || '').toUpperCase() === 'OFF';
        const startTime = isOff ? null : formatShiftTime(s.start_time ?? s.work_shifts?.start_time);
        const endTime = isOff ? null : formatShiftTime(s.end_time ?? s.work_shifts?.end_time, '17:30');
        const isOvernight = !isOff && Boolean(startTime && endTime && endTime < startTime);
        return {
          date,
          shiftType: s.shift_type ?? null,
          shiftName: s.work_shifts?.shift_name ?? null,
          startTime,
          endTime,
          isOff,
          isOvernight,
          ...(isOvernight ? { overnightNote: 'Ca qua đêm được tính công theo ngày bắt đầu ca.' } : {}),
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const displayed = mapped.slice(0, MAX_DETAIL_ITEMS);
    const periodLabel = `${rangeRes.effectiveRange.from}..${rangeRes.effectiveRange.to}`;

    return {
      isError: false,
      payload: {
        scope: subject ? 'EMPLOYEE' : 'SELF',
        ...(subject ? { subject } : {}),
        linked: true,
        requestedRange: rangeRes.requestedRange,
        effectiveRange: rangeRes.effectiveRange,
        clamped: rangeRes.clamped,
        hasData: mapped.length > 0,
        totalScheduledDays: mapped.length,
        displayedCount: displayed.length,
        truncated: mapped.length > displayed.length,
        items: displayed,
      },
      citations: [
        {
          id: `schedule:${target?.employeeCode ?? 'self'}:${periodLabel}`,
          kind: 'schedule',
          label: target ? 'Lịch làm việc nhân viên' : 'Lịch làm việc của tôi',
          targetPath: detailPath ? `${detailPath}?tab=schedule` : `${selfBase}/schedule`,
          ...(target ? { subject: target.employeeCode } : {}),
          period: periodLabel,
        },
      ],
    };
  }

}
