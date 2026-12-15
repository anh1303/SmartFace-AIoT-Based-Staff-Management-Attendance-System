import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';

export function readScopedEmployeeDetailPage(
  scope: Prisma.EmployeeWhereInput,
  filter: {
    kind: 'payroll' | 'attendance' | 'schedule' | 'employees';
    from: string; to: string; skip: number; take: number; expanded?: boolean;
  },
) {
  const { kind, from, to, skip, take } = filter;
  const dates = { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) };
  const period = from.slice(0, 7);
  const [year, month] = period.split('-').map(Number);
  const nextMonth = new Date(Date.UTC(year, month, 1) - 7 * 3_600_000);
  const payroll = {
    payroll_period: period,
    // Match the normal payroll list's exclusion of pending rows before hire.
    OR: [{ status: { not: 'PENDING' } }, { employee: { createdAt: { lt: nextMonth } } }],
  };
  const attendance = { work_date: dates };
  const schedule = { work_date: dates, OR: [{ shift_type: null }, { shift_type: { not: 'OFF' } }] };
  const dataFilter: Prisma.EmployeeWhereInput = kind === 'payroll' ? { payrollRecords: { some: payroll } }
    : kind === 'attendance' ? { daily_attendance_summary: { some: attendance } }
      : kind === 'schedule' ? { employee_shifts: { some: schedule } } : {};

  return prisma.employee.findMany({
    where: { AND: [scope, dataFilter] },
    orderBy: { employee_code: 'asc' },
    skip, take,
    select: {
      employee_code: true,
      full_name: true,
      ...kind === 'employees' ? {
        department: { select: { name: true } },
        position: { select: { name: true } },
        status: true,
        ...(filter.expanded ? { createdAt: true } : {}),
      } : {},
      ...kind === 'payroll' ? {
        payrollRecords: { where: payroll, select: { net_salary: true, status: true, ...(filter.expanded ? {
          total_working_hours: true, total_overtime: true, allowance: true,
        } : {}) } },
      } : {},
      ...kind === 'attendance' ? {
        daily_attendance_summary: { where: attendance, select: {
          attendance_status: true, total_working_hours: true, requires_review: true,
          ...(filter.expanded ? { work_date: true } : {}),
        } },
      } : {},
      ...kind === 'schedule' ? {
        employee_shifts: { where: schedule, orderBy: { work_date: 'asc' }, select: {
          start_time: true, end_time: true,
          ...(filter.expanded ? { work_date: true } : {}),
        } },
      } : {},
    },
  });
}
