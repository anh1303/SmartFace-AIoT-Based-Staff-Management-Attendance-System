import { z } from 'zod';
import { formatVNDateISO } from '../../../common/utils.js';
import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { getAssistantDataPort } from './assistant.data-port.js';
import { employeeSearchSchema, PERIOD_RE } from './assistant.tool-schemas.js';
import { canReadDevices, canReadManagementData, canReadPersonalData } from '../security/assistant.access.js';
import type { AssistantFunctionToolDeclaration, AssistantToolExecutionResult } from '../assistant.types.js';

const periodSchema = z.string().regex(PERIOD_RE).optional();

const profileTool: AssistantFunctionToolDeclaration = {
  type: 'function', name: 'get_employee_profile',
  description: 'Hồ sơ: mã, tên, chức vụ, phòng ban, trạng thái, ngày vào làm và đăng ký sinh trắc.',
  parameters: { type: 'object', properties: {
    employee: { type: 'string', description: 'Tên hoặc mã, bỏ trống để xem bản thân.' },
  } },
};
const biometricsTool: AssistantFunctionToolDeclaration = {
  type: 'function', name: 'get_biometric_enrollment_summary',
  description: 'Đếm nhân viên đang hoạt động đã đăng ký khuôn mặt, vân tay hoặc cả hai.',
  parameters: { type: 'object', properties: {} },
};
const reportTool: AssistantFunctionToolDeclaration = {
  type: 'function', name: 'get_monthly_report',
  description: 'Báo cáo theo tháng: lịch ca, công, đúng giờ, OT, trễ/sớm, vắng, lương tổng hợp và lượt quét theo phương thức.',
  parameters: { type: 'object', properties: {
    period: { type: 'string', description: 'YYYY-MM; mặc định tháng này.' },
    view: { type: 'string', enum: ['summary', 'departments', 'daily', 'leaderboard', 'scan_methods'] },
  } },
};
const deviceTool: AssistantFunctionToolDeclaration = {
  type: 'function', name: 'get_device_status',
  description: 'Tên, vị trí, trạng thái kết nối và lần liên lạc cuối của thiết bị. Chỉ đọc, chỉ Admin.',
  parameters: { type: 'object', properties: {
    query: { type: 'string', description: 'Tên hoặc vị trí.' },
    status: { type: 'string', enum: ['ONLINE', 'OFFLINE', 'MAINTENANCE'] },
  } },
};

const profileSchema = z.object({ employee: employeeSearchSchema.optional() });
const reportSchema = z.object({
  period: periodSchema,
  view: z.enum(['summary', 'departments', 'daily', 'leaderboard', 'scan_methods']).default('summary'),
});
const deviceSchema = z.object({
  query: employeeSearchSchema.optional(),
  status: z.enum(['ONLINE', 'OFFLINE', 'MAINTENANCE']).optional(),
});
const DEVICE_LIMIT = 20;

export function getScopedToolDeclarations(role: string): AssistantFunctionToolDeclaration[] {
  if (!canReadPersonalData(role)) return [];
  return [
    profileTool,
    ...(canReadManagementData(role) ? [biometricsTool, reportTool] : []),
    ...(canReadDevices(role) ? [deviceTool] : []),
  ];
}

