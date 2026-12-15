import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { app } from '../../../app.js';
import { executeAssistantTool } from '../tools/assistant.tools.js';
import { chatWithAssistant } from '../assistant.service.js';
import { getDailySummaries, getPendingAdjustmentsForApproval } from '../../attendance/public.js';

const prisma = vi.hoisted(() => ({
  employee: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  employee_shifts: { findMany: vi.fn(), groupBy: vi.fn() },
  daily_attendance_summary: { findMany: vi.fn() },
  attendanceAdjustment: { findMany: vi.fn() },
  attendance_logs: { findMany: vi.fn() },
}));

vi.mock('../../../config/database.js', () => ({ prisma }));

const employee = { id: 'usr-1', role: 'EMPLOYEE', employeeId: 'NV-002', username: 'NV-002' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('attendance scopes wired through the assistant', () => {
  const manager = { ...employee, id: 'manager-user', role: 'MANAGER' };
  const filter = { startDate: '2026-12-01', endDate: '2026-12-15' };
  const staff = { id: 'own-department-staff', departmentId: 1, position: { level: 'EMPLOYEE' } };
  const self = { id: 'manager-profile', departmentId: 1, position: { level: 'MANAGER' } };
  const peerManager = { id: 'peer-manager', departmentId: 1, position: { level: 'MANAGER' } };
  const otherDepartment = { id: 'other-department-staff', departmentId: 2, position: { level: 'EMPLOYEE' } };

  it('keeps the attendance read default and uses manage filters for approvals and the assistant dashboard', async () => {
    prisma.employee.findFirst.mockResolvedValue(self);
    prisma.employee.findMany.mockImplementation(async ({ where }) =>
      where.departmentId
        ? [staff, self, peerManager, otherDepartment].filter((row) => row.departmentId === where.departmentId)
        : [staff].filter((row) => where.AND[0].id.in.includes(row.id)),
    );
    prisma.daily_attendance_summary.findMany.mockResolvedValue([]);
    prisma.attendanceAdjustment.findMany.mockResolvedValue([]);
    prisma.employee_shifts.findMany.mockResolvedValue([]);
    prisma.attendance_logs.findMany.mockResolvedValue([]);

    await getDailySummaries(filter, manager);
    expect(prisma.daily_attendance_summary.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ employees: { id: { in: [staff.id, self.id] } } }),
    }));
    await getDailySummaries(filter, manager, 'manage');
    expect(prisma.daily_attendance_summary.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ employees: { id: { in: [staff.id] } } }),
    }));
    await getPendingAdjustmentsForApproval(filter, manager);
    expect(prisma.attendanceAdjustment.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'PENDING', employee: { id: { in: [staff.id] } } }),
    }));
    await executeAssistantTool('get_today_attendance_overview', {}, manager);
    expect(prisma.employee_shifts.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ employee_id: { in: [staff.id] } }),
    }));
    expect(prisma.attendance_logs.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ employee_id: { in: [staff.id] } }),
    }));
  });

  it('gives a manager without a department an empty approval scope', async () => {
    prisma.employee.findFirst.mockResolvedValue({ ...self, departmentId: null });
    prisma.daily_attendance_summary.findMany.mockResolvedValue([]);
    prisma.attendanceAdjustment.findMany.mockResolvedValue([]);
    expect(await getDailySummaries(filter, manager, 'manage')).toEqual([]);
    expect(await getPendingAdjustmentsForApproval(filter, manager)).toEqual([]);
    expect(prisma.daily_attendance_summary.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ employees: { id: { in: [] } } }),
    }));
    expect(prisma.attendanceAdjustment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ employee: { id: { in: [] } } }),
    }));
    expect(prisma.employee.findMany).not.toHaveBeenCalled();
  });
});

