import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { getAssistantDataPort } from './assistant.data-port.js';
import { round2 } from './assistant.numbers.js';
import type { AssistantCitation, AssistantDailySummaryRow, AssistantToolExecutionResult } from '../assistant.types.js';
import { canReadManagementData } from '../security/assistant.access.js';
import { forbiddenOutcome, invalidArgsOutcome } from '../security/assistant.rules.js';
import { resolveDateRange, vnToday } from '../conversation/assistant.time.js';
import {
  approvalsArgsSchema, dashboardArgsSchema, dashboardMetric, MAX_ATTENDANCE_RANGE_DAYS, MAX_DETAIL_ITEMS,
} from './assistant.tool-schemas.js';

function dashboardCitation(date: string): AssistantCitation {
  return {
    id: `dashboard:today:${date}`,
    kind: 'dashboard',
    label: 'Tổng quan chấm công hôm nay',
    targetPath: '/app/manager/dashboard',
    period: date,
  };
}

function isPendingSummaryRow(
  row: AssistantDailySummaryRow,
  pendingAdjDayKeys: Set<string>,
): boolean {
  if (row.review_status === 'APPROVED') return false;
  return (
    row.review_status === 'PENDING' ||
    row.requires_review ||
    row.overtime_status === 'PENDING' ||
    pendingAdjDayKeys.has(`${row.employee_id}:${row.date}`)
  );
}

