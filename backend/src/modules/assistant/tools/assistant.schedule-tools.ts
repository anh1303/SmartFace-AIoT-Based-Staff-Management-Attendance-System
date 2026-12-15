import { formatShiftTime } from '../../shifts/public.js';
import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { getAssistantDataPort } from './assistant.data-port.js';
import { canReadManagementData, canReadPersonalData } from '../security/assistant.access.js';
import type { ShiftHoursIntent } from '../conversation/assistant.schedule-intent.js';
import type { AssistantChatResponse } from '../assistant.types.js';

const ASSIGNED_SHIFT_TOOL = 'get_assigned_shift_times';
const DISPLAY_LIMIT = 20;

export async function readAssignedShiftTimes(
  intent: ShiftHoursIntent, actor: AuthUser,
): Promise<Pick<AssistantChatResponse, 'reply' | 'citations' | 'toolsUsed'>> {
  const role = actor.role.toUpperCase();
  if (!actor.id || !canReadPersonalData(role)) {
    return { reply: 'Tài khoản của bạn không có quyền tra cứu lịch phân ca.', citations: [], toolsUsed: [] };
  }
  const { period, shift, display } = intent;
  if (!period) {
    return {
      reply: 'Bạn muốn xem giờ ca vào ngày nào hoặc tháng nào?',
      citations: [], toolsUsed: [],
    };
  }
  const self = intent.self || role === 'EMPLOYEE';
  const rows = await getAssistantDataPort().listAssignedShiftTimeSlots({ id: actor.id, role }, {
    ...period, shiftType: shift.code, self, limit: DISPLAY_LIMIT + 1,
  });
  const truncated = rows.length > DISPLAY_LIMIT;
  const leading = rows.slice(0, DISPLAY_LIMIT);
  const times = new Map<string, string>();
  let incomplete = false;
  for (const row of leading) {
    const start = formatShiftTime(row.start_time, '');
    const end = formatShiftTime(row.end_time, '');
    const day = row.work_date.toISOString().slice(0, 10);
    const midnight = end && start && end < start ? ' ngày hôm sau' : '';
    const hours = display === 'start' && start ? `bắt đầu lúc **${start}**`
      : display === 'end' && end ? `kết thúc lúc **${end}**${midnight}`
        : display === 'both' && start && end ? `**${start}–${end}**${midnight}` : undefined;
    if (!hours) incomplete = true;
    else times.set(`${day}:${hours}`, period.from === period.to
      ? hours : `${day.split('-').reverse().join('/')}: ${hours}`);
  }
  const lines = [...times.values()];
  let reply = !rows.length ? `Không có lịch phân **${shift.label}** trong thời gian được hỏi.`
    : !lines.length ? `Lịch phân **${shift.label}** chưa có giờ cần tra cứu.`
      : lines.length === 1 ? `${shift.label}: ${lines[0]}.`
        : `${shift.label}\n${lines.map(line => `- ${line}`).join('\n')}`;
  if (incomplete && lines.length) reply += '\nMột số phân ca chưa có đủ giờ cần tra cứu.';
  if (truncated) reply += '\nCòn khung giờ khác trong lịch phân ca.';

  const targetPath = canReadManagementData(role) ? '/app/manager/schedule' : '/app/employee/schedule';
  const citationPeriod = period.from === period.to ? period.from : `${period.from}..${period.to}`;
  return { reply, toolsUsed: [ASSIGNED_SHIFT_TOOL], citations: [{
    id: `schedule:${shift.code}:${citationPeriod}:${self ? 'self' : 'scope'}`,
    kind: self ? 'schedule' : 'schedule_scope',
    period: citationPeriod, label: 'Lịch phân ca', targetPath,
  }] };
}
