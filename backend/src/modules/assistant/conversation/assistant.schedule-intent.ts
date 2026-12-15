import { normalizeVietnamese } from './assistant.text.js';
import { DATE_REFERENCE, resolveQuestionPeriod } from './assistant.time.js';
import type { AssistantHistoryItem } from '../assistant.types.js';

const SHIFT_TYPES = {
  'ca khac': { code: 'OTHER', label: 'Ca khác' },
  'ca sang': { code: 'MORNING', label: 'Ca sáng' },
  'ca chieu': { code: 'AFTERNOON', label: 'Ca chiều' },
  'ca hanh chinh': { code: 'OFFICE_HOURS', label: 'Ca hành chính' },
  'ca dem': { code: 'NIGHT', label: 'Ca đêm' },
} as const;

type ShiftType = (typeof SHIFT_TYPES)[keyof typeof SHIFT_TYPES];
const SHIFT = /\b(ca khac|ca sang|ca chieu|ca hanh chinh|ca dem)\b/;
const START = /\b(?:bat dau(?: luc)?(?: may gio| khi nao)?|gio vao|vao(?: luc)? may gio)\b/;
const END = /\b(?:ket thuc(?: luc)?(?: may gio| khi nao)?|gio ra|tan ca(?: luc)?(?: may gio)?)\b/;
const HOURS = /\b(?:tu may gio den may gio|khung gio|may gio|gio lam viec)\b/;
const POLICY = /\b(?:quy dinh|noi quy|chinh sach)\b/;
const SELF = /\b(?:cua )?(?:toi|minh)\b/;

export type ShiftHoursIntent = {
  shift: ShiftType;
  self: boolean;
  display: 'start' | 'end' | 'both';
  period?: ReturnType<typeof resolveQuestionPeriod>;
};

function directShiftHours(question: string, today: string): ShiftHoursIntent | undefined {
  if (POLICY.test(question)) return undefined;
  const match = SHIFT.exec(question);
  const start = START.test(question);
  const end = END.test(question);
  if (!match || (!start && !end && !HOURS.test(question))) return undefined;

  // Only take the direct path when every remaining word belongs to this lookup.
  const remainder = question.replace(/^(?:cho (?:toi|minh) (?:biet|xem) |xem |tra cuu )/, '')
    .replace(SHIFT, '').replace(DATE_REFERENCE, '').replace(START, '').replace(END, '').replace(HOURS, '')
    .replace(SELF, '').replace(/\b(?:va|la|luc|tu|den)\b|[?.,!]/g, '').trim();
  if (remainder) return undefined;
  const subject = question.replace(/^cho (?:toi|minh) (?:biet|xem) /, '');
  return {
    shift: SHIFT_TYPES[match[1] as keyof typeof SHIFT_TYPES],
    self: SELF.test(subject),
    display: start === end ? 'both' : start ? 'start' : 'end',
    period: resolveQuestionPeriod(question, today),
  };
}

export function planShiftHours(
  question: string, history: AssistantHistoryItem[], today: string,
): ShiftHoursIntent | undefined {
  const direct = directShiftHours(question, today);
  if (direct) return direct;
  if (!/^con /u.test(question) || question.replace(/^con /u, '').replace(DATE_REFERENCE, '').replace(/[?.!]/g, '').trim()) {
    return undefined;
  }
  const previous = history.filter(item => item.role === 'user').at(-1);
  const previousIntent = previous && directShiftHours(normalizeVietnamese(previous.text), today);
  return previousIntent && { ...previousIntent, period: resolveQuestionPeriod(question, today) };
}

export function asksAboutAssignedShift(question: string): boolean {
  const time = question.match(DATE_REFERENCE) || /\b(?:tuan|thang|ngay) (?:nay|truoc|sau|toi|\d+)\b/.test(question);
  return Boolean(time && !POLICY.test(question) &&
    (SHIFT.test(question) || /\b(?:lich (?:phan ca|ca|lam viec)|ca lam viec)\b/.test(question)));
}

export function asksAboutAssignedShiftHours(question: string): boolean {
  return asksAboutAssignedShift(question) && (START.test(question) || END.test(question) || HOURS.test(question));
}
