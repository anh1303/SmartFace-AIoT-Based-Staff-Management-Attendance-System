import { normalizeVietnamese } from './assistant.text.js';
import { resolveQuestionPeriod } from './assistant.time.js';
import type { AssistantHistoryItem } from '../assistant.types.js';
import { isStandalonePolicyQuestion } from '../knowledge/assistant.policy-intent.js';

type DashboardCount = 'checked_in_count' | 'late_arrivals' | 'early_departures';
export type SimpleAnswer =
  | { kind: 'dashboard_counts'; metrics: DashboardCount[] }
  | { kind: 'working_hours'; from: string; to: string }
  | { kind: 'net_salary'; period: string };

const CURRENT_DAY = /\b(?:hom nay|hien tai|bay gio|luc nay)\b/;
const TIME_REFERENCE = /\b(?:hom nay|hom qua|ngay mai|hien tai|bay gio|luc nay|\d{1,2} ngay (?:toi|sap toi|qua|gan nhat)|tuan (?:nay|truoc|sau|toi)|thang (?:nay|truoc|sau|toi|\d{1,2})|nam nay)\b|\b\d{4}-\d{2}\b|\b\d{1,2}[/.-]\d{1,2}\b/;
const FOLLOW_UP = /\b(?:con|vay|the thi|truoc do|phan tren|vua neu|vua roi|tiep theo|ngay do|ky do|thang do|so do|ca do|dieu do|nhan vien do|quy dinh do|truong hop do|giai thich them|cu the hon|vi sao|tai sao)\b/;
const COMPLEX_QUESTION = /\b(?:so sanh|doi chieu|phan tich|dua tren|bao gom|chi tiet|nguyen nhan|the nao|anh huong|dong thoi|kem|va|hoac)\b/;
const PERSONAL = /\b(?:toi|minh|cua toi|cua minh|ca nhan)\b/;
const HISTORY_CONSTRAINT = /\b(?:chi tinh|chi xem|chi lay|bo qua|loai tru|khong hien|phong ban|chi nhanh|bo phan)\b/;
const NAMED_EMPLOYEE = /\b(?:nv-?\d+|(?:cua|cho) (?:nhan vien )?(?!(?:toi|minh|ban|chinh toi|chinh minh|he thong|cong ty|phong ban|thang|ky)\b)[a-z]+ [a-z]+)\b/;

