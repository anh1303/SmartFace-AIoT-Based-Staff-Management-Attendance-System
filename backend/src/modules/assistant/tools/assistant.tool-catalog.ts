import { getScopedToolDeclarations } from './assistant.scoped-tools.js';
import { attendanceMetric, dashboardMetric } from './assistant.tool-schemas.js';
import { canReadManagementData, canReadPersonalData } from '../security/assistant.access.js';
import type { AssistantFunctionToolDeclaration } from '../assistant.types.js';

const TOOL_DECLARATIONS: Record<string, AssistantFunctionToolDeclaration> = {
  search_company_policy: {
    type: 'function',
    name: 'search_company_policy',
    description:
      'Tra Điều 01–10 về nội quy, chấm công, ca, OT, lương và quyền hạn.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
        },
        limit: {
          type: 'integer',
          description: '1–5 điều. Chọn 1 cho câu chỉ cần một điều.',
        },
      },
      required: ['query'],
    },
  },
  get_my_attendance_summary: {
    type: 'function',
    name: 'get_my_attendance_summary',
    description:
      'Chấm công cá nhân. Mặc định đầu tháng đến hôm nay, tối đa 62 ngày.',
    parameters: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: 'YYYY-MM-DD',
        },
        to: {
          type: 'string',
          description: 'YYYY-MM-DD',
        },
        metrics: {
          type: 'array',
          items: { type: 'string', enum: attendanceMetric.options },
          description: 'Chỉ chọn chỉ số được hỏi; bỏ trống khi cần chi tiết từng ngày hoặc giải thích.',
        },
      },
    },
  },
  get_my_payroll_detail: {
    type: 'function',
    name: 'get_my_payroll_detail',
    description:
      'Phiếu lương cá nhân: thực lĩnh, khoản tính và cảnh báo. PENDING: tạm tính; FINALIZED/CONFIRMED: đã chốt; PAID: đã thanh toán.',
    parameters: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          description: 'YYYY-MM, mặc định tháng này.',
        },
        view: {
          type: 'string',
          enum: ['net_salary'],
          description: 'Chọn net_salary nếu chỉ hỏi thực lĩnh.',
        },
      },
    },
  },
  get_my_schedule: {
    type: 'function',
    name: 'get_my_schedule',
    description:
      'Lịch ca cá nhân. Mặc định 7 ngày từ hôm nay, tối đa 31 ngày.',
    parameters: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: 'YYYY-MM-DD',
        },
        to: {
          type: 'string',
          description: 'YYYY-MM-DD',
        },
      },
    },
  },
  get_today_attendance_overview: {
    type: 'function',
    name: 'get_today_attendance_overview',
    description:
      'Chấm công hôm nay trong phạm vi quản lý.',
    parameters: {
      type: 'object',
      properties: {
        metrics: {
          type: 'array',
          items: { type: 'string', enum: dashboardMetric.options },
          description: 'Chỉ số được hỏi. late_or_early_count đếm người thuộc ít nhất một nhóm.',
        },
      },
    },
  },
  get_pending_approvals_summary: {
    type: 'function',
    name: 'get_pending_approvals_summary',
    description:
      'Ngày công và khoản OT, trễ/sớm, vắng đang chờ duyệt.',
    parameters: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: 'YYYY-MM-DD, mặc định đầu tháng.',
        },
        to: {
          type: 'string',
          description: 'YYYY-MM-DD, mặc định hôm nay.',
        },
        view: {
          type: 'string',
          enum: ['counts'],
          description: 'Chọn counts nếu chỉ hỏi số lượng chờ duyệt.',
        },
      },
    },
  },
};

export const MANAGED_PERSONAL_TOOLS = {
  get_employee_attendance_summary: 'get_my_attendance_summary',
  get_employee_payroll_detail: 'get_my_payroll_detail',
  get_employee_schedule: 'get_my_schedule',
} as const;

const managedDeclarations: AssistantFunctionToolDeclaration[] = Object.entries(MANAGED_PERSONAL_TOOLS)
  .map(([name, personalTool]) => {
    const { parameters, description } = TOOL_DECLARATIONS[personalTool];
    return { type: 'function', name,
      description: `Tra theo nhân viên trong phạm vi quyền. ${description.replace(' cá nhân', '')}`,
      parameters: { ...parameters, properties: {
        ...(parameters.properties as Record<string, unknown>),
        employee: { type: 'string', description: 'Mã hoặc tên nhân viên.' },
      }, required: ['employee'] },
    };
  });

export function getAllowedToolsForRole(roleInput: string): AssistantFunctionToolDeclaration[] {
  const role = (roleInput || '').toUpperCase();
  const tools: AssistantFunctionToolDeclaration[] = [TOOL_DECLARATIONS.search_company_policy];

  if (canReadPersonalData(role)) {
    tools.push(
      TOOL_DECLARATIONS.get_my_attendance_summary,
      TOOL_DECLARATIONS.get_my_payroll_detail,
      TOOL_DECLARATIONS.get_my_schedule,
    );
  }
  if (canReadManagementData(role)) {
    tools.push(
      TOOL_DECLARATIONS.get_today_attendance_overview,
      TOOL_DECLARATIONS.get_pending_approvals_summary,
      ...managedDeclarations,
    );
  }
  return [...tools, ...getScopedToolDeclarations(role)];
}
