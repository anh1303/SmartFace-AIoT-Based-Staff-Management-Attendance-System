import { handleTabListKey } from '@/components/common/navigation/tabAccessibility';
import { SolutionInquirySection } from './SolutionInquirySection';
import { ScrollToTopButton } from '../../components/public/ScrollToTopButton';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ScanFace,
  ArrowRight,
  CalendarDays,
  Clock,
  Wallet,
  Users,
  ClipboardCheck,
  Check,
  ArrowUpRight,
  Mail,
  Phone,
  MapPin,
} from 'lucide-react';
const roles = [
  {
    name: 'Nhân viên',
    title: 'Tự xem công, hiểu rõ lương.',
    description:
      'Theo dõi lịch làm, nhật ký vào/ra và phiếu lương của bạn. Thông tin thu nhập được chia rõ theo công, OT, khoản phạt và phụ cấp.',
    items: [
      'Lịch làm và chấm công cá nhân',
      'Lương tạm tính và phiếu theo kỳ',
      'Hồ sơ tài khoản và thông tin liên hệ',
    ],
  },
  {
    name: 'Quản lý',
    title: 'Xem đúng người, duyệt đúng khoản.',
    description:
      'Đối chiếu ca làm với lượt chấm công, xem từng khoản phát sinh và ghi chú quyết định trong phạm vi được phụ trách.',
    items: [
      'Nhân viên và lịch làm theo phân quyền',
      'Duyệt OT, trễ/sớm và vắng ca theo ngày',
      'Xem căn cứ trước khi chốt kết quả',
    ],
  },
  {
    name: 'Quản trị viên',
    title: 'Một góc nhìn xuyên suốt vận hành.',
    description:
      'Quản lý nhân viên, thiết bị và chính sách áp dụng; kiểm tra công và lương trước khi chốt kỳ, giữ nguyên dấu vết điều chỉnh.',
    items: [
      'Nhân viên, sinh trắc và thiết bị',
      'Chính sách đơn giá và khoản phạt',
      'Đối soát bảng lương trong toàn hệ thống',
    ],
  },
];
export const LandingPage: React.FC = () => {
  const [active, setActive] = useState(1);
  const [roleTabsVertical, setRoleTabsVertical] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 768px)').matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const desktop = window.matchMedia('(min-width: 768px)');
    const update = () => setRoleTabsVertical(desktop.matches);
    desktop.addEventListener('change', update);
    return () => desktop.removeEventListener('change', update);
  }, []);
  const role = roles[active];
  return (
    <div className="sf-public sf-force-light sf-landing-page">
      <header className="sf-public-nav">
        <Link className="sf-brand !p-0" to="/">
          <ScanFace size={30} />
          <span>SmartFace</span>
        </Link>
        <nav className="sf-marketing-links" aria-label="Điều hướng trang giới thiệu">
          <a href="#features">Giải pháp</a>
          <a href="#workflow">Quy trình</a>
          <a href="#roles">Vai trò</a>
          <a href="#pricing">Bảng giá</a>
          <a href="#contact">Liên hệ</a>
          <Link to="/policies">Chính sách</Link>
        </nav>
        <div className="sf-public-actions">
          <Link className="sf-button primary" to="/login">
            Đăng nhập
            <ArrowRight size={16} />
          </Link>
        </div>
      </header>
      <main>
        <section className="sf-marketing-hero">
          <div>
            <p className="sf-eyebrow">SMARTFACE · CHẤM CÔNG, NHÂN VIÊN & TIỀN LƯƠNG</p>
            <h1>
              Ngày làm việc
              <br />
              rõ ràng.
              <br />
              <span>Kỳ lương minh bạch.</span>
            </h1>
            <p className="sf-hero-description">
              Từ lượt quét đầu ngày đến phiếu lương cuối kỳ. Một không gian để ghi nhận, đối chiếu
              và xử lý công việc — với đầy đủ căn cứ.
            </p>
            <div className="flex flex-wrap gap-3 mt-7">
              <Link
                to="/login"
                className="sf-button primary transition-transform duration-200 hover:scale-105"
              >
                Vào không gian làm việc
                <ArrowRight size={18} />
              </Link>
              <Link
                to="/policies"
                className="sf-button transition-colors duration-200 hover:!text-blue-600"
              >
                Xem chính sách
              </Link>
            </div>
          </div>
          <figure className="sf-marketing-visual">
            <img
              src="/images/smartface-arrival.webp"
              width={1536}
              height={1024}
              fetchPriority="high"
              alt="Minh họa nhân viên đến văn phòng và sử dụng thiết bị chấm công khuôn mặt"
            />
            <figcaption>
              <div>
                <p className="sf-eyebrow">KHỞI ĐẦU NGÀY LÀM VIỆC</p>
                <h2>
                  Chạm đến một ngày
                  <br />
                  làm việc nhẹ nhàng hơn.
                </h2>
              </div>
              <a
                href="#contact"
                className="sf-button"
                aria-label="Khám phá giải pháp và đăng ký tư vấn"
              >
                <ArrowUpRight size={22} />
              </a>
            </figcaption>
          </figure>
        </section>
        <div className="sf-value-strip">
          <span>
            <Clock size={18} />
            Theo dõi lượt vào / ra
          </span>
          <span>
            <ClipboardCheck size={18} />
            Đối chiếu trước khi duyệt
          </span>
          <span>
            <Wallet size={18} />
            Rõ từng khoản trong phiếu lương
          </span>
        </div>
        <section id="features" className="sf-marketing-section">
          <div className="sf-section-heading">
            <div>
              <p className="sf-eyebrow">CÔNG VIỆC HẰNG NGÀY</p>
              <h2>
                Ít chuyển màn hình,
                <br />
                nhiều thông tin để quyết định
              </h2>
            </div>
            <p>
              Những việc liên quan được đặt cạnh nhau. Từ nhân viên, ca làm và nhật ký, bạn có thể
              đi tới chi tiết cần đối soát.
            </p>
          </div>
          <div className="sf-feature-columns">
            {[
              [
                Users,
                'Nhân viên có tổ chức',
                'Hồ sơ, phòng ban & sinh trắc',
                [
                  ['3 vai trò', 'Phân quyền rõ ràng'],
                  ['Face ID', 'Nhận diện khuôn mặt'],
                  ['Tập trung', 'Hồ sơ & phòng ban'],
                ],
                'Hồ sơ, phòng ban, chức vụ và sinh trắc trong cùng hệ thống. Mỗi vai trò làm việc trong đúng phạm vi được cấp.',
              ],
              [
                CalendarDays,
                'Công việc theo từng ngày',
                'Lịch ca & lượt chấm công',
                [
                  ['Tự động', 'Ghi nhận vào / ra'],
                  ['Đối chiếu', 'Lịch ca & thực tế'],
                  ['Minh bạch', 'Dữ liệu thô & công'],
                ],
                'Lịch ca và lượt chấm công có thể đối chiếu. Phân biệt dữ liệu thô, cặp vào/ra hợp lệ và kết quả được ghi công.',
              ],
              [
                Wallet,
                'Lương có thể kiểm tra',
                'OT, phạt & phiếu lương',
                [
                  ['Theo ngày', 'Duyệt OT & phạt'],
                  ['Đầy đủ', 'Phụ cấp & điều chỉnh'],
                  ['Rõ ràng', 'Chi tiết phiếu lương'],
                ],
                'OT và khoản phạt được xem xét theo ngày. Phụ cấp và các điều chỉnh thể hiện rõ trên phiếu lương.',
              ],
            ].map(([Icon, title, subtitle, stats, description]) => {
              const I = Icon as typeof Users;
              return (
                <article key={String(title)} className="sf-feature-card">
                  <div className="sf-feature-card-head">
                    <I size={24} />
                    <div>
                      <h3>{String(title)}</h3>
                      <span>{String(subtitle)}</span>
                    </div>
                  </div>
                  <div className="sf-feature-card-body">
                    <div className="sf-feature-stats">
                      {(stats as [string, string][]).map(([val, label]) => (
                        <div key={val} className="sf-feature-stat">
                          <strong>{val}</strong>
                          <span>{label}</span>
                        </div>
                      ))}
                    </div>
                    <p>{String(description)}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        <section id="workflow" className="sf-marketing-section sf-workflow-section">
          <div className="sf-section-heading">
            <div>
              <p className="sf-eyebrow">MỘT QUY TRÌNH LIỀN MẠCH</p>
              <h2>Đủ rõ ở từng bước</h2>
            </div>
          </div>
          <div className="sf-workflow">
            {[
              ['01', 'Ghi nhận', 'Lưu lượt vào / ra và ca làm được phân.'],
              ['02', 'Đối chiếu', 'Xem công thực tế, cặp hợp lệ và trường hợp cần xác minh.'],
              ['03', 'Xét duyệt', 'Quyết định từng khoản OT, phạt và ghi chú căn cứ.'],
              ['04', 'Tổng hợp', 'Tính lại, kiểm tra phiếu lương và chốt kỳ theo quyền.'],
            ].map(([number, title, description]) => (
              <article key={number}>
                <span>{number}</span>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="roles" className="sf-marketing-section">
          <div className="sf-section-heading">
            <div>
              <p className="sf-eyebrow">ĐÚNG VAI TRÒ, ĐÚNG CÔNG VIỆC</p>
              <h2>Không gian riêng cho từng người</h2>
            </div>
          </div>
          <div className="sf-role-workspace">
            <div role="tablist" aria-label="Khám phá theo vai trò" aria-orientation={roleTabsVertical ? "vertical" : "horizontal"} onKeyDown={handleTabListKey} className="sf-role-tabs">
              {roles.map((r, i) => (
                <button
                  className="sf-role-tab"
                  type="button"
                  role="tab"
                  tabIndex={i === active ? 0 : -1}
                  key={r.name}
                  id={`role-${i}`}
                  aria-controls="role-content"
                  aria-selected={i === active}
                  onClick={() => setActive(i)}
                >
                  {r.name}
                  <ArrowRight size={17} />
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              tabIndex={0}
              aria-labelledby={`role-${active}`}
              id="role-content"
              className="sf-role-content"
            >
              <h3>{role.title}</h3>
              <p>{role.description}</p>
              <ul>
                {role.items.map((item) => (
                  <li key={item}>
                    <Check size={17} />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
        <SolutionInquirySection />
        <section className="sf-policy-invite">
          <div>
            <p className="sf-eyebrow">HIỂU QUY ĐỊNH TRƯỚC KHI LÀM VIỆC</p>
            <h2>
              Công được tính thế nào?
              <br />
              Khoản nào cần phê duyệt?
            </h2>
            <p>
              Chính sách công ty giải thích điều kiện, cách tính và các trường hợp ngoại lệ bằng ví
              dụ cụ thể.
            </p>
          </div>
          <Link to="/policies" className="sf-button primary">
            Tra cứu chính sách
            <ArrowRight size={17} />
          </Link>
        </section>
      </main>
      <footer className="sf-public-footer sf-dark-footer">
        <div className="sf-footer-grid">
          <div className="sf-footer-brand">
            <Link className="sf-footer-logo" to="/">
              <ScanFace size={28} />
              <span>SmartFace</span>
            </Link>
            <p>
              Nền tảng chấm công nhận diện khuôn mặt AIoT, quản lý nhân sự và tính lương minh bạch
              cho doanh nghiệp hiện đại.
            </p>
          </div>
          <div className="sf-footer-col">
            <h2>Giải pháp</h2>
            <a href="#features">Công việc hằng ngày</a>
            <a href="#workflow">Quy trình vận hành</a>
            <a href="#pricing">Bảng giá dịch vụ</a>
            <Link to="/login">Đăng nhập hệ thống</Link>
          </div>
          <div className="sf-footer-col">
            <h2>Tài nguyên & Hỗ trợ</h2>
            <Link to="/policies">Chính sách công ty</Link>
            <a href="#contact">Đăng ký tư vấn</a>
            <span>Thứ 2 – Thứ 6 · 08:00 – 17:30</span>
          </div>
          <div className="sf-footer-col">
            <h2>Liên hệ</h2>
            <span className="sf-footer-contact-item">
              <MapPin size={16} />
              Đà Nẵng, Việt Nam
            </span>
            <a className="sf-footer-contact-item" href="mailto:support@smartface.vn">
              <Mail size={16} />
              support@smartface.vn
            </a>
            <a className="sf-footer-contact-item" href="tel:19006868">
              <Phone size={16} />
              1900 6868
            </a>
          </div>
        </div>
        <div className="sf-footer-bottom">
          <span>© {new Date().getFullYear()} SmartFace. Tất cả quyền được bảo lưu.</span>
          <span>Chấm công AIoT · Nhân viên · Tiền lương</span>
        </div>
      </footer>
      <ScrollToTopButton />
    </div>
  );
};
