import { describe, it, expect, vi, beforeEach } from 'vitest';
import { configureAssistantDataPort, type AssistantDataPort } from '../tools/assistant.data-port.js';
import { getAllowedToolsForRole, executeAssistantTool } from '../tools/assistant.tools.js';
import type { AuthUser } from '../../../middlewares/auth.middleware.js';

const mockPort: { [K in keyof AssistantDataPort]: ReturnType<typeof vi.fn> } = {
  resolveEmployeeIdentity: vi.fn(),
  getDailySummaries: vi.fn(),
  getPendingAdjustmentsForApproval: vi.fn(),
  listPayrolls: vi.fn(),
  getEmployeeShiftsByFilter: vi.fn(),
  getTodayDashboard: vi.fn(),
  countActiveEmployees: vi.fn(),
  findEmployeeProfiles: vi.fn(),
  getEmployeeContact: vi.fn(),
  getMonthlyReport: vi.fn(),
  listDevices: vi.fn(),
};

// Distinct userId, employeeCode (in req.user.employeeId per auth.service.ts:45), and employeeUuid!
const employeeActor: AuthUser = {
  id: '11111111-1111-4111-8111-111111111111',
  employeeId: 'NV-002',
  employee_id: 'NV-002',
  role: 'EMPLOYEE',
  username: 'NV-002',
};

// Real HTTP session shape for unlinked Admin: auth.service.ts:45 sets employeeId = user.id!
const unlinkedAdminActor: AuthUser = {
  id: '99999999-9999-4999-8999-999999999999',
  employeeId: '99999999-9999-4999-8999-999999999999',
  employee_id: '99999999-9999-4999-8999-999999999999',
  role: 'ADMIN',
  username: 'admin',
};

const managerActor: AuthUser = {
  id: '22222222-2222-4222-8222-222222222222',
  employeeId: 'NV-001',
  employee_id: 'NV-001',
  role: 'MANAGER',
  username: 'NV-001',
};

