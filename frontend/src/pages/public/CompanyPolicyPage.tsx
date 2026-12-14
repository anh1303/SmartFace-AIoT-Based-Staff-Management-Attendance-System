import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ScanFace,
  ArrowLeft,
  ArrowRight,
  Search,
  Printer,
  Clock,
  FileText,
  ShieldCheck,
  CheckCircle2,
  Scale,
  Wallet,
  X,
  HelpCircle,
} from 'lucide-react';
import { ScrollToTopButton } from '../../components/public/ScrollToTopButton';
import policy from '../../content/company-policy.json';

function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g).map((part, i) =>
        part.startsWith('**') ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : part.startsWith('`') ? (
          <code key={i}>{part.slice(1, -1)}</code>
        ) : part.startsWith('[') ? (
          <span key={i}>{part.slice(1, part.indexOf(']'))}</span>
        ) : (
          part
        ),
      )}
    </>
  );
}

const keyHighlights = [
  {
    icon: Clock,
    title: 'Công thực tế & Giờ tính lương',
    desc: 'Thời gian có mặt thực tế được đối chiếu theo lịch ca và cặp vào/ra hợp lệ để xác định giờ ghi công.',
  },
  {
    icon: Scale,
    title: 'Xét duyệt minh bạch theo ngày',
    desc: 'Các khoản OT, đi muộn/về sớm hoặc vắng ca chỉ được tính vào lương sau khi Quản lý kiểm tra và duyệt.',
  },
  {
    icon: Wallet,
    title: 'Chốt kỳ & Chi trả tách biệt',
    desc: 'Phiếu lương đã chốt xác nhận số liệu cuối kỳ để đối soát, độc lập với thời điểm chuyển khoản thực tế.',
  },
];