export function planAssistantTurn(
  question: string,
  history: AssistantHistoryItem[],
  today: string,
): { history: AssistantHistoryItem[]; toolName?: string; simpleAnswer?: SimpleAnswer; requiresManager?: boolean } {
  // If a turn might refer to earlier messages or span several domains, preserve the full bounded context.
  const withoutPairedPunctuality = question.replace(/\b(?:di muon va ve som|di tre va ve som|ve som va di muon|ve som va di tre)\b/g, 'di muon ve som');
  if (FOLLOW_UP.test(question) || COMPLEX_QUESTION.test(withoutPairedPunctuality) ||
    history.some(item => item.role === 'user' && HISTORY_CONSTRAINT.test(normalizeVietnamese(item.text)))) return { history };

  const month = today.slice(0, 7);
  if (/^(?:ngay )?hom nay (?:da )?co bao nhieu (?:nhan vien|nguoi) (?:da )?check[- ]?in[?.!]*$/.test(question)) {
    return {
      history: [],
      toolName: 'get_today_attendance_overview',
      simpleAnswer: { kind: 'dashboard_counts', metrics: ['checked_in_count'] },
    };
  }
  if (/^(?:ngay )?hom nay (?:co )?bao nhieu (?:nhan vien|nguoi) (?:di (?:muon|tre)(?: va)? ve som|ve som(?: va)? di (?:muon|tre))[?.!]*$/.test(question)) {
    return {
      history: [],
      toolName: 'get_today_attendance_overview',
      simpleAnswer: { kind: 'dashboard_counts', metrics: ['late_arrivals', 'early_departures'] },
    };
  }
  if (/^(?:thang nay (?:toi|minh) (?:da )?lam(?: duoc)? bao nhieu gio(?: cong)?|(?:tong )?(?:so )?gio cong (?:cua (?:toi|minh) )?thang nay(?: la bao nhieu)?)[?.!]*$/.test(question)) {
    return {
      history: [],
      toolName: 'get_my_attendance_summary',
      simpleAnswer: { kind: 'working_hours', from: `${month}-01`, to: today },
    };
  }
  if (/^(?:luong thuc linh thang nay (?:cua (?:toi|minh) )?(?:la )?bao nhieu|thang nay (?:toi|minh) (?:nhan|thuc linh) bao nhieu (?:tien )?luong)[?.!]*$/.test(question)) {
    return { history: [], toolName: 'get_my_payroll_detail', simpleAnswer: { kind: 'net_salary', period: month } };
  }

  const policyQuestion = /\b(?:quy dinh|noi quy|chinh sach|dieu \d+)\b/.test(question);
  if (policyQuestion) {
    return isStandalonePolicyQuestion(question) ? { history: [], toolName: 'search_company_policy' } : { history };
  }
  const personal = PERSONAL.test(question);
  const namedEmployee = NAMED_EMPLOYEE.test(question) ||
    /\bnhan vien (?!(?:di|ve|dang|da|chua|co|nao|kiem|thuoc|cua|tu|o|trong|phong|lam|can|duoc|check)\b)[a-z]+ [a-z]+\b/.test(question);
  const hasTime = TIME_REFERENCE.test(question);
  const report = /\b(?:bao cao|thong ke theo thang|tong (?:quy |chi )?luong|luong (?:cua )?(?:cong ty|phong ban))\b/.test(question);
  const schedule = /\b(?:lich phan ca|lich ca|lich lam viec|ca nao|lam ca|co ca)\b/.test(question);
  const profile = /\b(?:ho so|thong tin|chi tiet|ma|ten|gioi tinh|chuc vu|phong ban|ngay vao lam)\b/.test(question) &&
    /\b(?:nhan vien|ca nhan|cua toi|cua minh)\b/.test(question);
  const domains = [
    [report, 'get_monthly_report'],
    [/\b(?:thiet bi|may cham cong|kiosk)\b/.test(question) && !/\bcham cong bang\b/.test(question), 'get_device_status'],
    [/\b(?:luong|phieu luong|thuc linh)\b/.test(question) && !report && namedEmployee, 'get_employee_payroll_detail'],
    [/\b(?:phieu luong|luong thuc linh|thuc linh)\b/.test(question) && !report && !namedEmployee, 'get_my_payroll_detail'],
    [personal && /\bluong\b/.test(question) && !report && !namedEmployee && !/\b(?:cham cong|gio cong|ngay cong|di muon|di tre|ve som|ot|tang ca)\b/.test(question), 'get_my_payroll_detail'],
    [schedule && namedEmployee && !report, 'get_employee_schedule'],
    [schedule && hasTime && personal && !namedEmployee, 'get_my_schedule'],
    [/\b(?:cham cong|gio cong|ngay cong|di muon|di tre|ve som)\b/.test(question) && namedEmployee && !report, 'get_employee_attendance_summary'],
    [hasTime && personal && !namedEmployee && /\b(?:cham cong|gio cong|gio lam|ngay cong|di muon|di tre|ve som|vang mat|tang ca|ot)\b/.test(question), 'get_my_attendance_summary'],
    [/\b(?:cho xet duyet|cho duyet)\b/.test(question) && !report, 'get_pending_approvals_summary'],
    [profile && !/\b(?:luong|cham cong|lich ca|di muon|ve som|bao cao)\b/.test(question), 'get_employee_profile'],
    [/\b(?:sinh trac|face id|van tay|khuon mat)\b/.test(question) &&
      /\b(?:dang ky|cap nhat|da co|chua co|trang thai)\b/.test(question),
    personal || namedEmployee ? 'get_employee_profile' : 'get_biometric_enrollment_summary'],
    [!personal && CURRENT_DAY.test(question) &&
      !namedEmployee && !report &&
      /\b(?:tong quan cham cong|nhan vien|nguoi|ai)\b/.test(question) &&
      /\b(?:check[- ]?in|check[- ]?out|tong quan cham cong|di tre|di muon|ve som|dang lam viec|co ca|vao lam|di lam|co mat)\b/.test(question),
    'get_today_attendance_overview'],
  ] as const;
  const toolNames = [...new Set(domains.filter(([matches]) => matches).map(([, tool]) => tool))];
  return toolNames.length === 1 ? {
    history: [], toolName: toolNames[0],
    ...(toolNames[0] === 'get_employee_profile' && namedEmployee ? { requiresManager: true } : {}),
  } : { history };
}

