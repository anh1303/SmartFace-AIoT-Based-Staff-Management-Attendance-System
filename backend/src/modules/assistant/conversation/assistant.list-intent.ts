import type { AssistantHistoryItem, AssistantListContext } from '../assistant.types.js';
import { normalizeVietnamese } from './assistant.text.js';
import { DATE_REFERENCE, isValidIsoDate, resolveQuestionPeriod } from './assistant.time.js';

export const MAX_LIST_PAGE = 500;
const EXPLICIT_MONTH = /\bthang (\d{1,2})(?:\/([2]\d{3})| nam ([2]\d{3}))?\b/;
const GROUP = /\b(?:(?:cua|theo|cho) )?(?:tung|moi|tat ca) (?:nhan vien|nguoi)\b/;
const SELF = /\b(?:cua |cho )?(?:toi|minh)\b/;
const DETAIL = /^(?:(?:cho (?:toi|minh) )?(?:xem |liet ke )?)?(?:chi tiet(?: bang luong| tung nguoi)?|tung (?:nhan vien|nguoi))(?: (?:cua |theo )?tung (?:nhan vien|nguoi))?(?: (?:di|voi|nhe))?$/;
const NEXT = /^(?:trang (?:tiep(?: theo)?|sau)|xem (?:them|tiep)(?: (?:di|voi|nhe))?|con (?:ai|nhung ai) nua)$/;

function monthBounds(year: number, month: number) {
  return {
    from: new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10),
    to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}

function readPeriod(question: string, today: string) {
  const month = EXPLICIT_MONTH.exec(question);
  if (!month) return resolveQuestionPeriod(question, today);
  const number = Number(month[1]);
  if (number < 1 || number > 12 || resolveQuestionPeriod(question, today)) return undefined;
  return monthBounds(Number(month[2] ?? month[3] ?? today.slice(0, 4)), number);
}

function listPeriod(kind: AssistantListContext['kind'], period: { from: string; to: string }, today: string) {
  if (kind === 'payroll') {
    if (period.from === period.to) return undefined;
    const [year, month] = period.from.split('-').map(Number);
    return monthBounds(year, month);
  }
  if (kind === 'attendance' && period.from <= today && period.to > today) return { ...period, to: today };
  return period;
}

function parseList(question: string, today: string, fromHistory = false): AssistantListContext | undefined {
  const core = question.replace(/^\s*(?:cho (?:toi|minh)(?: xem| biet)? |hay |lam on )/, '')
    .replace(/^(?:xem|liet ke|hien thi|bao cao|tra cuu) /, '').replace(/[?!.]+$/, '');
  const explicitSelf = SELF.test(core);
  const group = GROUP.test(core);
  const period = readPeriod(core, today);
  const topic = core.replace(EXPLICIT_MONTH, '').replace(DATE_REFERENCE, '')
    .replace(GROUP, '').replace(SELF, '').replace(/\s+/g, ' ').trim()
    .replace(/(?: (?:cua|trong|di|voi|nhe))+$/, '').trim();
  const mentionsTime = core.match(DATE_REFERENCE) || EXPLICIT_MONTH.test(core);
  if (mentionsTime && !period) return undefined;

  let kind: AssistantListContext['kind'];
  let attendanceMetric: AssistantListContext['attendanceMetric'];
  if (/^(?:bang luong|danh sach (?:luong|phieu luong)|phieu luong)$/.test(topic) ||
    group && /^luong thuc linh$/.test(topic) ||
    fromHistory && /^(?:tong quy luong|tong luong|tong chi luong|luong)$/.test(topic)) kind = 'payroll';
  else if (/^(?:bang cham cong|bang cong)$/.test(topic) ||
    (group || fromHistory) && /^(?:cham cong|(?:tong )?gio cong|ngay cong|(?:so ngay )?(?:di (?:muon|tre)(?: va ve som)?|ve som(?: va di (?:muon|tre))?))$/.test(topic)) {
    kind = 'attendance';
    if (/gio cong/.test(topic)) attendanceMetric = 'hours';
    else if (/di (?:muon|tre)/.test(topic)) attendanceMetric = /ve som/.test(topic) ? 'punctuality' : 'late';
    else if (/ve som/.test(topic)) attendanceMetric = 'early';
  }
  else if (/^(?:lich phan ca|lich lam viec|lich ca)$/.test(topic) && (group || period)) kind = 'schedule';
  else if (!mentionsTime && /^(?:danh sach nhan vien|danh sach ho so nhan vien|ho so nhan vien|ho so)$/.test(topic) &&
    (group || topic.startsWith('danh sach'))) kind = 'employees';
  else return undefined;

  const [year, month] = today.split('-').map(Number);
  const currentMonth = monthBounds(year, month);
  const range = listPeriod(kind, period ?? (kind === 'schedule' || kind === 'employees' ? { from: today, to: today } : currentMonth), today);
  if (!range) return undefined;
  return { kind, ...range, page: 1, self: explicitSelf, ...(attendanceMetric ? { attendanceMetric } : {}) };
}

export function planEmployeeList(
  normalized: string, history: AssistantHistoryItem[], today: string,
): AssistantListContext | 'clarify' | 'page-limit' | undefined {
  const question = normalized.replace(/[?!.]+$/, '');
  const next = NEXT.test(question);
  const detail = DETAIL.test(question);
  const last = history.at(-1);
  const context = last?.role === 'assistant' ? last.listContext : undefined;
  const validContext = context && isValidIsoDate(context.from) && isValidIsoDate(context.to) &&
    context.from <= context.to && Date.parse(context.to) - Date.parse(context.from) <= 30 * 86_400_000 &&
    Number.isInteger(context.page) && context.page >= 1 && context.page <= MAX_LIST_PAGE &&
    (context.kind !== 'payroll' || context.from.endsWith('-01') && context.from.slice(0, 7) === context.to.slice(0, 7));
  if (validContext && context) {
    if (next && context.page === MAX_LIST_PAGE) return 'page-limit';
    if (next || detail) {
      return { ...context, page: next ? context.page + 1 : context.page, expanded: next ? context.expanded : true };
    }
    if (context.kind !== 'employees' && question.startsWith('con ')) {
      const remainder = question.replace(EXPLICIT_MONTH, '').replace(DATE_REFERENCE, '').replace(/\s+/g, ' ').trim();
      const requested = readPeriod(question, today);
      if (requested && /^(?:con|con thi sao)$/.test(remainder)) {
        const period = listPeriod(context.kind, requested, today);
        return period ? { ...context, ...period, page: 1 } : 'clarify';
      }
    }
  }
  if (!detail) return next ? undefined : parseList(question, today);

  // Earlier replies may predate structured list context. Recover only from the last user question.
  const previous = history.filter(item => item.role === 'user').at(-1);
  if (!previous) return 'clarify';
  const previousList = parseList(normalizeVietnamese(previous.text), today, true);
  return previousList ? { ...previousList, expanded: true } : 'clarify';
}