export async function executeManagementTool(
  toolName: string, argsObj: object, actor: AuthUser,
): Promise<AssistantToolExecutionResult | undefined> {
  const role = (actor?.role || '').toUpperCase();
  if (toolName === 'get_today_attendance_overview') {
    if (!canReadManagementData(role) || !actor?.id) {
      return forbiddenOutcome();
    }
    const parsed = dashboardArgsSchema.safeParse(argsObj);
    if (!parsed.success) {
      return invalidArgsOutcome('Tham số không hợp lệ.');
    }

    const port = getAssistantDataPort();
    const requester = { id: actor.id, role };
    const scope = role === 'ADMIN' ? 'COMPANY' : 'DEPARTMENT';
    if (parsed.data.metrics?.length === 1 && parsed.data.metrics[0] === 'employee_count') {
      const dateStr = vnToday();
      const count = await port.countActiveEmployees(requester);
      return {
        isError: false,
        payload: { scope, dateStr, metrics: { employee_count: count } },
        citations: [{
          id: `employees:active:${dateStr}`,
          kind: 'employees',
          label: 'Nhân viên đang hoạt động',
          targetPath: role === 'ADMIN'
            ? '/app/manager/employees?status=ACTIVE'
            : '/app/manager/employees?status=ACTIVE&scope=managed',
          period: dateStr,
        }],
      };
    }

    const snapshot = await port.getTodayDashboard(requester);

    const scheduledCodes = new Set(
      snapshot.employeeList.filter((e) => e.hasShift).map((e) => e.employeeId),
    );

    // Sort logs ascending by timestamp so we evaluate ONLY the first valid CHECK_IN per scheduled employee
    const sortedLogsAsc = [...snapshot.recentLogs].sort(
      (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
    );

    const firstValidCheckInByEmp = new Map<string, (typeof sortedLogsAsc)[number]>();
    for (const log of sortedLogsAsc) {
      if (log.status !== 'VALID' || log.type !== 'CHECK_IN') continue;
      if (!scheduledCodes.has(log.employee_id)) continue;
      if (!firstValidCheckInByEmp.has(log.employee_id)) {
        firstValidCheckInByEmp.set(log.employee_id, log);
      }
    }

    const lateArrivalEmployees: string[] = [];
    for (const [employeeCode, firstCheckIn] of firstValidCheckInByEmp) {
      if (firstCheckIn.statusInfo?.label === 'Đi muộn') {
        lateArrivalEmployees.push(employeeCode);
      }
    }

    const earlyLeaveEmployees = new Set<string>();
    for (const log of sortedLogsAsc) {
      if (log.status !== 'VALID' || log.type !== 'CHECK_OUT') continue;
      if (!firstValidCheckInByEmp.has(log.employee_id)) continue;
      if (log.statusInfo?.label === 'Về sớm') {
        earlyLeaveEmployees.add(log.employee_id);
      }
    }

    const overdueAll = snapshot.alerts.overdueEmployees ?? [];
    const overdueEmployeeCodes = overdueAll.slice(0, MAX_DETAIL_ITEMS);
    const upcomingShiftNotStartedCount = Math.max(
      0,
      snapshot.punctuality.notCheckedInCount - overdueAll.length,
    );

    const context = {
      scope,
      dateStr: snapshot.dateStr,
      dateFormatted: snapshot.dateFormatted,
    };
    const describeGroup = (employeeCodes: readonly string[]) => ({
      count: employeeCodes.length,
      employeeCodes: employeeCodes.slice(0, MAX_DETAIL_ITEMS),
      truncated: employeeCodes.length > MAX_DETAIL_ITEMS,
    });
    const valuesByMetric: Record<z.infer<typeof dashboardMetric>, unknown> = {
      scheduled_count: snapshot.kpis.workingEmployeesCount,
      employee_count: snapshot.kpis.totalEmployees,
      checked_in_count: snapshot.kpis.checkInCount,
      working_count: snapshot.kpis.currentlyWorkingCount,
      checked_out_count: snapshot.kpis.checkOutCount,
      on_time_count: snapshot.punctuality.onTimeCount,
      late_arrivals: describeGroup(lateArrivalEmployees),
      early_departures: describeGroup([...earlyLeaveEmployees]),
      late_or_early_count: snapshot.punctuality.lateCount,
      not_checked_in_count: snapshot.punctuality.notCheckedInCount,
      overdue_not_checked_in: describeGroup(overdueAll),
      not_yet_started_count: upcomingShiftNotStartedCount,
    };
    const payload = parsed.data.metrics
      ? {
        ...context,
        metrics: Object.fromEntries(parsed.data.metrics.map(metric => [metric, valuesByMetric[metric]])),
      }
      : {
        ...context,
        kpis: snapshot.kpis,
        punctualityBreakdown: {
          onTimeCount: snapshot.punctuality.onTimeCount,
          lateArrivalCount: lateArrivalEmployees.length,
          earlyLeaveCount: earlyLeaveEmployees.size,
          combinedLateOrEarlyCount: snapshot.punctuality.lateCount,
        },
        notCheckedIn: {
          total: snapshot.punctuality.notCheckedInCount,
          overdueCount: overdueAll.length,
          overdueEmployeeCodes,
          overdueTruncated: overdueAll.length > overdueEmployeeCodes.length,
          upcomingShiftNotStartedCount,
        },
        shifts: snapshot.shifts.map((s) => ({
          name: s.name,
          timeRange: s.timeRange,
          count: s.count,
          liveStatus: s.liveStatus.label,
        })),
        departments: snapshot.departmentProgress.map((d) => ({
          name: d.name,
          scheduled: d.scheduled,
          total: d.total,
          pct: d.pct,
        })),
        upcomingShiftNotice: snapshot.alerts.upcomingShiftNotice,
      };
    return {
      isError: false,
      payload,
      citations: [dashboardCitation(snapshot.dateStr)],
    };
  }

  if (toolName === 'get_pending_approvals_summary') {
    if (!canReadManagementData(role) || !actor?.id) {
      return forbiddenOutcome();
    }
    const parsed = approvalsArgsSchema.safeParse(argsObj);
    if (!parsed.success) {
      return invalidArgsOutcome(parsed.error.issues[0]?.message || 'Tham số khoảng ngày không hợp lệ.');
    }
    const today = vnToday();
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

    const port = getAssistantDataPort();
    const requester = { id: actor.id, role };
    const [summaries, adjustments] = await Promise.all([
      port.getDailySummaries(
        {
          startDate: rangeRes.effectiveRange.from,
          endDate: rangeRes.effectiveRange.to,
        },
        requester,
        'manage',
      ),
      port.getPendingAdjustmentsForApproval(
        {
          startDate: rangeRes.effectiveRange.from,
          endDate: rangeRes.effectiveRange.to,
        },
        requester,
      ),
    ]);

    const pendingAdjByDayKey = new Map<string, string[]>();
    let overtimeCount = 0;
    let lateEarlyCount = 0;
    let absenceCount = 0;

    for (const adj of adjustments) {
      if (adj.kind === 'OVERTIME') overtimeCount += 1;
      else if (adj.kind === 'LATE_EARLY') lateEarlyCount += 1;
      else if (adj.kind === 'ABSENCE') absenceCount += 1;
      const key = `${adj.employeeCode}:${adj.date}`;
      const list = pendingAdjByDayKey.get(key) ?? [];
      list.push(adj.kind);
      pendingAdjByDayKey.set(key, list);
    }

    const pendingAdjDayKeys = new Set(pendingAdjByDayKey.keys());
    const pendingRows = summaries.filter((row) => isPendingSummaryRow(row, pendingAdjDayKeys));

    const affectedEmployeeCodes = new Set<string>();
    for (const row of pendingRows) {
      affectedEmployeeCodes.add(row.employee_id);
    }
    for (const adj of adjustments) {
      affectedEmployeeCodes.add(adj.employeeCode);
    }

    const anomalyDayCount = pendingRows.filter((row) => row.requires_review).length;

    const sortedPending = parsed.data.view === 'counts' ? [] : [...pendingRows].sort(
      (a, b) => b.date.localeCompare(a.date) || a.employee_id.localeCompare(b.employee_id),
    );
    const items = sortedPending.slice(0, MAX_DETAIL_ITEMS).map((r) => ({
      employeeCode: r.employee_id,
      date: r.date,
      status: r.status,
      reviewStatus: r.review_status,
      requiresReview: r.requires_review,
      reviewReason: r.review_reason,
      overtimeCandidateHours: round2(r.overtime_candidate_hours),
      overtimeStatus: r.overtime_status,
      lateEarlyHours: round2(r.late_early),
      pendingAdjustmentKinds: pendingAdjByDayKey.get(`${r.employee_id}:${r.date}`) ?? [],
    }));

    const periodLabel = `${rangeRes.effectiveRange.from}..${rangeRes.effectiveRange.to}`;
    return {
      isError: false,
      payload: {
        scope: role === 'ADMIN' ? 'MANAGE_COMPANY' : 'MANAGE_DEPARTMENT',
        requestedRange: rangeRes.requestedRange,
        effectiveRange: rangeRes.effectiveRange,
        clamped: rangeRes.clamped,
        affectedEmployeeCount: affectedEmployeeCodes.size,
        pendingDayCount: pendingRows.length,
        anomalyDayCount,
        pendingAdjustments: {
          total: adjustments.length,
          overtimeCount,
          lateEarlyCount,
          absenceCount,
        },
        ...(parsed.data.view === 'counts' ? {} : {
          displayedCount: items.length,
          truncated: pendingRows.length > items.length,
          items,
        }),
      },
      citations: [
        {
          id: `approvals:manage:${periodLabel}`,
          kind: 'approvals',
          label: 'Danh sách chờ xét duyệt',
          targetPath: '/app/manager/attendance',
          period: periodLabel,
        },
      ],
    };
  }

}
import type { z } from 'zod';