export function resolveToolPeriod(
  toolName: string | undefined, question: string, today: string,
): Record<string, string> | undefined {
  if (!toolName || /\b(?:tu|den|ke tu|gan nhat|sap toi)\b/.test(question)) return undefined;
  const period = resolveQuestionPeriod(question, today);
  if (!period) return undefined;
  switch (toolName) {
    case 'get_my_schedule':
    case 'get_employee_schedule':
    case 'get_pending_approvals_summary':
      return period;
    case 'get_my_attendance_summary':
    case 'get_employee_attendance_summary':
      return /\bthang nay\b/.test(question) ? { from: period.from, to: today } : period;
    case 'get_my_payroll_detail':
    case 'get_employee_payroll_detail':
    case 'get_monthly_report':
      return /\bthang (?:nay|truoc|sau|toi)\b/.test(question) ? { period: period.from.slice(0, 7) } : undefined;
    default:
      return undefined;
  }
}

export function renderSimpleAnswer(
  intent: SimpleAnswer,
  payload: Record<string, unknown>,
): string | undefined {
  if (intent.kind === 'dashboard_counts') {
    const metrics = payload.metrics as Record<string, unknown> | undefined;
    if (!metrics || Object.keys(metrics).length !== intent.metrics.length) return undefined;
    if (intent.metrics[0] === 'checked_in_count') {
      const count = metrics.checked_in_count;
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return undefined;
      return `Số nhân viên đã check-in: **${count} người**.`;
    }
    const late = renderGroupCount('Số nhân viên đi muộn', metrics.late_arrivals);
    const early = renderGroupCount('Số nhân viên về sớm', metrics.early_departures);
    return late && early ? `- ${late}\n- ${early}` : undefined;
  }

  if (payload.linked !== true) return undefined;
  const numberFormat = new Intl.NumberFormat('vi-VN');
  if (intent.kind === 'working_hours') {
    const range = payload.effectiveRange as { from?: string; to?: string } | undefined;
    const metrics = payload.metrics as { totalWorkingHours?: number; needsReviewDays?: number } | undefined;
    const hours = metrics?.totalWorkingHours;
    if (range?.from !== intent.from || range.to !== intent.to || payload.hasData !== true ||
      payload.clamped !== false || typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 ||
      metrics?.needsReviewDays !== 0) return undefined;
    return `Tổng giờ công: **${numberFormat.format(hours)} giờ**.`;
  }

  const payslip = payload.payslip as Record<string, unknown> | null | undefined;
  const salary = payslip?.netSalary;
  if (payload.period !== intent.period || payload.found !== true || !payslip ||
    typeof salary !== 'number' || !Number.isFinite(salary) ||
    payslip.needsRecalculation !== false || payslip.requiresReconciliation !== false) return undefined;
  const amount = `**${numberFormat.format(salary)} ₫**`;
  if (payslip.status === 'PENDING') return `Thực lĩnh tạm tính: ${amount}.`;
  if (payslip.status === 'FINALIZED' || payslip.status === 'CONFIRMED' || payslip.status === 'PAID') {
    return `Lương thực lĩnh: ${amount}.`;
  }
  return undefined;
}

function renderGroupCount(label: string, value: unknown): string | undefined {
  const group = value as { count?: unknown; employeeCodes?: unknown; truncated?: unknown } | undefined;
  const count = group?.count;
  const codes = group?.employeeCodes;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0 ||
    !Array.isArray(codes) || !codes.every(code => typeof code === 'string' && /^[a-z0-9_-]+$/i.test(code)) ||
    new Set(codes).size !== codes.length ||
    (group?.truncated === true ? codes.length >= count : group?.truncated !== false || codes.length !== count)) {
    return undefined;
  }
  const details = codes.length ? ` (${codes.map(code => `\`${code}\``).join(', ')}${group?.truncated ? ', …' : ''})` : '';
  return `${label}: **${count} nhân viên**${details}.`;
}

export function simpleAnswerArguments(
  intent: SimpleAnswer,
  proposed: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const args = proposed ?? {};
  switch (intent.kind) {
    case 'dashboard_counts':
      return { metrics: intent.metrics };
    case 'working_hours':
      if ((args.from !== undefined && args.from !== intent.from) ||
        (args.to !== undefined && args.to !== intent.to) ||
        (args.metrics !== undefined &&
          (!Array.isArray(args.metrics) || args.metrics.length !== 1 || args.metrics[0] !== 'totalWorkingHours'))) {
        return undefined;
      }
      return { from: intent.from, to: intent.to, metrics: ['totalWorkingHours'] };
    case 'net_salary':
      if ((args.period !== undefined && args.period !== intent.period) ||
        (args.view !== undefined && args.view !== 'net_salary')) return undefined;
      return { period: intent.period, view: 'net_salary' };
  }
}
