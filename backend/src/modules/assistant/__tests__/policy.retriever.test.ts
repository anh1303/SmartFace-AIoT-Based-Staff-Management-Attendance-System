import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizeVietnamese } from '../conversation/assistant.text.js';
import { searchCompanyPolicy } from '../knowledge/policy.retriever.js';

describe('policy.retriever v1.1', () => {
  it('normalizes Vietnamese diacritics and đ/Đ', () => {
    expect(normalizeVietnamese('Đi muộn & Nửa ca đêm')).toBe('di muon & nua ca dem');
  });

  it('maps "di muon" synonym to "đi trễ" and ranks Điều 06 first', () => {
    const res = searchCompanyPolicy('di muon 20 phut bi phat the nao', 3);
    expect(res.matches.length).toBeGreaterThan(0);
    expect(res.matches[0].articleNumber).toBe('06');
    expect(res.matches[0].targetPath).toBe('/policies#dieu-6');
  });

  it('maps "nua ca" to 2/3 & 1/2 threshold rules and prioritizes Điều 03', () => {
    const res = searchCompanyPolicy('quy dinh nua ca tinh du cong', 3);
    expect(res.matches.map((m) => m.articleNumber)).toContain('03');
    expect(res.matches[0].articleNumber).toBe('03');
    expect(res.matches[0].excerpt).toContain('29/10/2026');
  });

  it('matches acronym "OT" on word boundaries without false-matching "một" or "tốt"', () => {
    const res = searchCompanyPolicy('OT ca dem', 3);
    expect(res.matches[0].articleNumber).toBe('05');
  });

  it('preserves late paragraphs of Điều 07 (>1800 chars) when querying historical payslip reconciliation', () => {
    const res = searchCompanyPolicy('phieu luong lich su chua xac minh don gia doi soat', 2);
    const dieu07 = res.matches.find((m) => m.articleNumber === '07');
    expect(dieu07).toBeDefined();
    expect(dieu07!.excerpt.toLowerCase()).toContain('đối soát');
    expect(dieu07!.excerpt.length).toBeLessThanOrEqual(2200);
  });

  it('returns empty matches for unrelated out-of-scope queries', () => {
    const res = searchCompanyPolicy('thoi tiet sao hoa hom nay the nao');
    expect(res.matches).toEqual([]);
  });

  it('keeps backend company-policy.json in exact SHA-256 sync with frontend copy', () => {
    const backendPath = resolve(import.meta.dirname, '../knowledge/company-policy.json');
    const frontendPath = resolve(import.meta.dirname, '../../../../../frontend/src/content/company-policy.json');
    const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
    expect(hash(backendPath)).toBe(hash(frontendPath));
  });
});

describe('Vietnamese policy search boundaries', () => {
  it.each([
    ['di muon', '06'],
    ['đi muộn', '06'],
    ['nua ca', '03'],
    ['nửa ca', '03'],
    ['quen quet', '02'],
    ['thieu check-out', '02'],
  ])('ranks %s under Điều %s', (query, articleNumber) => {
    expect(searchCompanyPolicy(query).matches[0]).toMatchObject({ articleNumber });
  });

  it.each(['một', 'tốt', 'cốt', '', '   ', '!!!???', 'thoi tiet sao hoa hom nay'])(
    'does not infer overtime or fabricate a policy match for "%s"',
    (query) => expect(searchCompanyPolicy(query).matches).toEqual([]),
  );

  it('includes night-shift context alongside the overtime rule', () => {
    const { matches } = searchCompanyPolicy('OT ca dem');
    expect(matches[0]).toMatchObject({ articleNumber: '05' });
    expect(matches.map((match) => match.excerpt).join(' ')).toMatch(/qua đêm/i);
  });

  it.each(['phiếu lịch sử', 'chưa có kết quả tính lương'])(
    'includes the tail of Điều 07 for "%s"',
    (query) => {
      const match = searchCompanyPolicy(query).matches.find((item) => item.articleNumber === '07');
      expect(match?.excerpt).toMatch(/chưa có phiếu đúng kỳ thì hiển thị chưa có kết quả/i);
      expect(match!.excerpt.length).toBeLessThanOrEqual(2200);
    },
  );
});
