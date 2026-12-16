import { handleTabListKey, tabButtonProps } from '@/components/common/navigation/tabAccessibility';
import { Avatar } from '../../../../components/common/data-display/Avatar';
import React, { useState, useMemo, useEffect, useRef, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  Edit,
  User,
  Clock,
  DollarSign,
  CalendarRange,
  ShieldCheck,
  Lock
} from 'lucide-react';
import type { Employee } from '../../types';
import { useAuth } from '@/features/auth';
import { isAnotherManager } from '../../utils/permissionUtils';

interface EmployeeDetailHeaderProps {
  currentEmp: Employee;
  employees: Employee[];
  tabId?: string;
  activeTab: 'overview' | 'attendance' | 'payroll' | 'schedule' | 'account';
  setActiveTab: (tab: 'overview' | 'attendance' | 'payroll' | 'schedule' | 'account') => void;
  onSelectEmployee: (emp: Employee) => void;
  onPrevEmployee: () => void;
  onNextEmployee: () => void;
  onOpenEditModal: () => void;
}

export const EmployeeDetailHeader: React.FC<EmployeeDetailHeaderProps> = ({
  currentEmp,
  employees,
  activeTab,
  tabId,
  setActiveTab,
  onSelectEmployee,
  onPrevEmployee,
  onNextEmployee,
  onOpenEditModal,
}) => {
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('');
  const [isEmployeeDropdownOpen, setIsEmployeeDropdownOpen] = useState(false);

  useEffect(() => { if (!isEmployeeDropdownOpen) return; const handle = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setIsEmployeeDropdownOpen(false); triggerRef.current?.focus(); } }; const outside = (event: PointerEvent) => { if (!dropdownRef.current?.contains(event.target as Node)) setIsEmployeeDropdownOpen(false); }; document.addEventListener('keydown', handle); document.addEventListener('pointerdown', outside); return () => { document.removeEventListener('keydown', handle); document.removeEventListener('pointerdown', outside); }; }, [isEmployeeDropdownOpen]);

  const filteredEmployeeList = useMemo(() => {
    const q = employeeSearchQuery.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      e =>
        e.full_name?.toLowerCase().includes(q) ||
        e.employee_id?.toLowerCase().includes(q) ||
        e.department?.toLowerCase().includes(q) ||
        e.position?.toLowerCase().includes(q) ||
        e.email?.toLowerCase().includes(q) ||
        (e.phone && e.phone.includes(q))
    );
  }, [employees, employeeSearchQuery]);

  return (
    <div
      style={{ overflow: 'visible' }}
      className="bento-hero-gradient rounded-2xl p-5 transition-all relative z-20"
    >
      <div className="relative z-30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Left: Page Title & Breadcrumb */}
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/app/manager/employees')}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-[var(--bg-page)] hover:bg-slate-200 dark:hover:bg-[var(--bg-hover)] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[var(--border-card)] transition-colors cursor-pointer"
              aria-label="Quay lại danh sách nhân viên" title="Quay lại danh sách nhân viên"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-heading tracking-tight flex items-center gap-2">
              Hồ sơ nhân viên
            </h1>
          </div>
        </div>

        {/* Right: Employee Selector & Quick Navigation Controls (3 box cùng nằm trên 1 hàng) */}
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {/* Quick Prev / Next Buttons & Dropdown Container (Vùng màu xanh) */}
          <div ref={dropdownRef} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setIsEmployeeDropdownOpen(false);}} className="relative w-full sm:w-[280px] min-w-0 sm:shrink-0">
            <div className="flex items-center h-[44px] bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-1 shadow-inner">
              <button
                type="button"
                onClick={onPrevEmployee}
                title="Nhân viên trước" aria-label="Nhân viên trước"
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-[var(--bg-hover)] rounded-lg transition-all cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              {/* Middle Button: Employee details */}
              <button
                type="button"
                ref={triggerRef}
                aria-label="Chọn nhân viên" aria-expanded={isEmployeeDropdownOpen} aria-controls={popupId} aria-haspopup="dialog"
                onClick={() => setIsEmployeeDropdownOpen(!isEmployeeDropdownOpen)}
                title={`${currentEmp.full_name} (${currentEmp.employee_id})`}
                className="flex items-center gap-1.5 px-1 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-[var(--bg-hover)] rounded-lg transition-all cursor-pointer min-w-0 flex-1 h-full text-left"
              >
                <Avatar src={currentEmp.avatar} name={currentEmp.full_name} size={28}/>
                <div className="text-left min-w-0 flex-1">
                  <p className="font-semibold text-xs leading-none truncate" title={currentEmp.full_name}>
                    {currentEmp.full_name}
                  </p>
                  <p className="text-[10px] font-mono text-blue-600 dark:text-blue-400 leading-none truncate mt-0.5" title={currentEmp.employee_id}>
                    {currentEmp.employee_id}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={onNextEmployee}
                title="Nhân viên kế tiếp" aria-label="Nhân viên kế tiếp"
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-[var(--bg-hover)] rounded-lg transition-all cursor-pointer shrink-0"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Popup Dropdown Filter Menu (Vùng màu đỏ): Kích thước y hệt, sát bên dưới, tối đa 5 nhân viên */}
            {isEmployeeDropdownOpen && (
              <>
                <div id={popupId} role="dialog" aria-label="Tìm và chọn nhân viên" className="absolute left-0 right-0 top-full mt-1.5 w-full bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                  <div className="p-2 border-b border-slate-100 dark:border-[var(--border-card)]">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        aria-label="Tìm nhân viên" placeholder="Tên hoặc mã nhân viên…"
                        value={employeeSearchQuery}
                        onChange={e => setEmployeeSearchQuery(e.target.value)}
                        className="w-full pl-7 pr-2 py-2 bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                        autoFocus
                      />
                    </div>
                  </div>
                  <div className="max-h-[min(240px,50dvh)] overflow-y-auto divide-y divide-slate-100 dark:divide-[var(--border-card)]">
                    {filteredEmployeeList.length === 0 ? (
                      <div className="p-3 text-center text-xs text-slate-400">
                        Không tìm thấy
                      </div>
                    ) : (
                      filteredEmployeeList.map(emp => {
                        const restricted = isAnotherManager(emp, currentUser);

                        return (
                          <button
                            key={emp.employee_id}
                            type="button"
                            disabled={restricted}
                            onClick={() => {
                              if (restricted) return;
                              onSelectEmployee(emp);
                              setIsEmployeeDropdownOpen(false);
                              setEmployeeSearchQuery('');
                            }}
                            title={
                              restricted
                                ? `Quản lý khác (${emp.full_name}) - Không có quyền xem chi tiết`
                                : `${emp.employee_id} - ${emp.full_name}`
                            }
                            className={`w-full h-12 px-2.5 flex items-center gap-2 text-left transition-colors min-w-0 ${restricted
                              ? 'opacity-50 cursor-not-allowed bg-slate-50/50 dark:bg-[var(--bg-page)]'
                              : 'hover:bg-slate-50 dark:hover:bg-[var(--bg-hover)] cursor-pointer'
                              } ${emp.employee_id === currentEmp.employee_id ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''
                              }`}
                          >
                            <Avatar src={emp.avatar} name={emp.full_name} size={30}/>
                            <div className="overflow-hidden min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate" title={emp.full_name}>
                                  {emp.full_name}
                                </p>
                                {restricted && (
                                  <span className="shrink-0 flex items-center text-amber-500 text-[10px]">
                                    <Lock className="w-2.5 h-2.5" />
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] font-mono text-blue-600 dark:text-blue-400 truncate" title={emp.employee_id}>
                                {emp.employee_id}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Edit Profile Button */}
          <button
            type="button"
            onClick={onOpenEditModal}
            className="px-3.5 h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm shadow-blue-600/20 cursor-pointer shrink-0"
          >
            <Edit className="w-3.5 h-3.5" />
            <span>Sửa</span>
          </button>

        </div>
      </div>

      {/* Tab Navigation căn đều 5 button */}
      <div role={tabId ? "tablist" : undefined} aria-label={tabId ? "Thông tin nhân viên" : undefined} onKeyDown={handleTabListKey} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mt-5 pt-4 border-t border-blue-300 dark:border-white/20 w-full relative z-10">
        {[
          { id: 'overview' as const, label: 'Tổng quan & Sinh trắc', icon: User },
          { id: 'attendance' as const, label: 'Nhật ký Chấm công', icon: Clock },
          { id: 'schedule' as const, label: 'Lịch làm việc', icon: CalendarRange },
          { id: 'payroll' as const, label: 'Lương & Phiếu lương', icon: DollarSign },
          { id: 'account' as const, label: 'Tài khoản', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              {...(tabId ? tabButtonProps(tabId, tab.id, activeTab) : {})}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${isActive
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20'
                : 'text-slate-700 hover:text-blue-700 hover:bg-white/60 dark:text-slate-300 dark:hover:text-white dark:hover:bg-white/10'
                }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
