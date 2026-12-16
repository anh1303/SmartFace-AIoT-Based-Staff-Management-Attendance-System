import { z } from 'zod';
import { isValidIsoDate } from '../conversation/assistant.time.js';

export const PERIOD_RE = /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/;
export const MAX_ATTENDANCE_RANGE_DAYS = 62;
export const MAX_DETAIL_ITEMS = 20;
const MAX_POLICY_QUERY_CHARS = 300;
export const employeeSearchSchema = z.string().trim().min(1).max(100);

export const payrollCalculationRangeSchema = z.object({
  start_date: z.string().refine(isValidIsoDate),
  end_date: z.string().refine(isValidIsoDate),
  as_of: z.string().datetime(),
  is_partial: z.boolean(),
}).partial();

const isoDateField = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Ngày không hợp lệ theo lịch YYYY-MM-DD')
  .optional();

export const searchPolicyArgsSchema = z
  .object({
    query: z.string().trim().min(1, 'Cần nhập từ khóa tra cứu chính sách').max(MAX_POLICY_QUERY_CHARS),
    limit: z.coerce.number().int().min(1).max(5).optional(),
  })
  .strip();

export const dateRangeArgsSchema = z
  .object({
    from: isoDateField,
    to: isoDateField,
  })
  .strip();

export const attendanceMetric = z.enum([
  'workDays', 'totalWorkingHours', 'lateStatusDays', 'earlyLeaveStatusDays', 'penalizedLateEarlyHours',
  'approvedOvertimeHours', 'pendingOvertimeHours', 'absentDays', 'needsReviewDays',
]);
export const attendanceSummaryArgsSchema = dateRangeArgsSchema.extend({
  metrics: z.array(attendanceMetric).min(1).max(attendanceMetric.options.length).optional(),
});
export const approvalsArgsSchema = dateRangeArgsSchema.extend({
  view: z.enum(['counts']).optional(),
});

export const payrollDetailArgsSchema = z
  .object({
    period: z
      .string()
      .trim()
      .regex(PERIOD_RE, 'Kỳ lương phải có định dạng YYYY-MM')
      .optional(),
    view: z.enum(['net_salary']).optional(),
  })
  .strip();

export const dashboardMetric = z.enum([
  'scheduled_count',
  'employee_count',
  'checked_in_count',
  'working_count',
  'checked_out_count',
  'on_time_count',
  'late_arrivals',
  'early_departures',
  'late_or_early_count',
  'not_checked_in_count',
  'overdue_not_checked_in',
  'not_yet_started_count',
]);
export const dashboardArgsSchema = z.object({
  metrics: z.array(dashboardMetric).min(1).max(dashboardMetric.options.length).optional(),
}).strip();
