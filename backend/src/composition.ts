import * as attendance from './modules/attendance/public.js';
import { configureShiftAttendance } from './modules/shifts/shift.attendance-port.js';
import { configureEmployeeIntegration } from './modules/employees/employee.integration-port.js';
import * as auth from './modules/auth/public.js';
import * as biometrics from './modules/biometrics/public.js';
import * as shifts from './modules/shifts/public.js';
import * as payroll from './modules/payroll/public.js';
import * as employees from './modules/employees/public.js';
import * as dashboard from './modules/dashboard/public.js';
import { getMonthlyReport } from './modules/reports/index.js';
import { listDevices } from './modules/devices/public.js';
import { formatVNDateISO } from './common/utils.js';
import { configureAuthBiometrics } from './modules/auth/auth.biometrics-port.js';
import { configureAttendancePayroll } from './modules/attendance/aggregation/attendance.payroll-port.js';
import { configureAssistantDataPort } from './modules/assistant/index.js';

configureShiftAttendance(attendance);
configureAuthBiometrics(biometrics);
configureAttendancePayroll(payroll);
configureAssistantDataPort({
  readEmployeeDetailPage: async (actor, query) => {
    const scope = await employees.getEmployeeScope(actor, 'read');
    return employees.readScopedEmployeeDetailPage(
      query.self ? { AND: [scope, { user_id: actor.id }] } : scope,
      query,
    );
  },
  resolveEmployeeIdentity: async (userId) => {
    const emp = await employees.findEmployeeByUserId(userId, undefined, 'identity');
    if (!emp || emp.status !== 'ACTIVE') return null;
    return {
      employeeUuid: emp.id,
      employeeCode: emp.employee_code,
      fullName: emp.full_name,
      departmentId: emp.departmentId ?? null,
      departmentName: emp.department?.name ?? null,
      positionName: emp.position?.name ?? null,
    };
  },
  getDailySummaries: (query, requester, scopeMode) =>
    attendance.getDailySummaries(query, requester, scopeMode),
  getPendingAdjustmentsForApproval: (filter, requester) =>
    attendance.getPendingAdjustmentsForApproval(filter, requester),
  listPayrolls: (payrollPeriod, employeeIdOrCode, requester) =>
    payroll.listPayrolls(payrollPeriod, employeeIdOrCode, requester),
  getEmployeeShiftsByFilter: (filter) =>
    shifts.getEmployeeShiftsByFilter(filter),
  listAssignedShiftTimeSlots: async (actor, filter) => {
    const scope = await employees.getEmployeeScope(actor, 'read');
    return shifts.listAssignedShiftTimeSlots(
      filter.self ? { AND: [scope, { user_id: actor.id, status: 'ACTIVE' }] } : scope,
      filter,
    );
  },
  getTodayDashboard: (actor) =>
    dashboard.getTodayDashboard(actor, 'manage'),
  countActiveEmployees: async (actor) =>
    employees.countScopedEmployees(await employees.getEmployeeScope(actor, 'manage')),
  findEmployeeProfiles: async (actor, search, activeOnly) =>
    (await employees.findScopedEmployeeProfiles(actor, search, activeOnly)).map(employee => ({
      employeeUuid: employee.id,
      employeeCode: employee.employee_code,
      fullName: employee.full_name,
      department: employee.department?.name ?? null,
      position: employee.position?.name ?? null,
      status: employee.status,
      joinedOn: formatVNDateISO(employee.createdAt),
      faceEnrolled: employee._count.face_embeddings > 0,
      fingerprintEnrolled: employee.fingerprint_enrolled,
    })),
  getEmployeeContact: employees.findScopedEmployeeContact,
  getMonthlyReport,
  listDevices: async () => (await listDevices()).map(({ name, location, status, lastSeen }) =>
    ({ name, location, status, lastSeen })),
});
configureEmployeeIntegration({
  get findAuthUserByUsername() { return auth.findAuthUserByUsername },
  get createAuthUser() { return auth.createAuthUser },
  get updateAuthUser() { return auth.updateAuthUser },
  get getDefaultRole() { return auth.getDefaultRole },
  get deleteAuthUser() { return auth.deleteAuthUser },
  get generateRandomPassword() { return auth.generateRandomPassword },
  get deleteBiometricsForEmployee() { return biometrics.deleteBiometricsForEmployee },
  get faceEnrollmentSummarySelect() { return biometrics.faceEnrollmentSummarySelect },
  get hasActiveFaceEnrollment() { return biometrics.hasActiveFaceEnrollment },
  get deleteShiftsForEmployee() { return shifts.deleteShiftsForEmployee },
  get hasAttendanceActivity() { return attendance.hasAttendanceActivity },
  get hasPayrollActivity() { return payroll.hasPayrollActivity },
});