export async function executeScopedTool(
  name: string, args: object, actor: AuthUser,
): Promise<AssistantToolExecutionResult | undefined> {
  if (![profileTool, biometricsTool, reportTool, deviceTool].some(tool => tool.name === name)) return undefined;
  const role = actor.role.toUpperCase();
  const forbidden = { isError: true, payload: { error: 'FORBIDDEN' }, citations: [] };
  const invalid = { isError: true, payload: { error: 'INVALID_ARGUMENTS' }, citations: [] };
  if (!actor.id || !getScopedToolDeclarations(role).some(tool => tool.name === name)) return forbidden;
  const port = getAssistantDataPort();
  const requester = { id: actor.id, role };
  const date = formatVNDateISO(new Date());
  const scope = role === 'ADMIN' ? 'COMPANY' : 'DEPARTMENT';

  if (name === profileTool.name) {
    const parsed = profileSchema.safeParse(args);
    if (!parsed.success) return invalid;
    const search = parsed.data.employee;
    if (search && !canReadManagementData(role)) return forbidden;
    const matches = await port.findEmployeeProfiles(requester, search);
    const match = matches.length === 1 ? matches[0] : undefined;
    const targetPath = !search ? '/app/account/profile' : match
      ? `/app/manager/employees/${match.employeeUuid}`
      : `/app/manager/employees?search=${encodeURIComponent(search)}`;
    return {
      isError: false,
      payload: {
        scope: search ? scope : 'SELF',
        found: Boolean(match),
        ambiguous: matches.length > 1,
        ...(match ? { profile: {
          employeeCode: match.employeeCode, fullName: match.fullName, department: match.department,
          position: match.position, status: match.status, joinedOn: match.joinedOn,
          faceEnrolled: match.faceEnrolled, fingerprintEnrolled: match.fingerprintEnrolled,
        } } : { candidates: matches.slice(0, 5).map(({ employeeCode, department }) => ({ employeeCode, department })) }),
      },
      citations: [{ id: `profile:${targetPath}`, kind: match || !search ? 'profile' : 'employees',
        ...(match && search ? { subject: match.employeeCode } : {}),
        label: search ? (match ? 'Hồ sơ nhân viên' : 'Danh sách nhân viên') : 'Hồ sơ cá nhân', targetPath, period: date }],
    };
  }

  if (name === biometricsTool.name) {
    const rows = await port.findEmployeeProfiles(requester, undefined, true);
    const both = rows.filter(row => row.faceEnrolled && row.fingerprintEnrolled).length;
    const face = rows.filter(row => row.faceEnrolled).length;
    const fingerprint = rows.filter(row => row.fingerprintEnrolled).length;
    return {
      isError: false,
      payload: { scope, activeEmployees: rows.length, faceEnrolled: face, fingerprintEnrolled: fingerprint,
        bothEnrolled: both, atLeastOneEnrolled: face + fingerprint - both,
        notEnrolled: rows.length - (face + fingerprint - both) },
      citations: [{ id: `enrollment:${date}`, kind: 'employees', label: 'Quản lý sinh trắc học',
        targetPath: '/app/manager/biometrics', period: date }],
    };
  }

  if (name === reportTool.name) {
    const parsed = reportSchema.safeParse(args);
    if (!parsed.success) return invalid;
    const report = await port.getMonthlyReport(parsed.data.period ?? date.slice(0, 7), requester);
    let details: Record<string, unknown> = {};
    switch (parsed.data.view) {
      case 'departments':
        details = { departments: report.departments.filter(row => row.employeeCount > 0)
          .map(({ color: _color, ...row }) => row) };
        break;
      case 'daily':
        details = { dailyPunctuality: report.dailyPunctuality };
        break;
      case 'scan_methods':
        details = { scanMethods: report.biometrics };
        break;
      case 'leaderboard':
        details = { leaderboard: report.leaderboard.slice(0, 10)
          .map(({ rank, employeeId, punchCount, overtimeHours, lateEarlyHours, absenceCount, onTimeRate }) =>
            ({ rank, employeeCode: employeeId, punchCount, overtimeHours, lateEarlyHours, absenceCount, onTimeRate })),
        truncated: report.leaderboard.length > 10 };
        break;
    }
    const summary = { ...report.summary, departmentCount: report.departments.filter(row => row.employeeCount > 0).length };
    return {
      isError: false,
      payload: { scope, period: report.selectedPeriod, summary, ...details },
      citations: [{ id: `reports:${report.selectedPeriod}`, kind: 'reports', label: `Báo cáo kỳ ${report.selectedPeriod}`,
        targetPath: `/app/manager/reports?period=${report.selectedPeriod}`, period: report.selectedPeriod }],
    };
  }

  const parsed = deviceSchema.safeParse(args);
  if (!parsed.success) return invalid;
  const query = parsed.data.query?.toLocaleLowerCase('vi-VN');
  const all = await port.listDevices();
  const matches = all.filter(device => (!parsed.data.status || device.status === parsed.data.status) &&
    (!query || [device.name, device.location].some(value => value?.toLocaleLowerCase('vi-VN').includes(query))));
  return {
    isError: false,
    payload: {
      scope, totalDevices: all.length, matchedCount: matches.length,
      counts: Object.fromEntries(['ONLINE', 'OFFLINE', 'MAINTENANCE'].map(status =>
        [status, all.filter(device => device.status === status).length])),
      devices: matches.slice(0, DEVICE_LIMIT).map(({ name, location, status, lastSeen }) => ({ name, location, status, lastSeen })),
      truncated: matches.length > DEVICE_LIMIT,
    },
    citations: [{ id: `devices:${date}`, kind: 'devices', label: 'Danh sách thiết bị',
      targetPath: '/app/manager/devices', period: date }],
  };
}