export const CompanyPolicyPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState<string>(policy.sections[0]?.id || '');

  const cleanTitle = (t: string) => t.replace(/^\d+\.\s*/, '');

  const normalize = (s: string) =>
    s
      .toLocaleLowerCase('vi-VN')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd');

  const query = normalize(search.trim());
  const sections = policy.sections.filter((s) =>
    !query ? true : normalize(JSON.stringify(s)).includes(query),
  );

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible?.target.id) setActiveId(visible.target.id);
      },
      { rootMargin: '-110px 0px -65% 0px', threshold: 0 },
    );
    policy.sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [sections.length]);

  return (
    <div className="sf-public sf-force-light">
      <header className="sf-public-nav">
        <Link to="/" className="sf-brand !p-0">
          <ScanFace size={30} />
          <span>SmartFace</span>
        </Link>
        <nav className="sf-public-actions" aria-label="Điều hướng chính">
          <Link to="/" className="sf-button transition-colors duration-200 hover:!text-blue-600">
            Trang chủ
          </Link>
          <Link to="/login" className="sf-button primary">
            Đăng nhập
            <ArrowRight size={15} />
          </Link>
        </nav>
      </header>

      <main>
        <section className="sf-policy-hero-v2">
          <div className="sf-policy-hero-inner">
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-blue-700 transition-colors"
            >
              <ArrowLeft size={15} />
              Về trang chủ
            </Link>

            <div className="sf-policy-pill mt-6">
              <ShieldCheck size={15} />
              <span>CÙNG MỘT QUY ĐỊNH · CÙNG MỘT CÁCH HIỂU</span>
            </div>

            <h1 className="text-4xl sm:text-5xl font-bold mt-4 tracking-tight text-slate-900">
              Chính sách công ty
            </h1>

            <p className="text-base leading-7 mt-4 max-w-2xl text-slate-700">
              Sổ tay chuẩn hóa toàn bộ quy tắc ghi nhận chấm công, xét duyệt OT và khoản phạt, cách tính lương và quy trình đối soát minh bạch trên hệ thống SmartFace.
            </p>

            <div className="sf-policy-search-wrap mt-7">
              <Search size={18} className="sf-policy-search-icon" />
              <input
                type="search"
                className="sf-policy-search-input"
                placeholder="Tìm nhanh quy định: nửa ca, OT, phụ cấp, đi muộn, ca đêm…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Tìm trong chính sách"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="sf-policy-search-clear"
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 mt-6 text-xs font-medium">
              <span className="sf-policy-meta-chip">
                <FileText size={14} />
                Phiên bản {policy.version}
              </span>
              <span className="sf-policy-meta-chip">
                <CheckCircle2 size={14} />
                Cập nhật {policy.updated}
              </span>
              <span className="sf-policy-meta-chip">
                <Clock size={14} />
                Múi giờ Việt Nam (UTC+7)
              </span>
              <button
                type="button"
                onClick={() => window.print()}
                className="sf-policy-meta-chip sf-policy-print-chip"
              >
                <Printer size={14} />
                In / Lưu PDF
              </button>
            </div>
          </div>
        </section>

        <div className="sf-policy-layout">
          <aside className="sf-policy-toc">
            <div className="sf-policy-toc-card">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 mb-3">
                Mục lục ({policy.sections.length})
              </h2>
              <nav aria-label="Mục lục chính sách" className="space-y-1">
                {policy.sections.map((s, idx) => (
                  <a
                    className={`sf-policy-toc-link ${activeId === s.id ? 'is-active' : ''}`}
                    href={`#${s.id}`}
                    key={s.id}
                  >
                    <span className="sf-policy-toc-num">{String(idx + 1).padStart(2, '0')}</span>
                    <span>{cleanTitle(s.title)}</span>
                  </a>
                ))}
              </nav>
              <button
                type="button"
                className="sf-button w-full mt-5 transition-colors duration-200 hover:!text-blue-600"
                onClick={() => window.print()}
              >
                <Printer size={16} />
                In chính sách
              </button>
            </div>
          </aside>

          <div className="min-w-0">
            {search && (
              <div role="status" className="sf-feedback mb-6">
                <span>
                  Tìm thấy <strong>{sections.length}</strong> mục phù hợp với từ khóa &ldquo;{search}&rdquo;.
                </span>
                <button
                  type="button"
                  className="underline font-semibold ml-auto"
                  onClick={() => setSearch('')}
                >
                  Xóa bộ lọc
                </button>
              </div>
            )}

            {!search && (
              <div className="sf-policy-highlights mb-8">
                {keyHighlights.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="sf-policy-highlight-card">
                      <div className="sf-policy-highlight-icon">
                        <Icon size={18} />
                      </div>
                      <h3>{item.title}</h3>
                      <p>{item.desc}</p>
                    </div>
                  );
                })}
              </div>
            )}

            {sections.map((s) => {
              const originalIndex = policy.sections.findIndex((item) => item.id === s.id) + 1;
              return (
                <section key={s.id} id={s.id} className="sf-policy-section">
                  <div className="sf-policy-section-head">
                    <span className="sf-policy-section-num">
                      {String(originalIndex).padStart(2, '0')}
                    </span>
                    <h2>{cleanTitle(s.title)}</h2>
                  </div>
                  {s.blocks.map((block, index) => {
                    if (block.type === 'table' && block.rows) {
                      return (
                        <div className="sf-table-scroll sf-panel my-5" key={index}>
                          <table className="sf-table">
                            <thead>
                              <tr>
                                {block.rows[0].map((cell, j) => (
                                  <th key={j}>
                                    <Inline text={cell} />
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {block.rows.slice(1).map((row, j) => (
                                <tr key={j}>
                                  {row.map((cell, k) => (
                                    <td key={k}>
                                      <Inline text={cell} />
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }
                    if (block.type === 'code') {
                      return (
                        <pre key={index}>
                          <code>{block.text}</code>
                        </pre>
                      );
                    }
                    if (block.type === 'heading') {
                      return (
                        <h3 key={index}>
                          <Inline text={block.text || ''} />
                        </h3>
                      );
                    }
                    if (block.type === 'list') {
                      return (
                        <ul key={index}>
                          {block.items?.map((item, j) => (
                            <li key={j}>
                              <Inline text={item} />
                            </li>
                          ))}
                        </ul>
                      );
                    }
                    if (block.type === 'ordered') {
                      return (
                        <ol key={index}>
                          {block.items?.map((item, j) => (
                            <li key={j}>
                              <Inline text={item} />
                            </li>
                          ))}
                        </ol>
                      );
                    }
                    return (
                      <p key={index}>
                        <Inline text={block.text || ''} />
                      </p>
                    );
                  })}
                </section>
              );
            })}

            {!sections.length && (
              <div className="sf-empty sf-panel">
                <p className="font-semibold text-base">Không tìm thấy quy định phù hợp.</p>
                <p className="text-sm mt-2">
                  Hãy thử từ khóa ngắn hơn như &ldquo;OT&rdquo;, &ldquo;phạt&rdquo;, &ldquo;ca đêm&rdquo; hoặc xóa bộ lọc.
                </p>
              </div>
            )}

            <div className="sf-policy-help-box mt-10">
              <div className="flex items-start gap-4">
                <div className="sf-policy-highlight-icon shrink-0">
                  <HelpCircle size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold">Cần đối chiếu hoặc giải đáp thêm?</h3>
                  <p className="text-sm mt-1 leading-6">
                    Đăng nhập vào không gian làm việc SmartFace để xem chi tiết bảng công, phiếu lương của bạn hoặc liên hệ trực tiếp bộ phận Nhân sự.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 shrink-0">
                <Link to="/login" className="sf-button primary">
                  Đăng nhập hệ thống
                  <ArrowRight size={16} />
                </Link>
              </div>
            </div>

            <div className="sf-policy-end">
              <p>
                Áp dụng theo chính sách cập nhật ngày <strong>{policy.updated}</strong>. Các phiếu lương lịch sử giữ nguyên đơn giá tại thời điểm chốt kỳ.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="sf-public-footer sf-dark-footer">
        <div className="sf-footer-bottom !pt-0">
          <Link className="sf-footer-logo" to="/">
            <ScanFace size={24} />
            <span>SmartFace</span>
          </Link>
          <div className="flex flex-wrap gap-6 text-sm">
            <Link to="/">Trang chủ</Link>
            <Link to="/login">Đăng nhập hệ thống</Link>
          </div>
        </div>
      </footer>
      <ScrollToTopButton />
    </div>
  );
};
