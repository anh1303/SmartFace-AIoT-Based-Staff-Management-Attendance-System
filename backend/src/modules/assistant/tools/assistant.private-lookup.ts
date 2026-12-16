import { formatVNDateISO } from '../../../common/utils.js';
import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { getAssistantDataPort } from './assistant.data-port.js';
import { canReadManagementData, canReadPersonalData } from '../security/assistant.access.js';
import { escapeMarkdown, normalizeVietnamese } from '../conversation/assistant.text.js';
import type { AssistantChatResponse } from '../assistant.types.js';

type DirectLookup = { kind: 'profile' | 'email' | 'phone' | 'contact'; search?: string };
type LookupResult = Pick<AssistantChatResponse, 'reply' | 'citations'>;

export function parseDirectEmployeeLookup(input: string): DirectLookup | undefined {
  const text = input.trim().replace(/[?!.]+$/, '');
  const query = /^(?:(?:cho (?:tôi|toi|mình|minh)(?: xem| biết| biet)?|xem|tra cứu|tra cuu)\s+)?(thông tin liên hệ|thong tin lien he|liên hệ|lien he|email|số điện thoại|so dien thoai|thông tin|thong tin|hồ sơ|ho so)(?:\s+của|\s+cua)?\s+(?:(nhân viên|nhan vien)\s+)?([\p{L}\p{M}\d -]{1,100})$/iu.exec(text);
  if (!query) return undefined;
  const kindText = normalizeVietnamese(query[1]);
  const kind = kindText === 'email' ? 'email' : kindText === 'so dien thoai' ? 'phone'
    : kindText.includes('lien he') ? 'contact' : 'profile';
  const search = query[3].trim().replace(/\s+/g, ' ');
  const subject = normalizeVietnamese(search);
  if (/^(?:(?:chinh|ca nhan) )?(?:toi|minh|ca nhan)$/.test(subject)) return { kind };
  if (kind === 'profile' && !query[2]) return undefined;
  if (/\b(?:luong|cham cong|di muon|ve som|bao cao|la gi|bao nhieu|cua toi|thang nay|hom nay|gioi tinh)\b/.test(subject)) return undefined;
  return { kind, search };
}

export async function readDirectEmployeeLookup(
  lookup: DirectLookup, actor: AuthUser, now: Date,
): Promise<LookupResult> {
  const role = actor.role.toUpperCase();
  const isSelfCode = lookup.search && actor.employeeId &&
    normalizeVietnamese(lookup.search) === normalizeVietnamese(actor.employeeId);
  const search = isSelfCode ? undefined : lookup.search;
  if (!actor.id || !canReadPersonalData(role) || (search && !canReadManagementData(role))) {
    return { reply: 'Tài khoản của bạn không có quyền tra cứu hồ sơ này.', citations: [] };
  }
  const requester = { id: actor.id, role };
  const port = getAssistantDataPort();
  const matches = await port.findEmployeeProfiles(requester, search);
  if (matches.length !== 1) {
    return {
      reply: matches.length
        ? `Có nhiều hồ sơ phù hợp. Hãy nhập mã nhân viên (${matches.slice(0, 5).map(row => escapeMarkdown(row.employeeCode)).join(', ')}).`
        : 'Chưa tìm thấy hồ sơ trong phạm vi bạn được xem.',
      citations: [],
    };
  }
  const row = matches[0];
  const targetPath = search ? `/app/manager/employees/${row.employeeUuid}` : '/app/account/profile';
  const date = formatVNDateISO(now);
  const citations: LookupResult['citations'] = [{
    id: `profile:${targetPath}`, kind: 'profile', label: 'Hồ sơ nhân viên', targetPath, period: date,
    ...(search ? { subject: row.employeeCode } : {}),
  }];
  if (lookup.kind === 'profile') {
    const statuses: Record<string, string> = { ACTIVE: 'Đang hoạt động', INACTIVE: 'Ngừng hoạt động', TERMINATED: 'Đã nghỉ việc' };
    const lines = [
      `**${escapeMarkdown(row.fullName)}** · ${escapeMarkdown(row.employeeCode)}`,
      [row.position, row.department].filter((value): value is string => Boolean(value)).map(escapeMarkdown).join(' · '),
      `Trạng thái: ${statuses[row.status] ?? escapeMarkdown(row.status)}.`,
    ].filter(Boolean);
    return { reply: lines.join('\n'), citations };
  }
  const contact = await port.getEmployeeContact(requester, row.employeeUuid);
  if (!contact) return { reply: 'Không tìm thấy thông tin liên hệ trong phạm vi bạn được xem.', citations: [] };
  const reply = [];
  if (lookup.kind !== 'phone') reply.push(`Email: ${contact.email ? escapeMarkdown(contact.email) : 'Chưa có dữ liệu'}.`);
  if (lookup.kind !== 'email') reply.push(`Số điện thoại: ${contact.phone ? escapeMarkdown(contact.phone) : 'Chưa có dữ liệu'}.`);
  return { reply: reply.join('\n'), citations };
}
