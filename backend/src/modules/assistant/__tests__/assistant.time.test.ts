import { describe, expect, it } from 'vitest';
import { resolveQuestionPeriod } from '../conversation/assistant.time.js';
import { resolveToolPeriod } from '../conversation/assistant.turn-plan.js';

describe('assistant question periods', () => {
  it.each([
    ['hom nay', '2026-12-15', '2026-12-15'],
    ['ngay mai', '2026-12-16', '2026-12-16'],
    ['thang truoc', '2026-11-01', '2026-11-30'],
    ['thang toi', '2027-01-01', '2027-01-31'],
    ['ngay 1/12/2026', '2026-12-01', '2026-12-01'],
  ])('resolves %s to the intended dates', (question, from, to) => {
    expect(resolveQuestionPeriod(question, '2026-12-15')).toEqual({ from, to });
  });

  it.each(['ngay 31/11/2026', 'hom qua va hom nay'])('leaves %s unresolved', question => {
    expect(resolveQuestionPeriod(question, '2026-12-15')).toBeUndefined();
  });

  it('uses different date ranges for current attendance, schedules, and payroll', () => {
    const today = '2026-12-15';
    expect(resolveToolPeriod('get_my_attendance_summary', 'gio cong thang nay', today))
      .toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(resolveToolPeriod('get_my_schedule', 'lich lam viec thang nay', today))
      .toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolveToolPeriod('get_my_payroll_detail', 'luong thang truoc', today)).toEqual({ period: '2026-11' });
  });
});
