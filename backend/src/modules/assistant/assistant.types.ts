export type AssistantCitationKind =
  | 'policy'
  | 'attendance'
  | 'attendance_scope'
  | 'payroll'
  | 'payroll_scope'
  | 'schedule'
  | 'schedule_scope'
  | 'dashboard'
  | 'employees'
  | 'profile'
  | 'reports'
  | 'devices'
  | 'navigation'
  | 'biometrics'
  | 'approvals';

export interface AssistantCitation {
  id: string;
  kind: AssistantCitationKind;
  label: string;
  targetPath: string;
  version?: string;
  period?: string;
  subject?: string;
}

export interface AssistantTokenUsage {
  inputTokens: number;
  cachedInputTokens?: number;
  outputTokens: number;
  thoughtTokens: number;
  toolUseTokens: number;
  totalTokens: number;
}

export interface AssistantHistoryItem {
  role: 'user' | 'assistant';
  text: string;
  listContext?: AssistantListContext;
}

export interface AssistantListContext {
  kind: 'payroll' | 'attendance' | 'schedule' | 'employees';
  from: string;
  to: string;
  page: number;
  self: boolean;
  expanded?: boolean;
  attendanceMetric?: 'hours' | 'late' | 'early' | 'punctuality';
}

export interface AssistantChatRequest {
  message: string;
  history?: AssistantHistoryItem[];
}

export interface AssistantAnswerContext {
  time?: string;
  scope: string;
}

export interface AssistantChatResponse {
  reply: string;
  listContext?: AssistantListContext;
  excludeFromHistory?: boolean;
  context?: AssistantAnswerContext[];
  citations: AssistantCitation[];
  toolsUsed: string[];
  model: string;
  usage?: AssistantTokenUsage;
}

export interface AssistantEmployeeIdentity {
  employeeUuid: string;
  employeeCode: string;
  fullName: string;
  departmentId: number | null;
  departmentName: string | null;
  positionName: string | null;
}

export interface AssistantScopedEmployee {
  employeeUuid: string;
  employeeCode: string;
  fullName: string;
  department: string | null;
  position: string | null;
  status: string;
  joinedOn: string;
  faceEnrolled: boolean;
  fingerprintEnrolled: boolean;
}

export interface AssistantDailySummaryRow {
  id: string;
  employee_id: string; // employee_code
  employee_uuid: string; // UUID
  date: string; // YYYY-MM-DD
  total_working_hours: number;
  late_early: number;
  overtime: number;
  overtime_candidate_hours: number;
  overtime_status: string;
  status: string;
  is_absent: boolean;
  is_shift_ended: boolean;
  first_check_in: Date | string | null;
  last_check_out: Date | string | null;
  review_status: string;
  requires_review: boolean;
  review_reason: string | null;
  policy_version: string | null;
  // Matches attendance.details.ts:27 projectAttendanceDetails() return type (`unknown`) under strict TS
  calculation_details?: unknown;
}

export interface AssistantPendingAdjustmentRow {
  id: string;
  employeeCode: string;
  date: string; // YYYY-MM-DD
  kind: 'OVERTIME' | 'LATE_EARLY' | 'ABSENCE' | string;
  hours: number;
  amount: number;
  status: string;
}

// Structural match for PayrollBreakdown (payroll-rates.ts:14) so composition.ts compiles under strict:true
interface AssistantPayrollBreakdown {
  base_salary: number;
  overtime_pay: number;
  late_early_deduction: number;
  absence_deduction: number;
  allowance: number;
  net_salary: number;
}

export interface AssistantPayrollRow {
  payroll_id: string;
  employee_id: string;
  period: string;
  hourly_rate: number;
  total_working_hours: number;
  total_overtime: number;
  total_late_early: number;
  total_absence_penalty: number;
  approved_absence_count: number | null;
  calculation_range: unknown;
  allowance: number;
  net_salary: number;
  overtime_rate: number | null;
  late_penalty_rate: number | null;
  breakdown: AssistantPayrollBreakdown | null;
  updated_at?: string;
  requires_reconciliation: boolean;
  needs_recalculation: boolean;
  status: 'PENDING' | 'FINALIZED' | 'CONFIRMED' | 'PAID';
}

export interface AssistantShiftRow {
  employee_id: string;
  work_date: Date | string;
  shift_type: string | null;
  start_time: Date | string | null;
  end_time: Date | string | null;
  work_shifts?: {
    shift_name: string;
    start_time: Date | string;
    end_time: Date | string;
  } | null;
}

export interface AssistantRequester {
  id?: string;
  role?: string;
}

export interface AssistantTodayDashboardSnapshot {
  dateStr: string;
  dateFormatted: string;
  kpis: {
    workingEmployeesCount: number;
    totalEmployees: number;
    checkInCount: number;
    currentlyWorkingCount: number;
    checkOutCount: number;
  };
  punctuality: {
    onTimeCount: number;
    lateCount: number;
    notCheckedInCount: number;
    onTimePct: number;
    latePct: number;
    notCheckedInPct: number;
    donutData: Array<{ name: string; value: number; color: string }>;
  };
  shifts: Array<{
    id: string;
    name: string;
    timeRange: string;
    startTime: string;
    endTime: string;
    count: number;
    type: string;
    liveStatus: {
      code: 'UPCOMING' | 'ONGOING' | 'ENDED';
      label: string;
      style: string;
    };
  }>;
  departmentProgress: Array<{
    name: string;
    scheduled: number;
    total: number;
    pct: number;
    color: string;
  }>;
  employeeList: Array<{
    employeeId: string;
    fullName: string;
    avatar: string | null;
    department: string;
    hasShift: boolean;
    shiftName: string;
  }>;
  recentLogs: Array<{
    attendance_id: string;
    employee_id: string;
    employee_name: string;
    avatar?: string | null;
    type: string;
    timestamp: string;
    device_id: string | null;
    verification_score?: number | null;
    status: string;
    statusInfo: {
      label: string;
      style: string;
    };
  }>;
  alerts: {
    overdueEmployees: string[];
    upcomingShiftNotice: {
      name: string;
      time: string;
      minutesLeft: number;
    } | null;
  };
}

export interface AssistantFunctionToolDeclaration {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AssistantToolExecutionResult {
  isError: boolean;
  payload: Record<string, unknown>;
  citations: AssistantCitation[];
}

export type AssistantStreamEvent =
  | { type: 'status'; message: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; data: AssistantChatResponse }
  | { type: 'error'; statusCode: number; code?: string; message: string };
