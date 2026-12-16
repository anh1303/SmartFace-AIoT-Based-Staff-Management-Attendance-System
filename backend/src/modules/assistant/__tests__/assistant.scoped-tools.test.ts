import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureAssistantDataPort, type AssistantDataPort } from '../tools/assistant.data-port.js';
import { executeAssistantTool } from '../tools/assistant.tools.js';
import { chatWithAssistant } from '../assistant.service.js';

const employee = { id: 'employee-user', username: 'NV-002', role: 'EMPLOYEE' };
const manager = { id: 'manager-user', username: 'NV-001', role: 'MANAGER', department: 'Kỹ thuật' };
const admin = { id: 'admin-user', username: 'admin', role: 'ADMIN' };
const uuid = '46777777-7777-4777-8777-777777777777';
const candidate = {
  employeeUuid: uuid, employeeCode: 'NV-002', fullName: 'Nguyễn Văn A',
  department: 'Kỹ thuật', position: 'Nhân viên', status: 'ACTIVE', joinedOn: '2026-01-13',
  faceEnrolled: true, fingerprintEnrolled: false,
  phone: 'DO_NOT_SEND_PHONE', email: 'DO_NOT_SEND_EMAIL', faceVector: 'DO_NOT_SEND_VECTOR',
};
const data = {
  findEmployeeProfiles: vi.fn(),
  getEmployeeContact: vi.fn(),
  getMonthlyReport: vi.fn(),
  listDevices: vi.fn(),
  listPayrolls: vi.fn(),
  getDailySummaries: vi.fn(),
  getEmployeeShiftsByFilter: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
  configureAssistantDataPort(data as unknown as AssistantDataPort);
});

