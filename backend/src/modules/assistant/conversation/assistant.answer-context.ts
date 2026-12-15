import { formatVNDateISO, formatVNTime } from '../../../common/utils.js';
import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import type { AssistantAnswerContext, AssistantCitation } from '../assistant.types.js';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CURRENT_TIME = /\b(?:hien tai|bay gio|luc nay|dang lam viec)\b/;
const MONTH_QUESTION = /\bthang (?:nay|truoc|sau|toi|\d{1,2})\b/;

interface ParsedPeriod {
  raw: string;
  label: string;
  kind: 'month' | 'day' | 'range';
  from: string;
  to: string;
  monthKey?: string;
}

function dayLabel(iso: string): string {
  return iso.split('-').reverse().join('/');
}

function parsePeriod(period: string | undefined, question: string, now: Date): ParsedPeriod | undefined {
  if (!period) return undefined;
  if (ISO_MONTH.test(period)) {
    return {
      raw: period,
      label: `Tháng ${period.slice(5)}/${period.slice(0, 4)}`,
      kind: 'month',
      from: `${period}-01`,
      to: `${period}-31`,
      monthKey: period,
    };
  }

  const [from, to = from] = period.split('..');
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to)) return undefined;
  const sameMonth = from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : undefined;
  if (from === to) {
    const day = dayLabel(from);
    const label = from === formatVNDateISO(now) && CURRENT_TIME.test(question)
      ? `${formatVNTime(now).slice(0, 5)}, ${day}`
      : day;
    return { raw: period, label, kind: 'day', from, to, monthKey: sameMonth };
  }

  const label = sameMonth && MONTH_QUESTION.test(question)
    ? `Tháng ${from.slice(5, 7)}/${from.slice(0, 4)} (${dayLabel(from).slice(0, 5)} đến ${dayLabel(to).slice(0, 5)})`
    : `${dayLabel(from)} đến ${dayLabel(to)}`;
  return { raw: period, label, kind: 'range', from, to, monthKey: sameMonth };
}

function mergeScopePeriods(periods: ParsedPeriod[]): string | undefined {
  if (periods.length === 0) return undefined;

  const uniqueByLabel = new Map<string, ParsedPeriod>();
  for (const p of periods) {
    if (!uniqueByLabel.has(p.label)) uniqueByLabel.set(p.label, p);
  }
  const unique = Array.from(uniqueByLabel.values());
  if (unique.length === 1) return unique[0].label;

  // If all queried periods for the same scope belong to one month and include a monthly period (or 3+ overlapping sub-ranges),
  // collapse into a single concise month label (e.g. "Tháng 12/2026").
  const monthKeys = new Set(unique.map((p) => p.monthKey).filter(Boolean));
  if (monthKeys.size === 1 && unique.every((p) => p.monthKey)) {
    const monthPeriod = unique.find((p) => p.kind === 'month');
    if (monthPeriod) return monthPeriod.label;
  }

  // Drop single-day snapshots already covered by a broader range or month within the same scope.
  const broader = unique.filter((p) => p.kind !== 'day');
  const filtered = unique.filter((p) =>
    p.kind !== 'day' || !broader.some((b) => p.from >= b.from && p.to <= b.to),
  );
  const finalList = filtered.length > 0 ? filtered : unique;

  // Merge overlapping or touching day ranges (e.g. 01/12..16/12 + 16/12..22/12 -> 01/12/2026 đến 22/12/2026).
  if (finalList.length > 1 && finalList.every((p) => p.kind === 'range')) {
    const sorted = [...finalList].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    const merged: Array<{ from: string; to: string }> = [{ from: sorted[0].from, to: sorted[0].to }];
    for (let i = 1; i < sorted.length; i++) {
      const prev = merged[merged.length - 1];
      const cur = sorted[i];
      if (cur.from <= prev.to) {
        if (cur.to > prev.to) prev.to = cur.to;
      } else {
        merged.push({ from: cur.from, to: cur.to });
      }
    }
    return merged.map((r) => `${dayLabel(r.from)} đến ${dayLabel(r.to)}`).join(', ');
  }

  return finalList.map((p) => p.label).join(', ');
}

export function buildAnswerContext(
  citations: AssistantCitation[],
  actor: AuthUser,
  normalizedQuestion: string,
  now: Date,
): AssistantAnswerContext[] {
  const byScope = new Map<string, ParsedPeriod[]>();

  for (const citation of citations) {
    let scope: string;
    switch (citation.kind) {
      case 'attendance':
      case 'payroll':
      case 'schedule':
      case 'profile':
        scope = citation.subject ? `Nhân viên ${citation.subject}` : 'Bạn';
        break;
      case 'dashboard':
      case 'attendance_scope':
      case 'payroll_scope':
      case 'schedule_scope':
      case 'employees':
      case 'reports':
      case 'devices':
      case 'approvals': {
        const role = actor.role.toUpperCase();
        if (role !== 'ADMIN' && role !== 'MANAGER') continue;
        const department = actor.department?.trim();
        if (role === 'ADMIN') scope = 'Hệ thống';
        else if (!department) scope = 'Phòng ban của bạn';
        else scope = /^(?:phòng|ban|khối|bộ phận|trung tâm)(?:\s|$)/iu.test(department)
          ? department
          : `Phòng ban: ${department}`;
        break;
      }
      default:
        continue;
    }

    const parsed = parsePeriod(citation.period, normalizedQuestion, now);
    const list = byScope.get(scope) ?? [];
    if (parsed) list.push(parsed);
    byScope.set(scope, list);
  }

  if (byScope.size === 0 && citations.some(({ kind }) => kind === 'policy')) {
    return [{ scope: 'Chính sách công ty' }];
  }

  return Array.from(byScope.entries()).map(([scope, periods]) => {
    const time = mergeScopePeriods(periods);
    return { ...(time ? { time } : {}), scope };
  });
}
