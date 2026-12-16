import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveWorkbook, type WorkbookSheet } from '../saveWorkbook';

afterEach(() => vi.unstubAllGlobals());

describe('lưu báo cáo Excel', () => {
  const sheets = (): WorkbookSheet[] => [
    { name: 'Báo cáo', headers: ['Báo cáo'], rows: [['Dữ liệu']] },
  ];

  it('chỉ xác nhận sau khi ghi và đóng tệp', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const picker = vi.fn().mockResolvedValue({ createWritable: async () => ({ write, close }) });
    vi.stubGlobal('window', { showSaveFilePicker: picker });
    expect(await saveWorkbook(sheets(), 'Bao_cao.xlsx')).toBe(true);
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'Bao_cao.xlsx' }));
    expect(write).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('không xác nhận khi người dùng hủy', async () => {
    vi.stubGlobal('window', { showSaveFilePicker: vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError')) });
    expect(await saveWorkbook(sheets(), 'Bao_cao.xlsx')).toBe(false);
  });
});