describe('assistant protected reads', () => {
  it('lets an employee see their own profile and refuses to query another person', async () => {
    data.findEmployeeProfiles.mockResolvedValue([candidate]);
    const response = await executeAssistantTool('get_employee_profile', {}, employee);
    expect(response.payload).toMatchObject({ scope: 'SELF', profile: { fullName: 'Nguyễn Văn A', employeeCode: 'NV-002' } });
    expect(data.findEmployeeProfiles).toHaveBeenCalledOnce();
    expect(data.findEmployeeProfiles).toHaveBeenCalledWith({ id: employee.id, role: 'EMPLOYEE' }, undefined);
    expect(JSON.stringify(response.payload)).not.toMatch(/DO_NOT_SEND|employeeUuid|gender/);
    expect(await executeAssistantTool('get_employee_profile', { employee: 'NV-777' }, employee))
      .toMatchObject({ isError: true, citations: [] });
    expect(data.findEmployeeProfiles).toHaveBeenCalledOnce();
  });

  it('accepts exactly one scoped employee before reading payroll, attendance or shifts', async () => {
    data.findEmployeeProfiles.mockResolvedValue([candidate]);
    data.listPayrolls.mockResolvedValue([{ period: '2026-11', net_salary: 5000000 }]);
    data.getDailySummaries.mockResolvedValue([]);
    data.getEmployeeShiftsByFilter.mockResolvedValue([]);
    const params = { employee: 'Nguyễn Văn A' };
    const payroll = await executeAssistantTool('get_employee_payroll_detail', { ...params, period: '2026-11' }, manager);
    const attendance = await executeAssistantTool('get_employee_attendance_summary', params, manager);
    const schedule = await executeAssistantTool('get_employee_schedule', params, manager);
    expect(payroll.payload).toMatchObject({ subject: { employeeCode: 'NV-002' }, payslip: { netSalary: 5000000 } });
    expect(payroll.citations[0].targetPath).toBe(`/app/manager/employees/${uuid}?tab=payroll&period=2026-11`);
    expect(attendance.citations[0].targetPath).toBe(`/app/manager/employees/${uuid}?tab=attendance`);
    expect(schedule.citations[0].targetPath).toBe(`/app/manager/employees/${uuid}?tab=schedule`);
    expect(data.listPayrolls).toHaveBeenCalledWith('2026-11', uuid, { id: manager.id, role: 'MANAGER' });
    expect(data.getDailySummaries).toHaveBeenCalledWith(expect.objectContaining({ employeeId: uuid }), { id: manager.id, role: 'MANAGER' }, 'read');
    expect(data.getEmployeeShiftsByFilter).toHaveBeenCalledWith(expect.objectContaining({ employeeIds: [uuid] }));

    data.listPayrolls.mockClear();
    data.findEmployeeProfiles.mockResolvedValue([candidate, { ...candidate, employeeCode: 'NV-003' }]);
    const ambiguous = await executeAssistantTool('get_employee_payroll_detail', params, manager);
    expect(ambiguous.payload).toMatchObject({ found: false, ambiguous: true });
    expect(data.listPayrolls).not.toHaveBeenCalled();
  });

  it('does not query company data on behalf of an employee or devices on behalf of a manager', async () => {
    for (const tool of ['get_monthly_report', 'get_employee_payroll_detail', 'get_employee_schedule',
      'get_employee_attendance_summary', 'get_biometric_enrollment_summary', 'get_device_status']) {
      expect(await executeAssistantTool(tool, { employee: 'NV-777' }, employee)).toMatchObject({ isError: true });
    }
    expect(await executeAssistantTool('get_device_status', {}, manager)).toMatchObject({ isError: true });
    expect(data.listDevices).not.toHaveBeenCalled();
    expect(data.getMonthlyReport).not.toHaveBeenCalled();
    expect(data.findEmployeeProfiles).not.toHaveBeenCalled();
  });

  it('returns scoped report data and strips device network details', async () => {
    data.getMonthlyReport.mockResolvedValue({
      selectedPeriod: '2026-11', summary: { employeeCount: 1, departmentCount: 2 },
      departments: [{ departmentName: 'Kỹ thuật', employeeCount: 1, color: 'blue' },
        { departmentName: 'Khác', employeeCount: 0 }],
    });
    const report = await executeAssistantTool('get_monthly_report', { period: '2026-11', view: 'departments' }, manager);
    expect(data.getMonthlyReport).toHaveBeenCalledWith('2026-11', { id: manager.id, role: 'MANAGER' });
    expect(report.payload).toMatchObject({
      summary: { employeeCount: 1, departmentCount: 1 },
      departments: [{ departmentName: 'Kỹ thuật', employeeCount: 1 }],
    });
    expect(JSON.stringify(report)).not.toContain('Khác');
    data.listDevices.mockResolvedValue([{ name: 'Kiosk A', location: 'Cổng A', status: 'OFFLINE',
      lastSeen: null, ip: '192.0.2.88', token: 'DO_NOT_SEND_TOKEN' }]);
    const devices = await executeAssistantTool('get_device_status', { status: 'OFFLINE' }, admin);
    expect(devices.payload).toMatchObject({ matchedCount: 1, devices: [{ name: 'Kiosk A', status: 'OFFLINE' }] });
    expect(JSON.stringify(devices)).not.toMatch(/192\.0\.2\.88|DO_NOT_SEND/);
  });

  it.each([
    [manager, 'Chức vụ nhân viên Nguyễn Văn A là gì?', 'get_employee_profile'],
    [manager, 'Xem lương của Nguyễn Văn A', 'get_employee_payroll_detail'],
    [manager, 'Xem báo cáo chấm công tháng này', 'get_monthly_report'],
    [admin, 'Thiết bị nào đang offline?', 'get_device_status'],
    [employee, 'Mã nhân viên của tôi là gì?', 'get_employee_profile'],
  ] as const)('offers the right tool for %s asking %s', async (actor, message, toolName) => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Kết quả' });
    await chatWithAssistant(actor, { message }, { client: { interactions: { create } } });
    expect(create.mock.calls[0][0].tools).toEqual([expect.objectContaining({ name: toolName })]);
  });

  it('returns a scoped profile and contacts locally without exporting data to Gemini', async () => {
    const create = vi.fn();
    const deps = { client: { interactions: { create } } };
    data.findEmployeeProfiles.mockResolvedValue([candidate]);
    data.getEmployeeContact.mockResolvedValue({ email: 'employee@example.invalid', phone: '0900000000' });
    const profile = await chatWithAssistant(manager, { message: 'Cho tôi thông tin nhân viên Nguyễn Văn A' }, deps);
    expect(profile.reply).toContain('NV-002');
    expect(profile.reply).toContain('Kỹ thuật');
    expect(profile.citations[0].targetPath).toBe(`/app/manager/employees/${uuid}`);
    const contact = await chatWithAssistant(manager, { message: 'Email nhân viên Nguyễn Văn A' }, deps);
    expect(contact.reply).toContain('employee@example.invalid');
    expect(contact.excludeFromHistory).toBe(true);
    expect(contact.reply).not.toContain('0900000000');
    expect(data.getEmployeeContact).toHaveBeenCalledTimes(1);
    expect(data.getEmployeeContact).toHaveBeenCalledWith({ id: manager.id, role: 'MANAGER' }, uuid);

    const denied = await chatWithAssistant(employee, { message: 'Email nhân viên NV-777' }, deps);
    expect(denied.reply).toContain('không có quyền');
    expect(data.getEmployeeContact).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });
});