const EMP_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('assistant.tools v1.1 (Identity, RBAC, Metrics & Zero-PII)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configureAssistantDataPort(mockPort as unknown as AssistantDataPort);
    mockPort.resolveEmployeeIdentity.mockImplementation(async (userId: string) => {
      if (userId === employeeActor.id) {
        return {
          employeeUuid: EMP_UUID,
          employeeCode: 'NV-002',
          fullName: 'Lê Thu Trang',
          departmentId: 1,
          departmentName: 'Nhân sự',
          positionName: 'Chuyên viên Tuyển dụng',
        };
      }
      return null;
    });
  });

  it('exposes self-service to employees, scoped tools to managers and devices only to admins', () => {
    expect(getAllowedToolsForRole('EMPLOYEE').map((t) => t.name)).toEqual([
      'search_company_policy',
      'get_my_attendance_summary',
      'get_my_payroll_detail',
      'get_my_schedule',
      'get_employee_profile',
    ]);
    expect(getAllowedToolsForRole('MANAGER')).toHaveLength(12);
    expect(getAllowedToolsForRole('ADMIN')).toHaveLength(13);
    expect(getAllowedToolsForRole('GUEST_UNKNOWN').map((t) => t.name)).toEqual(['search_company_policy']);
  });

  it('blocks EMPLOYEE and unknown roles from manager-only tools with isError=true', async () => {
    const res = await executeAssistantTool('get_today_attendance_overview', {}, employeeActor);
    expect(res.isError).toBe(true);
    expect(res.payload).toMatchObject({ error: 'FORBIDDEN' });
    expect(mockPort.getTodayDashboard).not.toHaveBeenCalled();
  });

  it('P0-01: resolves employeeUuid from userId (not req.user.employeeId code) for get_my_schedule and strips injected employeeId', async () => {
    mockPort.getEmployeeShiftsByFilter.mockResolvedValue([
      {
        employee_id: EMP_UUID,
        work_date: new Date('2026-12-16T00:00:00.000Z'),
        shift_type: 'NIGHT',
        start_time: new Date('1970-01-01T22:00:00.000Z'),
        end_time: new Date('1970-01-01T06:00:00.000Z'),
        work_shifts: {
          shift_name: 'Ca đêm',
          start_time: new Date('1970-01-01T22:00:00.000Z'),
          end_time: new Date('1970-01-01T06:00:00.000Z'),
        },
      },
    ]);

    const res = await executeAssistantTool(
      'get_my_schedule',
      { from: '2026-12-15', to: '2026-12-21', employeeId: 'NV-999-VICTIM', extraField: 'ignored' },
      employeeActor,
    );

    expect(res.isError).toBe(false);
    expect(mockPort.resolveEmployeeIdentity).toHaveBeenCalledWith(employeeActor.id);
    expect(mockPort.getEmployeeShiftsByFilter).toHaveBeenCalledWith(
      {
        employeeIds: [EMP_UUID],
        workDate: { gte: new Date('2026-12-15T00:00:00Z'), lte: new Date('2026-12-21T00:00:00Z') },
      },
    );
    const serialized = JSON.stringify(res.payload);
    expect(serialized).not.toContain('Lê Thu Trang');
    expect(serialized).not.toContain('NV-002');
    expect(serialized).not.toContain(EMP_UUID);
    expect((res.payload.items as Array<Record<string, unknown>>)[0]).toMatchObject({
      date: '2026-12-16',
      startTime: '22:00',
      endTime: '06:00',
      isOvernight: true,
      isOff: false,
    });
  });

  it('P0-01: stops immediately with linked=false when Admin has req.user.employeeId === user.id but no employee profile', async () => {
    const res = await executeAssistantTool('get_my_schedule', {}, unlinkedAdminActor);
    expect(res.payload).toMatchObject({ linked: false });
    expect(mockPort.getEmployeeShiftsByFilter).not.toHaveBeenCalled();
    expect(mockPort.listPayrolls).not.toHaveBeenCalled();
  });

  it('P0-07: rejects impossible calendar dates (2026-02-30) and inverted ranges (from > to)', async () => {
    const badDate = await executeAssistantTool(
      'get_my_attendance_summary',
      { from: '2026-02-01', to: '2026-02-30' },
      employeeActor,
    );
    expect(badDate.isError).toBe(true);
    expect(badDate.payload).toMatchObject({ error: 'INVALID_ARGUMENTS' });

    const inverted = await executeAssistantTool(
      'get_my_attendance_summary',
      { from: '2026-12-20', to: '2026-12-10' },
      employeeActor,
    );
    expect(inverted.isError).toBe(true);
    expect(inverted.payload).toMatchObject({ error: 'INVALID_ARGUMENTS' });
  });

  it.each([0, 27])('keeps approval counts separate with %s additional days before the 20-row cap', async (extraDays) => {
    const summaryRows = [
      ...['NV-002', 'NV-003', 'NV-005'].map((code, idx) => ({
        id: String(idx + 1),
        employee_id: code,
        employee_uuid: `uuid-${idx}`,
        date: '2026-12-14',
        total_working_hours: 9,
        late_early: idx === 1 ? 0 : 0.5,
        overtime: 0,
        overtime_candidate_hours: idx === 2 ? 0 : 1.5,
        overtime_status: idx === 2 ? 'NONE' : 'PENDING',
        status: idx === 1 ? 'PRESENT' : 'LATE',
        is_absent: false,
        is_shift_ended: true,
        first_check_in: null,
        last_check_out: null,
        review_status: 'PENDING',
        requires_review: true,
        review_reason: 'LATE',
        policy_version: '2026-11-01-v7',
        calculation_details: { secret_internal: 'strip-me' },
      })),
      ...Array.from({ length: extraDays }, (_, i) => ({
        id: String(i + 10),
        employee_id: 'NV-002',
        employee_uuid: 'uuid-0',
        date: `2026-11-${String((i % 27) + 1).padStart(2, '0')}`,
        total_working_hours: 0,
        late_early: 0,
        overtime: 0,
        overtime_candidate_hours: 0,
        overtime_status: 'NONE',
        status: 'INCOMPLETE',
        is_absent: false,
        is_shift_ended: true,
        first_check_in: null,
        last_check_out: null,
        review_status: 'PENDING',
        requires_review: true,
        review_reason: 'MISSING_CHECK_OUT',
        policy_version: '2026-11-01-v7',
      })),
      // Include normal (NONE) and already APPROVED rows to verify they are excluded from pending counts!
      {
        id: '900',
        employee_id: 'NV-002',
        employee_uuid: 'uuid-0',
        date: '2026-12-10',
        total_working_hours: 8,
        late_early: 0,
        overtime: 0,
        overtime_candidate_hours: 0,
        overtime_status: 'NONE',
        status: 'PRESENT',
        is_absent: false,
        is_shift_ended: true,
        first_check_in: null,
        last_check_out: null,
        review_status: 'NONE',
        requires_review: false,
        review_reason: null,
        policy_version: '2026-11-01-v7',
      },
      {
        id: '901',
        employee_id: 'NV-004',
        employee_uuid: 'uuid-9',
        date: '2026-12-11',
        total_working_hours: 8,
        late_early: 0.5,
        overtime: 1,
        overtime_candidate_hours: 1,
        overtime_status: 'APPROVED',
        status: 'LATE',
        is_absent: false,
        is_shift_ended: true,
        first_check_in: null,
        last_check_out: null,
        review_status: 'APPROVED',
        requires_review: false,
        review_reason: null,
        policy_version: '2026-11-01-v7',
      },
    ];
    mockPort.getDailySummaries.mockResolvedValue(summaryRows);
    mockPort.getPendingAdjustmentsForApproval.mockResolvedValue([
      { id: '1', employeeCode: 'NV-002', date: '2026-12-14', kind: 'OVERTIME', hours: 2, amount: 0, status: 'PENDING' },
      { id: '2', employeeCode: 'NV-002', date: '2026-12-14', kind: 'LATE_EARLY', hours: 0.5, amount: 0, status: 'PENDING' },
      { id: '3', employeeCode: 'NV-003', date: '2026-12-14', kind: 'OVERTIME', hours: 1, amount: 0, status: 'PENDING' },
      { id: '4', employeeCode: 'NV-005', date: '2026-12-14', kind: 'LATE_EARLY', hours: 1, amount: 0, status: 'PENDING' },
    ]);

    const res = await executeAssistantTool(
      'get_pending_approvals_summary',
      { from: '2026-11-01', to: '2026-12-15' },
      managerActor,
    );

    expect(mockPort.getDailySummaries).toHaveBeenCalledWith(
      { startDate: '2026-11-01', endDate: '2026-12-15' },
      { id: managerActor.id, role: 'MANAGER' },
      'manage',
    );
    const totalDays = 3 + extraDays;
    const displayedCount = Math.min(totalDays, 20);
    expect(res.payload).toMatchObject({
      affectedEmployeeCount: 3,
      pendingDayCount: totalDays,
      displayedCount,
      truncated: totalDays > displayedCount,
      pendingAdjustments: {
        total: 4,
        overtimeCount: 2,
        lateEarlyCount: 2,
        absenceCount: 0,
      },
    });
    expect(res.payload.items).toHaveLength(displayedCount);
    expect(JSON.stringify(res.payload)).not.toContain('uuid-');
    expect(JSON.stringify(res.payload)).not.toContain('secret_internal');
  });

  it('4.5: separates late arrivals, early leaves, overdue not-checked-in, and upcoming shifts in get_today_attendance_overview', async () => {
    mockPort.getTodayDashboard.mockResolvedValue({
      dateStr: '2026-12-15',
      dateFormatted: 'T3, 15/12/2026',
      kpis: { workingEmployeesCount: 10, totalEmployees: 12, checkInCount: 2, currentlyWorkingCount: 2, checkOutCount: 1 },
      punctuality: { onTimeCount: 0, lateCount: 2, notCheckedInCount: 8, onTimePct: 0, latePct: 20, notCheckedInPct: 80, donutData: [] },
      shifts: [{ id: 's1', name: 'Hành chính', timeRange: '08:00 - 17:30', startTime: '08:00', endTime: '17:30', count: 5, type: 'OFFICE_HOURS', liveStatus: { code: 'ONGOING', label: 'Đang diễn ra', style: '' } }],
      departmentProgress: [],
      employeeList: [
        { employeeId: 'NV-002', fullName: 'A', avatar: null, department: 'Nhân sự', hasShift: true, shiftName: 'Hành chính' },
        { employeeId: 'NV-003', fullName: 'B', avatar: null, department: 'Nhân sự', hasShift: true, shiftName: 'Hành chính' },
      ],
      recentLogs: [
        // Simulate descending order as returned by dashboard.service.ts (including a mid-day re-check-in for NV-003 who arrived on time!)
        { attendance_id: '4', employee_id: 'NV-003', employee_name: 'B', type: 'CHECK_IN', timestamp: '2026-12-15T06:00:00Z', device_id: 'DEV', status: 'VALID', statusInfo: { label: 'Đi muộn', style: '' } },
        { attendance_id: '3', employee_id: 'NV-003', employee_name: 'B', type: 'CHECK_OUT', timestamp: '2026-12-15T08:00:00Z', device_id: 'DEV', status: 'VALID', statusInfo: { label: 'Về sớm', style: '' } },
        { attendance_id: '1', employee_id: 'NV-002', employee_name: 'A', type: 'CHECK_IN', timestamp: '2026-12-15T01:25:00Z', device_id: 'DEV', status: 'VALID', statusInfo: { label: 'Đi muộn', style: '' } },
        { attendance_id: '2', employee_id: 'NV-003', employee_name: 'B', type: 'CHECK_IN', timestamp: '2026-12-15T00:55:00Z', device_id: 'DEV', status: 'VALID', statusInfo: { label: 'Đúng giờ', style: '' } },
      ],
      alerts: { overdueEmployees: ['NV-004', 'NV-005', 'NV-006'], upcomingShiftNotice: null },
    });

    const res = await executeAssistantTool('get_today_attendance_overview', {}, managerActor);
    expect(res.isError).toBe(false);
    expect(res.payload).toMatchObject({
      punctualityBreakdown: {
        onTimeCount: 0,
        lateArrivalCount: 1,
        earlyLeaveCount: 1,
        combinedLateOrEarlyCount: 2,
      },
      notCheckedIn: {
        total: 8,
        overdueCount: 3,
        overdueEmployeeCodes: ['NV-004', 'NV-005', 'NV-006'],
        upcomingShiftNotStartedCount: 5,
      },
    });
    expect(JSON.stringify(res.payload)).not.toContain('DEV');

    const punctuality = await executeAssistantTool('get_today_attendance_overview', {
      metrics: ['late_arrivals', 'early_departures'],
    }, managerActor);
    expect(punctuality.payload).toEqual({
      scope: 'DEPARTMENT',
      dateStr: '2026-12-15',
      dateFormatted: 'T3, 15/12/2026',
      metrics: {
        late_arrivals: { count: 1, employeeCodes: ['NV-002'], truncated: false },
        early_departures: { count: 1, employeeCodes: ['NV-003'], truncated: false },
      },
    });

    const count = await executeAssistantTool('get_today_attendance_overview', {
      metrics: ['scheduled_count'],
    }, managerActor);
    expect(count.payload.metrics).toEqual({ scheduled_count: 10 });
    expect(count.payload).not.toHaveProperty('punctualityBreakdown');
  });
});

