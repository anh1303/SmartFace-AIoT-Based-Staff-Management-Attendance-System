import { describe, expect, it } from 'vitest';
import { buildAnswerContext } from '../conversation/assistant.answer-context.js';
import type { AssistantCitation, AssistantCitationKind } from '../assistant.types.js';

const now = new Date('2026-12-15T03:24:00Z');
const employee = { id: 'test-user', username: 'test-user', role: 'EMPLOYEE' };
const admin = { ...employee, role: 'ADMIN' };
const manager = { ...employee, role: 'MANAGER', department: 'Kỹ thuật' };

function source(kind: AssistantCitationKind, period?: string): AssistantCitation {
  return { id: kind, kind, label: kind, targetPath: '/app/employee/attendance', period };
}

describe('assistant answer context', () => {
  it('shows the Vietnamese clock for a current snapshot and only the date for a daily question', () => {
    const dashboard = [source('dashboard', '2026-12-15')];
    expect(buildAnswerContext(dashboard, admin, 'hien tai bao nhieu nguoi dang lam viec', now))
      .toEqual([{ time: '10:24, 15/12/2026', scope: 'Hệ thống' }]);
    expect(buildAnswerContext(dashboard, admin, 'hom nay bao nhieu nguoi di muon', now))
      .toEqual([{ time: '15/12/2026', scope: 'Hệ thống' }]);
  });

  it('shows the actual days queried for monthly attendance and the payslip month for payroll', () => {
    expect(buildAnswerContext([source('attendance', '2026-12-01..2026-12-15')], employee, 'thang nay', now))
      .toEqual([{ time: 'Tháng 12/2026 (01/12 đến 15/12)', scope: 'Bạn' }]);
    expect(buildAnswerContext([source('payroll', '2026-11')], manager, 'luong cua toi thang truoc', now))
      .toEqual([{ time: 'Tháng 11/2026', scope: 'Bạn' }]);
  });

  it('uses the authenticated department and keeps distinct personal and team contexts', () => {
    const citations = [
      source('dashboard', '2026-12-15'),
      source('approvals', '2026-12-15..2026-12-15'),
      source('schedule', '2026-12-15..2026-12-21'),
    ];
    expect(buildAnswerContext(citations, manager, 'hom nay va tuan toi', now)).toEqual([
      { time: '15/12/2026', scope: 'Phòng ban: Kỹ thuật' },
      { time: '15/12/2026 đến 21/12/2026', scope: 'Bạn' },
    ]);
    expect(buildAnswerContext([citations[0]], { ...manager, department: 'Phòng A' }, 'hom nay', now))
      .toEqual([{ time: '15/12/2026', scope: 'Phòng A' }]);
  });

  it('separates a company policy answer from personalized or historical data', () => {
    expect(buildAnswerContext([source('policy')], employee, 'quy dinh lam du cong', now))
      .toEqual([{ scope: 'Chính sách công ty' }]);
    expect(buildAnswerContext([source('policy'), source('attendance', '2026-12-14')], employee, 'hom qua', now))
      .toEqual([{ time: '14/12/2026', scope: 'Bạn' }]);
  });

  it('groups multiple citations for the same employee into one concise context row without repeating employee code', () => {
    const subjectCitations: AssistantCitation[] = [
      { ...source('profile', '2026-12-16'), id: 'p1', subject: 'NV-019' },
      { ...source('attendance', '2026-12-01..2026-12-16'), id: 'a1', subject: 'NV-019' },
      { ...source('schedule', '2026-12-16..2026-12-22'), id: 's1', subject: 'NV-019' },
      { ...source('payroll', '2026-12'), id: 'pay1', subject: 'NV-019' },
    ];
    expect(buildAnswerContext(subjectCitations, admin, 'cho toi toan bo thong tin cua nguyen quang anh', now))
      .toEqual([{ time: 'Tháng 12/2026', scope: 'Nhân viên NV-019' }]);

    const dayAndRange: AssistantCitation[] = [
      { ...source('profile', '2026-12-16'), id: 'p2', subject: 'NV-019' },
      { ...source('attendance', '2026-12-01..2026-12-16'), id: 'a2', subject: 'NV-019' },
    ];
    expect(buildAnswerContext(dayAndRange, admin, 'thong tin va cham cong nv-019', now))
      .toEqual([{ time: '01/12/2026 đến 16/12/2026', scope: 'Nhân viên NV-019' }]);

    const touchingRanges: AssistantCitation[] = [
      { ...source('profile', '2026-12-16'), id: 'p3', subject: 'NV-019' },
      { ...source('attendance', '2026-12-01..2026-12-16'), id: 'a3', subject: 'NV-019' },
      { ...source('schedule', '2026-12-16..2026-12-22'), id: 's3', subject: 'NV-019' },
    ];
    expect(buildAnswerContext(touchingRanges, admin, 'cham cong va lich lam viec nv-019', now))
      .toEqual([{ time: '01/12/2026 đến 22/12/2026', scope: 'Nhân viên NV-019' }]);
  });
});
