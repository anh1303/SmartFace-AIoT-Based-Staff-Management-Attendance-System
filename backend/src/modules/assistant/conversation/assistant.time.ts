export { formatVNDateISO as vnToday } from '../../../common/utils.js';

const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const DATE_REFERENCE = /\b(?:(?:ngay )?(?:hom nay|hom qua)|ngay mai|hien tai|bay gio|luc nay|thang (?:nay|truoc|sau|toi)|(?:ngay )?(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}))\b/g;

export function resolveQuestionPeriod(question: string, today: string): { from: string; to: string } | undefined {
  const references = question.match(DATE_REFERENCE);
  if (references?.length !== 1) return undefined;
  const reference = references[0].replace(/^ngay (?=hom |\d)/, '');
  if (reference.startsWith('thang ')) {
    const offset = reference === 'thang truoc' ? -1 : reference === 'thang nay' ? 0 : 1;
    const [year, month] = today.split('-').map(Number);
    return {
      from: new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10),
      to: new Date(Date.UTC(year, month + offset, 0)).toISOString().slice(0, 10),
    };
  }
  const explicit = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(reference);
  const day = explicit
    ? `${explicit[3]}-${explicit[2].padStart(2, '0')}-${explicit[1].padStart(2, '0')}`
    : /^\d/.test(reference) ? reference
      : addDaysIso(today, reference === 'ngay mai' ? 1 : reference === 'hom qua' ? -1 : 0);
  return isValidIsoDate(day) ? { from: day, to: day } : undefined;
}

function diffDaysInclusive(from: string, to: string): number {
  const startMs = Date.parse(`${from}T00:00:00.000Z`);
  const endMs = Date.parse(`${to}T00:00:00.000Z`);
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

export function resolveDateRange(
  inputFrom: string | undefined,
  inputTo: string | undefined,
  defaultFrom: string,
  defaultTo: string,
  maxDays: number,
):
  | {
      ok: true;
      requestedRange: { from: string; to: string };
      effectiveRange: { from: string; to: string };
      clamped: boolean;
    }
  | { ok: false; message: string } {
  const from = inputFrom ?? defaultFrom;
  if (!isValidIsoDate(from)) {
    return { ok: false, message: 'Ngày truy vấn không hợp lệ theo lịch (định dạng YYYY-MM-DD).' };
  }
  const to = inputTo ?? (inputFrom ? addDaysIso(inputFrom, Math.min(maxDays - 1, 30)) : defaultTo);

  if (!isValidIsoDate(to)) {
    return { ok: false, message: 'Ngày truy vấn không hợp lệ theo lịch (định dạng YYYY-MM-DD).' };
  }
  if (from > to) {
    return { ok: false, message: 'Ngày bắt đầu (from) không được lớn hơn ngày kết thúc (to).' };
  }

  const requestedRange = { from, to };
  const days = diffDaysInclusive(from, to);
  if (days > maxDays) {
    const clampedTo = addDaysIso(from, maxDays - 1);
    return {
      ok: true,
      requestedRange,
      effectiveRange: { from, to: clampedTo },
      clamped: true,
    };
  }
  return {
    ok: true,
    requestedRange,
    effectiveRange: requestedRange,
    clamped: false,
  };
}