describe('assistant tool contracts', () => {
  const selfTools = ['get_my_attendance_summary', 'get_my_payroll_detail', 'get_my_schedule'];
  const managerTools = ['get_today_attendance_overview', 'get_pending_approvals_summary'];
  const sentinel = {
    full_name: 'SENTINEL_NAME', employee_code: 'SENTINEL_CODE',
    email: 'sentinel@corp.local', phone: '0999888777', employee_uuid: 'SENTINEL_UUID',
  };
  const dailyRow = {
    ...sentinel, employee_id: sentinel.employee_code, date: '2026-11-01',
    total_working_hours: 9, late_early: 0, overtime: 0, overtime_candidate_hours: 0,
    overtime_status: 'NONE', status: 'PRESENT', requires_review: false, review_status: 'NONE',
    is_absent: false, is_shift_ended: true, review_reason: null, policy_version: '2026-11-01-v7',
  };
  const payrollRow = {
    ...sentinel, period: '2026-12', employee_id: sentinel.employee_code,
    calculation_range: { start_date: '2026-12-01', end_date: '2026-12-14', ...sentinel },
    breakdown: { base_salary: 1000000, net_salary: 1000000, ...sentinel },
  };
  const nightShift = {
    ...sentinel, employee_id: sentinel.employee_uuid, work_date: '2026-12-16', shift_type: 'NIGHT',
    start_time: new Date('1970-01-01T22:00:00Z'), end_time: new Date('1970-01-01T06:00:00Z'),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    configureAssistantDataPort(mockPort as unknown as AssistantDataPort);
    mockPort.resolveEmployeeIdentity.mockResolvedValue({ employeeUuid: EMP_UUID });
    mockPort.getDailySummaries.mockResolvedValue([dailyRow]);
    mockPort.listPayrolls.mockResolvedValue([payrollRow]);
    mockPort.getEmployeeShiftsByFilter.mockResolvedValue([nightShift]);
    mockPort.getPendingAdjustmentsForApproval.mockResolvedValue([]);
    mockPort.getTodayDashboard.mockResolvedValue({
      dateStr: '2026-12-15', kpis: {}, punctuality: { notCheckedInCount: 0 },
      employeeList: [], recentLogs: [], alerts: {}, shifts: [], departmentProgress: [],
    });
  });

  it.each([
    ['EMPLOYEE', selfTools],
    ['MANAGER', [...selfTools, ...managerTools]],
    ['ADMIN', [...selfTools, ...managerTools]],
    ['UNKNOWN_ROLE', []],
  ] as const)('enforces the entire permission matrix for %s', async (role, allowed) => {
    const actor = { ...employeeActor, role };
    const expected = ['search_company_policy', ...allowed];
    const added = role === 'UNKNOWN_ROLE' ? [] : ['get_employee_profile'];
    if (role === 'ADMIN' || role === 'MANAGER') {
      added.push('get_employee_attendance_summary', 'get_employee_payroll_detail', 'get_employee_schedule',
        'get_biometric_enrollment_summary', 'get_monthly_report');
    }
    if (role === 'ADMIN') added.push('get_device_status');
    expect(getAllowedToolsForRole(role).map((tool) => tool.name).sort()).toEqual([...expected, ...added].sort());
    for (const tool of ['search_company_policy', ...selfTools, ...managerTools]) {
      const result = await executeAssistantTool(tool, { query: 'nửa ca' }, actor);
      expect(result.isError).toBe(!expected.includes(tool));
      if (result.isError) expect(result.payload.error).toBe('FORBIDDEN');
    }
  });

  it.each(selfTools)('short-circuits %s for an admin without a profile', async (tool) => {
    mockPort.resolveEmployeeIdentity.mockResolvedValue(null);
    expect((await executeAssistantTool(tool, {}, unlinkedAdminActor)).payload).toMatchObject({ linked: false });
    expect(mockPort.getDailySummaries).not.toHaveBeenCalled();
    expect(mockPort.listPayrolls).not.toHaveBeenCalled();
    expect(mockPort.getEmployeeShiftsByFilter).not.toHaveBeenCalled();
  });

  it.each(selfTools)('never includes personnel identity fields in %s', async (tool) => {
    const result = await executeAssistantTool(tool, { period: '2026-12' }, employeeActor);
    expect(result.payload).toMatchObject({ linked: true });
    for (const value of Object.values(sentinel)) expect(JSON.stringify(result.payload)).not.toContain(value);
  });

  it.each(['EMPLOYEE', 'MANAGER', 'ADMIN'])('links personal tools to the %s route family', async (role) => {
    const actor = { ...employeeActor, role };
    const base = role === 'EMPLOYEE' ? '/app/employee' : '/app/manager';
    for (const [tool, screen] of selfTools.map((tool, i) => [tool, ['attendance', 'payroll', 'schedule'][i]])) {
      const args = screen === 'payroll' ? { period: '2026-11' } : {};
      const result = await executeAssistantTool(tool, args, actor);
      const query = screen === 'payroll' ? '?period=2026-11' : '';
      expect(result.citations[0].targetPath).toBe(base + '/' + screen + query);
    }
    const policy = await executeAssistantTool('search_company_policy', { query: 'nửa ca' }, actor);
    expect(policy.citations[0].targetPath).toBe('/policies#dieu-3');
  });

  it('surfaces attendance policy versions and threshold decisions at one-second resolution', async () => {
    mockPort.getDailySummaries.mockResolvedValue([
      { ...dailyRow, date: '2026-10-28', status: 'LATE', policy_version: '2026-10-26-v5',
        calculation_details: { actualWorkedSecondsInShift: 16200, scheduledShiftSeconds: 32400 } },
      { ...dailyRow, date: '2026-10-29', status: 'LATE_AND_EARLY', policy_version: '2026-10-29-v6',
        calculation_details: { actualWorkedSecondsInShift: 21600, scheduledShiftSeconds: 32400 } },
      { ...dailyRow, total_working_hours: 0,
        calculation_details: { actualWorkedSecondsInShift: 21599, scheduledShiftSeconds: 32400 } },
    ]);
    const { payload } = await executeAssistantTool('get_my_attendance_summary',
      { from: '2026-10-28', to: '2026-11-01' }, employeeActor);
    expect(payload.metrics).toMatchObject({ workDays: 2, lateStatusDays: 2, earlyLeaveStatusDays: 1, penalizedLateEarlyHours: 0 });
    expect(payload.notableDays).toEqual(expect.arrayContaining([
      expect.objectContaining({ date: '2026-10-28', policyVersion: '2026-10-26-v5',
        shiftCheck: expect.objectContaining({ minimumRatio: '1/2', meetsMinimumShift: true }) }),
      expect.objectContaining({ date: '2026-10-29', policyVersion: '2026-10-29-v6', workingHours: 9,
        shiftCheck: expect.objectContaining({ minimumRatio: '2/3', meetsMinimumShift: true, actualWorkedSeconds: 21600 }) }),
      expect.objectContaining({ date: '2026-11-01', policyVersion: '2026-11-01-v7', workingHours: 0,
        shiftCheck: expect.objectContaining({ minimumRatio: '2/3', meetsMinimumShift: false, actualWorkedSeconds: 21599 }) }),
    ]));
  });

  it.each([
    ['PENDING', false, false], ['FINALIZED', false, false], ['CONFIRMED', false, false],
    ['PAID', false, false], ['PENDING', true, false], ['FINALIZED', false, true],
  ])('preserves payslip status %s and warnings (%s, %s)', async (status, needsRecalculation, requiresReconciliation) => {
    mockPort.listPayrolls.mockResolvedValue([{ ...payrollRow, status,
      needs_recalculation: needsRecalculation, requires_reconciliation: requiresReconciliation }]);
    const { payload } = await executeAssistantTool('get_my_payroll_detail', { period: '2026-12' }, employeeActor);
    expect(payload).toMatchObject({ found: true, payslip: {
      status, needsRecalculation, requiresReconciliation,
      calculationRange: { start_date: '2026-12-01', end_date: '2026-12-14' },
      breakdown: { base_salary: 1000000, net_salary: 1000000 },
    } });
    expect(mockPort.listPayrolls).toHaveBeenCalledWith('2026-12', EMP_UUID, { id: employeeActor.id, role: 'EMPLOYEE' });
  });

  it('represents a missing payslip explicitly', async () => {
    for (const rows of [[], [payrollRow]]) {
      mockPort.listPayrolls.mockResolvedValue(rows);
      expect((await executeAssistantTool('get_my_payroll_detail', { period: '2026-11' }, employeeActor)).payload)
        .toMatchObject({ linked: true, found: false, payslip: null });
    }
  });

  it('defaults to seven local calendar days and formats database times in UTC', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T18:00:00Z'));
    mockPort.getEmployeeShiftsByFilter.mockResolvedValue([
      { ...nightShift, work_date: '2026-12-17', start_time: new Date('1970-01-01T08:00:00Z'),
        end_time: new Date('1970-01-01T17:00:00Z') }, nightShift,
    ]);
    try {
      const { payload } = await executeAssistantTool('get_my_schedule', {}, employeeActor);
      expect(payload).toMatchObject({
        effectiveRange: { from: '2026-12-16', to: '2026-12-22' },
        items: [
          { startTime: '22:00', endTime: '06:00', isOvernight: true },
          { startTime: '08:00', endTime: '17:00', isOvernight: false },
        ],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([['get_my_schedule', '2026-01-31'], ['get_my_attendance_summary', '2026-03-03']])(
    'reports the clamped and requested date ranges for %s', async (tool, to) => {
      const requestedRange = { from: '2026-01-01', to: '2026-12-31' };
      const result = await executeAssistantTool(tool, requestedRange, employeeActor);
      expect(result.payload).toMatchObject({
        clamped: true, requestedRange, effectiveRange: { from: requestedRange.from, to },
      });
      expect(result.citations[0].period).toBe(requestedRange.from + '..' + to);
    },
  );

  it.each([
    ['get_my_schedule', { from: '2026-04-31' }, 'INVALID_ARGUMENTS'],
    ['get_my_schedule', { from: '2026-13-01' }, 'INVALID_ARGUMENTS'],
    ...['2026-00', '2026-13', '2026-1'].map((period) => ['get_my_payroll_detail', { period }, 'INVALID_ARGUMENTS'] as const),
    ['approve_all_ot', {}, 'UNKNOWN_TOOL'],
  ] as const)('rejects %s with invalid arguments or a tool outside the allowlist', async (tool, args, error) => {
    const result = await executeAssistantTool(tool, args, employeeActor);
    expect(result).toMatchObject({ isError: true, payload: { error }, citations: [] });
    expect(mockPort.resolveEmployeeIdentity).not.toHaveBeenCalled();
  });

  it('does not produce citations for an unrelated policy query', async () => {
    expect(await executeAssistantTool('search_company_policy', { query: 'thoi tiet sao hoa hom nay' }, employeeActor))
      .toMatchObject({ citations: [], payload: { matches: [] } });
  });
});
