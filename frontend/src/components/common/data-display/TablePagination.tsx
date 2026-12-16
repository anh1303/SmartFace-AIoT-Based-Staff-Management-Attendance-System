import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const pageSize = 25;
const number = new Intl.NumberFormat('vi-VN');

export function useTablePagination<T>(rows: T[]) {
  const [selection, setSelection] = useState({ page: 1, count: rows.length });
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = selection.count === rows.length ? selection.page : 1;
  const start = (page - 1) * pageSize;
  const visibleRows = rows.slice(start, start + pageSize);
  const pagination = pageCount > 1 ? (
    <nav aria-label="Phân trang bảng" className="flex flex-wrap items-center justify-between gap-3 py-3">
      <p role="status" className="text-sm text-[var(--text-sub)]">
        {number.format(start + 1)}–{number.format(start + visibleRows.length)} / {number.format(rows.length)} kết quả
      </p>
      <div className="flex items-center gap-2">
        <button type="button" className="sf-button" disabled={page === 1}
          onClick={() => setSelection({ page: page - 1, count: rows.length })}>
          <ChevronLeft size={16} aria-hidden="true" /> Trước
        </button>
        <span className="px-1 tabular-nums">{page}/{pageCount}</span>
        <button type="button" className="sf-button" disabled={page === pageCount}
          onClick={() => setSelection({ page: page + 1, count: rows.length })}>
          Sau <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </nav>
  ) : null;

  return { visibleRows, pagination };
}
