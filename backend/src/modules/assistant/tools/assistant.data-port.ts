import type {
  AssistantDailySummaryRow,
  AssistantEmployeeIdentity,
  AssistantListContext,
  AssistantPayrollRow,
  AssistantPendingAdjustmentRow,
  AssistantRequester,
  AssistantShiftRow,
  AssistantTodayDashboardSnapshot,
  AssistantScopedEmployee,
} from '../assistant.types.js';
import type { MonthlyReportResponseDto } from '../../reports/index.js';

export interface AssistantDataPort {
  readEmployeeDetailPage: (
    actor: AssistantRequester,
    query: AssistantListContext & { skip: number; take: number },
  ) => Promise<Array<{
    employee_code: string;
    full_name: string;
    department?: { name: string } | null;
    position?: { name: string } | null;
    status?: string;
    createdAt?: Date;
    payrollRecords?: Array<{
      net_salary: unknown; status: string; total_working_hours?: unknown; total_overtime?: unknown; allowance?: unknown;
    }>;
    daily_attendance_summary?: Array<{
      attendance_status: string; total_working_hours: unknown; requires_review: boolean; work_date?: Date;
    }>;
    employee_shifts?: Array<{ start_time: Date | null; end_time: Date | null; work_date?: Date }>;
  }>>;
  resolveEmployeeIdentity: (userId: string) => Promise<AssistantEmployeeIdentity | null>;
  getDailySummaries: (
    query: Record<string, unknown>,
    requester: AssistantRequester,
    scopeMode?: 'read' | 'manage',
  ) => Promise<AssistantDailySummaryRow[]>;
  getPendingAdjustmentsForApproval: (
    filter: { startDate: string; endDate: string },
    requester: AssistantRequester,
  ) => Promise<AssistantPendingAdjustmentRow[]>;
  listPayrolls: (
    payrollPeriod?: string,
    employeeIdOrCode?: string,
    requester?: AssistantRequester,
  ) => Promise<AssistantPayrollRow[]>;
  getEmployeeShiftsByFilter: (filter: {
    employeeIds: [string, ...string[]];
    workDate: { gte: Date; lte: Date };
  }) => Promise<AssistantShiftRow[]>;
  listAssignedShiftTimeSlots: (
    actor: AssistantRequester,
    filter: { shiftType: string; from: string; to: string; limit: number; self: boolean },
  ) => Promise<Array<{ work_date: Date; start_time: Date | null; end_time: Date | null }>>;
  getTodayDashboard: (actor?: AssistantRequester) => Promise<AssistantTodayDashboardSnapshot>;
  countActiveEmployees: (actor: AssistantRequester) => Promise<number>;
  findEmployeeProfiles: (actor: AssistantRequester, search?: string, activeOnly?: boolean) => Promise<AssistantScopedEmployee[]>;
  getEmployeeContact: (actor: AssistantRequester, id: string) => Promise<{ email: string | null; phone: string | null } | null>;
  getMonthlyReport: (period: string, actor: AssistantRequester) => Promise<MonthlyReportResponseDto>;
  listDevices: () => Promise<Array<{ name: string; location: string | null; status: string; lastSeen: string | null }>>;
}

let activePort: AssistantDataPort | null = null;

export function configureAssistantDataPort(port: AssistantDataPort): void {
  activePort = port;
}

export function getAssistantDataPort(): AssistantDataPort {
  if (!activePort) {
    throw new Error('AssistantDataPort is not configured. Ensure composition.ts calls configureAssistantDataPort.');
  }
  return activePort;
}