describe('assistant composition', () => {
  it('reads the manager payroll table and its expanded follow-up from the same scoped month without Gemini', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T02:00:00Z'));
    const create = vi.fn();
    const manager = { ...employee, role: 'MANAGER', department: 'Nhân sự' };
    const deps = { client: { interactions: { create } } };
    prisma.employee.findFirst.mockResolvedValue({ id: 'manager-profile', departmentId: 1 });
    const employeeRow = {
      employee_code: 'NV-020', full_name: 'Mai | Lan',
      payrollRecords: [{ net_salary: 6900000, status: 'PENDING', total_working_hours: 160, total_overtime: 3, allowance: 100000 }],
    };
    prisma.employee.findMany.mockImplementation(async query => query.take
      ? Array.from({ length: 11 }, (_, index) => ({ ...employeeRow, employee_code: `NV-${20 + index}` }))
      : [{ id: 'staff-profile', position: { level: 'EMPLOYEE' } }, { id: 'other-manager', position: { level: 'MANAGER' } }]);
    const first = await chatWithAssistant(manager, { message: 'cho tôi bảng lương của tháng 11' }, deps);
    expect(first).toMatchObject({
      context: [{ scope: 'Phòng ban: Nhân sự', time: 'Tháng 11/2026' }],
      citations: [expect.objectContaining({ targetPath: '/app/manager/payroll?period=2026-11' })],
      listContext: { kind: 'payroll', from: '2026-11-01', to: '2026-11-30', page: 1, self: false },
    });
    expect(first.reply).toContain('Mai \\| Lan');
    expect(first.reply).toContain('6.900.000');
    expect(first.reply).toContain('trang tiếp');
    expect(first.reply).not.toContain('NV-30');
    expect(prisma.employee.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { AND: [
        { id: { in: ['staff-profile', 'manager-profile'] } },
        { payrollRecords: { some: expect.objectContaining({ payroll_period: '2026-11', OR: [
          { status: { not: 'PENDING' } }, { employee: { createdAt: { lt: new Date('2026-11-30T17:00:00Z') } } },
        ] }) } },
      ] },
      skip: 0, take: 11, orderBy: { employee_code: 'asc' },
      select: expect.not.objectContaining({ email: true, phone: true }),
    }));
    const follow = await chatWithAssistant(manager, {
      message: 'chi tiết của từng nhân viên đi',
      history: [{ role: 'assistant', text: 'Đã hiển thị danh sách.', listContext: first.listContext }],
    }, deps);
    expect(follow.reply).toContain('Giờ OT');
    expect(follow.reply).toContain('100.000');
    expect(follow.listContext).toMatchObject({ page: 1, expanded: true });
    await chatWithAssistant(manager, { message: 'trang tiếp', history: [
      { role: 'assistant', text: 'Đã hiển thị danh sách.', listContext: follow.listContext },
    ] }, deps);
    expect(prisma.employee.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 10, take: 11 }));
    const previousPeriod = await chatWithAssistant(manager, { message: 'Còn tháng 10 thì sao?', history: [
      { role: 'assistant', text: 'Đã hiển thị danh sách.', listContext: follow.listContext },
    ] }, deps);
    expect(previousPeriod.listContext).toMatchObject({ from: '2026-10-01', to: '2026-10-31', page: 1 });
    expect(create).not.toHaveBeenCalled();
  });

  it('recovers the earlier payroll request from user history and rechecks access for Employee', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T02:00:00Z'));
    const create = vi.fn();
    prisma.employee.findFirst.mockResolvedValue({ id: 'own-profile', departmentId: 1 });
    prisma.employee.findMany.mockResolvedValue([]);
    const response = await chatWithAssistant(employee, {
      message: 'chi tiết của từng nhân viên đi',
      history: [
        { role: 'user', text: 'cho tôi bảng lương của tháng 11' },
        { role: 'assistant', text: 'Tổng quỹ lương tháng 11...' },
      ],
    }, { client: { interactions: { create } } });
    expect(response.context).toEqual([{ scope: 'Bạn', time: 'Tháng 11/2026' }]);
    expect(response.citations[0].targetPath).toBe('/app/employee/payroll?period=2026-11');
    expect(prisma.employee.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { AND: [{ AND: [{ id: { in: ['own-profile'] } }, { user_id: employee.id }] }, expect.any(Object)] },
    }));
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['Liệt kê chấm công từng nhân viên tháng trước', 'attendance', 'attendance_scope', 'daily_attendance_summary'],
    ['Lịch phân ca của từng nhân viên ngày mai', 'schedule', 'schedule_scope', 'employee_shifts'],
    ['Danh sách hồ sơ nhân viên', 'employees', 'employees', 'position'],
  ])('reads the scoped batch for %s', async (message, kind, citation, relation) => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T02:00:00Z'));
    const create = vi.fn();
    prisma.employee.findMany.mockResolvedValue([]);
    const response = await chatWithAssistant({ ...employee, role: 'ADMIN' }, { message }, {
      client: { interactions: { create } },
    });
    expect(response.listContext?.kind).toBe(kind);
    expect(response.citations[0].kind).toBe(citation);
    expect(prisma.employee.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.employee.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ [relation]: expect.any(Object) }),
    }));
    expect(create).not.toHaveBeenCalled();
  });

  it('shows only the requested late-arrival metric for each employee', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T02:00:00Z'));
    prisma.employee.findMany.mockResolvedValue([{
      employee_code: 'NV-002',
      full_name: 'Mai Lan',
      daily_attendance_summary: [
        { attendance_status: 'LATE_AND_EARLY', total_working_hours: 7, requires_review: false },
        { attendance_status: 'EARLY_LEAVE', total_working_hours: 7, requires_review: false },
      ],
    }]);
    const create = vi.fn();
    const response = await chatWithAssistant({ ...employee, role: 'ADMIN' }, {
      message: 'Liệt kê số ngày đi muộn của từng nhân viên tháng trước',
    }, { client: { interactions: { create } } });
    expect(response.reply).toContain('| NV-002 | Mai Lan | 1 |');
    expect(response.reply).not.toContain('Ngày về sớm');
    expect(response.reply).not.toContain('Giờ công');
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['ADMIN', 'Hệ thống', {}, '/app/manager/schedule'],
    ['MANAGER', 'Phòng A', { id: { in: ['staff-profile', 'actor-profile'] } }, '/app/manager/schedule'],
    ['EMPLOYEE', 'Bạn', { AND: [{ id: { in: ['actor-profile'] } }, { user_id: employee.id, status: 'ACTIVE' }] }, '/app/employee/schedule'],
  ] as const)('uses real shift records for %s in the authenticated scope', async (role, scope, employees, targetPath) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-14T17:30:00.000Z'));
    const create = vi.fn();
    prisma.employee.findFirst.mockResolvedValue({ id: 'actor-profile', departmentId: 1 });
    prisma.employee.findMany.mockResolvedValue([
      { id: 'staff-profile', position: { level: 'EMPLOYEE' } },
      { id: 'another-manager', position: { level: 'MANAGER' } },
    ]);
    const day = new Date('2026-12-15T00:00:00.000Z');
    prisma.employee_shifts.groupBy.mockResolvedValue([{
      work_date: day, start_time: new Date('1970-01-01T21:15:00Z'), end_time: new Date('1970-01-01T05:40:00Z'),
    }]);
    const result = await chatWithAssistant({ ...employee, role, department: 'Phòng A' }, {
      message: 'ca khác hôm nay bắt đầu lúc mấy giờ kết thúc lúc mấy giờ',
    }, { client: { interactions: { create } } });
    clock.mockRestore();
    expect(result).toMatchObject({
      reply: 'Ca khác: **21:15–05:40** ngày hôm sau.',
      context: [{ scope, time: '15/12/2026' }],
      citations: [expect.objectContaining({ targetPath, period: '2026-12-15' })],
      toolsUsed: ['get_assigned_shift_times'],
    });
    expect(prisma.employee_shifts.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { employees, shift_type: 'OTHER', work_date: { gte: day, lte: day } },
    }));
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps a shift follow-up on the next day and reports empty records', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T02:00:00.000Z'));
    const create = vi.fn();
    prisma.employee_shifts.groupBy.mockResolvedValue([]);
    const result = await chatWithAssistant({ ...employee, role: 'ADMIN' }, {
      message: 'Còn ngày mai?',
      history: [{ role: 'user', text: 'Ca khác hôm nay bắt đầu mấy giờ?' }],
    }, { client: { interactions: { create } } });
    expect(result).toMatchObject({
      reply: 'Không có lịch phân **Ca khác** trong thời gian được hỏi.',
      context: [{ scope: 'Hệ thống', time: '16/12/2026' }],
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('binds employee profile and contact reads to the authenticated database scope', async () => {
    const manager = { ...employee, role: 'MANAGER' };
    const targetId = '46777777-7777-4777-8777-777777777777';
    prisma.employee.findFirst
      .mockResolvedValueOnce({ id: 'manager-profile', departmentId: 2 })
      .mockResolvedValueOnce({ id: 'manager-profile', departmentId: 2 })
      .mockResolvedValueOnce({ email: 'employee@example.invalid', phone: null });
    prisma.employee.findMany
      .mockResolvedValueOnce([{ id: targetId, position: { level: 'EMPLOYEE' } }])
      .mockResolvedValueOnce([{
        id: targetId, employee_code: 'NV-005', full_name: 'Nguyễn Văn A', status: 'ACTIVE',
        createdAt: new Date('2026-01-01T00:00:00Z'), fingerprint_enrolled: false, _count: { face_embeddings: 1 },
      }])
      .mockResolvedValueOnce([{ id: targetId, position: { level: 'EMPLOYEE' } }]);
    const result = await chatWithAssistant(manager, { message: 'Email nhân viên NV-005' });
    expect(result.reply).toContain('employee@example.invalid');
    expect(result.excludeFromHistory).toBe(true);
    expect(prisma.employee.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        AND: [{ id: { in: [targetId, 'manager-profile'] } }],
        OR: expect.arrayContaining([{ employee_code: { equals: 'NV-005', mode: 'insensitive' } }]),
      }),
      select: expect.not.objectContaining({ phone: true, email: true }),
    }));
    expect(prisma.employee.findFirst).toHaveBeenLastCalledWith({
      where: { AND: [{ id: { in: [targetId, 'manager-profile'] } }, { id: targetId }] },
      select: { email: true, phone: true },
    });
  });

  it('counts active company employees with a single database count and no Gemini key', async () => {
    const key = env.GEMINI_API_KEY;
    env.GEMINI_API_KEY = '';
    prisma.employee.count.mockResolvedValue(21);
    try {
      const result = await chatWithAssistant({ ...employee, role: 'ADMIN' }, {
        message: 'công ty có bao nhiêu người',
      });
      expect(result).toMatchObject({
        reply: 'Tổng số nhân viên đang hoạt động: **21 nhân viên**.',
        context: [expect.objectContaining({ scope: 'Hệ thống' })],
        citations: [expect.objectContaining({ targetPath: '/app/manager/employees?status=ACTIVE' })],
      });
      expect(result.usage).toBeUndefined();
      expect(prisma.employee.count).toHaveBeenCalledTimes(1);
      expect(prisma.employee.count).toHaveBeenCalledWith({ where: { status: 'ACTIVE' } });
      expect(prisma.employee.findMany).not.toHaveBeenCalled();
      expect(prisma.employee_shifts.findMany).not.toHaveBeenCalled();
      expect(prisma.attendance_logs.findMany).not.toHaveBeenCalled();
    } finally {
      env.GEMINI_API_KEY = key;
    }
  });

  it('counts only active employees in the manager scope and does not disclose totals to employees', async () => {
    prisma.employee.findFirst.mockResolvedValue({ id: 'manager-profile', departmentId: 1 });
    prisma.employee.findMany.mockResolvedValue([
      { id: 'manager-profile', position: { level: 'MANAGER' } },
      { id: 'peer-manager', position: { level: 'MANAGER' } },
      { id: 'staff-profile', position: { level: 'EMPLOYEE' } },
    ]);
    prisma.employee.count.mockResolvedValue(1);
    const create = vi.fn();
    const deps = { client: { interactions: { create } } };
    const input = { message: 'Hiện tại công ty có bao nhiêu nhân viên?' };
    const manager = await chatWithAssistant({ ...employee, role: 'MANAGER', department: 'Phòng A' }, input, deps);
    expect(manager.reply).toBe('Tổng số nhân viên đang hoạt động: **1 nhân viên**.');
    expect(manager.context).toEqual([expect.objectContaining({ scope: 'Phòng A' })]);
    expect(manager.citations[0].targetPath).toBe('/app/manager/employees?status=ACTIVE&scope=managed');
    expect(prisma.employee.count).toHaveBeenCalledTimes(1);
    expect(prisma.employee.count).toHaveBeenCalledWith({
      where: { AND: [{ id: { in: ['staff-profile'] } }, { status: 'ACTIVE' }] },
    });
    const denied = await chatWithAssistant(employee, input, deps);
    expect(denied.reply).toContain('không có quyền');
    expect(denied.citations).toEqual([]);
    expect(prisma.employee.count).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });

  it.each(['/api/assistant/chat', '/api/v1/assistant/chat'])('protects the production mount %s', async (path) => {
    expect((await request(app).post(path).send({ message: 'Tra cứu' })).status).toBe(401);
  });

  it.each([true, false])('keeps health available without a Gemini key when enabled=%s', async (enabled) => {
    const previous = { ASSISTANT_ENABLED: env.ASSISTANT_ENABLED, GEMINI_API_KEY: env.GEMINI_API_KEY };
    Object.assign(env, { ASSISTANT_ENABLED: enabled, GEMINI_API_KEY: '' });
    try {
      expect((await request(app).get('/health')).status).toBe(200);
      await expect(chatWithAssistant(employee, { message: 'Tra cứu' })).rejects.toMatchObject({
        statusCode: 503, code: 'ASSISTANT_UNAVAILABLE',
      });
    } finally {
      Object.assign(env, previous);
    }
  });

  it.each(['INACTIVE', 'TERMINATED'])('rejects an employee identity with status %s', async (status) => {
    const row = { id: 'employee-uuid', employee_code: 'NV-002', status };
    prisma.employee.findFirst.mockResolvedValue(row);
    const result = await executeAssistantTool('get_my_schedule', {}, employee);
    expect(result.payload).toMatchObject({ linked: false });
    expect(prisma.employee_shifts.findMany).not.toHaveBeenCalled();
    expect(prisma.employee.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user_id: employee.id } }),
    );
  });

  it('queries schedules by the linked employee UUID through the real shift query', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    prisma.employee.findFirst.mockResolvedValue({ id, employee_code: 'NV-002', status: 'ACTIVE' });
    prisma.employee_shifts.findMany.mockResolvedValue([]);
    await executeAssistantTool('get_my_schedule', { employeeId: 'other-person' }, employee);
    expect(prisma.employee_shifts.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { employee_id: { in: [id] }, work_date: expect.any(Object) },
    }));
  });
});
