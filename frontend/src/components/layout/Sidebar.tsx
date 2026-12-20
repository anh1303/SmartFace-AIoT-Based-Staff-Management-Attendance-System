import { ActionButton } from '@/components/common/feedback/ActionFeedback';
import React, { useRef, useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import {
  ScanFace,
  LayoutDashboard,
  CalendarDays,
  Clock,
  User,
  FileText,
  Users,
  Banknote,
  Fingerprint,
  LogOut,
  ExternalLink,
  Server,
  X,
  BarChart3,
} from 'lucide-react';
import { useDialogFocus } from '../common/overlays/useDialogFocus';
import { Avatar } from '../common/data-display/Avatar';
import { config } from '../../config';
export const Sidebar: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const { role, currentUser, logout, isLoggingOut } = useAuth();
  const navigate = useNavigate();
  const ref = useRef<HTMLElement>(null);
  const [mobile, setMobile] = useState(() => window.innerWidth < 1024);
  useEffect(() => {
    const resize = () => setMobile(window.innerWidth < 1024);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useDialogFocus(ref, isOpen && mobile, onClose);
  const groups =
    role === 'admin' || role === 'manager'
      ? [
          { label: 'Dashboard', items: [['Tổng quan', 'dashboard', LayoutDashboard]] },
          {
            label: 'Nhân viên',
            items: [
              ['Nhân viên', 'employees', Users],
              ['Sinh trắc học', 'biometrics', Fingerprint],
              ['Lịch làm việc', 'schedule', CalendarDays],
            ],
          },
          {
            label: 'Vận hành',
            items: config.iotHardwareEnabled
              ? [
                  ['Theo dõi chấm công', 'attendance', Clock],
                  ['Thiết bị', 'devices', Server],
                  ...(role === 'admin' ? [['Lịch sử chấm công', 'event-history', Clock]] : []),
                ]
              : [['Theo dõi chấm công', 'attendance', Clock]],
          },
          {
            label: 'Tài chính',
            items: [
              ['Bảng lương', 'payroll', Banknote],
              ['Báo cáo & thống kê', 'reports', BarChart3],
            ],
          },
        ]
      : [
          {
            label: 'Công việc',
            items: [
              ['Tổng quan', 'dashboard', LayoutDashboard],
              ['Lịch làm việc', 'schedule', CalendarDays],
              ['Theo dõi chấm công', 'attendance', Clock],
            ],
          },
          {
            label: 'Cá nhân',
            items: [
              ['Sinh trắc học', 'biometrics', ScanFace],
              ['Bảng lương', 'payroll', Banknote],
              ['Hồ sơ', '/app/account/profile', User],
            ],
          },
        ];
  const base = role === 'admin' || role === 'manager' ? '/app/manager/' : '/app/employee/';
  return (
    <>
      {isOpen && <div className="sf-nav-backdrop lg:hidden" onClick={onClose} />}
      <aside
        inert={mobile && !isOpen}
        aria-hidden={mobile && !isOpen ? true : undefined}
        ref={ref}
        role={isOpen ? 'dialog' : undefined}
        aria-modal={isOpen ? true : undefined}
        aria-label="Điều hướng SmartFace"
        className={`sf-sidebar ${isOpen ? 'is-open' : ''}`}
      >
        <div className="sf-brand">
          <ScanFace size={30} />
          <span>SmartFace</span>
          <button
            className="sf-icon-button lg:hidden ml-auto"
            aria-label="Đóng điều hướng"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="sf-brand-sub px-5 pb-4 mb-4 text-xs text-slate-500">
          Chấm công · Nhân viên · Tiền lương
        </div>
        <nav className="flex-1 overflow-y-auto px-3">
          {groups.map((group) => (
            <div className="sf-nav-group" key={group.label}>
              <p className="sf-nav-label">{group.label}</p>
              {group.items.map(([label, path, Icon]) => {
                const I = Icon as typeof User;
                const target = String(path);
                return (
                  <NavLink
                    key={target}
                    to={target.startsWith('/') ? target : base + target}
                    onClick={onClose}
                    className={({ isActive }) => `sf-nav-link ${isActive ? 'active' : ''}`}
                  >
                    <I size={19} />
                    <span>{String(label)}</span>
                  </NavLink>
                );
              })}
            </div>
          ))}
          {(role === 'admin' || role === 'manager') && (
            <div className="sf-nav-group">
              <p className="sf-nav-label">Cá nhân</p>
              <NavLink
                to="/app/account/profile"
                onClick={onClose}
                className={({ isActive }) => `sf-nav-link ${isActive ? 'active' : ''}`}
              >
                <User size={18} />
                Hồ sơ
              </NavLink>
            </div>
          )}
          <div className="mt-8 pb-2">
            <NavLink to="/policies" onClick={onClose} className="sf-nav-link">
              <FileText size={18} />
              Chính sách
            </NavLink>
            <NavLink to="/" onClick={onClose} className="sf-nav-link">
              <ExternalLink size={18} />
              Trang giới thiệu
            </NavLink>
          </div>
        </nav>
        <div className="sf-user">
          <Avatar src={currentUser?.avatar} size={36} />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-sm truncate">{currentUser?.full_name}</p>
            <p className="text-xs text-slate-500">
              {role === 'admin' ? 'Quản trị viên' : role === 'manager' ? 'Quản lý' : 'Nhân viên'}
            </p>
          </div>
          <ActionButton
            busyLabel="Đang đăng xuất…"
            className="sf-icon-button"
            aria-label="Đăng xuất"
            disabled={isLoggingOut}
            onClick={async () => {
              if (isLoggingOut) return;
              const result = await logout();
              if (result.ok) {
                navigate('/login');
              } else {
                onClose();
              }
            }}
          >
            <LogOut size={18} />
          </ActionButton>
        </div>
      </aside>
    </>
  );
};
