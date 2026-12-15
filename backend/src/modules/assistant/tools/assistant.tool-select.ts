import type { AssistantFunctionToolDeclaration } from '../assistant.types.js';

// Keyword groups (matched on accent-stripped text) -> tools that can answer them.
const GROUPS: Array<{ pattern: RegExp; tools: string[] }> = [
  { pattern: /\b(?:luong|phieu luong|thuc linh|payroll|phu cap|khau tru|tru luong)\b/,
    tools: ['get_my_payroll_detail', 'get_employee_payroll_detail', 'get_monthly_report'] },
  { pattern: /\b(?:cham cong|check[- ]?in|check[- ]?out|di muon|di tre|ve som|vang|gio lam|gio cong|ngay cong|vao lam|di lam|co mat|chua quet|ot|tang ca)\b/,
    tools: ['get_my_attendance_summary', 'get_employee_attendance_summary', 'get_today_attendance_overview', 'get_pending_approvals_summary'] },
  { pattern: /\b(?:lich|ca lam|phan ca|ca sang|ca chieu|ca toi)\b/,
    tools: ['get_my_schedule', 'get_employee_schedule'] },
  { pattern: /\b(?:duyet|cho duyet|phe duyet)\b/, tools: ['get_pending_approvals_summary'] },
  { pattern: /\b(?:ho so|thong tin nhan vien|email|so dien thoai|phong ban|chuc vu)\b/, tools: ['get_employee_profile'] },
  { pattern: /\b(?:sinh trac|van tay|khuon mat|face id)\b/, tools: ['get_biometric_enrollment_summary'] },
  { pattern: /\b(?:bao cao|thong ke|bieu do)\b/, tools: ['get_monthly_report'] },
  { pattern: /\b(?:thiet bi|device|raspberry|pi)\b/, tools: ['get_device_status'] },
];

/**
 * Narrow the role-permitted tools to the ones relevant to the question.
 * Never widens permissions: the result is always a subset of `allowed`.
 * Falls back to the full allowed set when no topic is recognised so answers (including
 * history-dependent follow-ups like "Thế còn tháng trước?") are not lost.
 */
export function selectToolsForQuestion(
  allowed: AssistantFunctionToolDeclaration[], normalizedQuestion: string,
): AssistantFunctionToolDeclaration[] {
  const wanted = new Set<string>(['search_company_policy']);
  let matched = false;
  for (const group of GROUPS) {
    if (!group.pattern.test(normalizedQuestion)) continue;
    matched = true;
    group.tools.forEach(tool => wanted.add(tool));
  }
  if (!matched) return allowed;
  const selected = allowed.filter(tool => wanted.has(tool.name));
  return selected.length > 1 ? selected : allowed;
}
