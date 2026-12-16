import { Avatar } from '../../../../components/common/data-display/Avatar';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ScanFace,
  Fingerprint,
} from 'lucide-react';
import type { Employee } from '../../types';
import { formatVNDate } from '../../../../utils/dateUtils';

interface EmployeeOverviewTabProps {
  currentEmp: Employee;
  hourlyRate: number;
  onOpenEditModal: () => void;
  renderBiometricStatus?: (enrolled?: boolean) => React.ReactNode;
  monthlyAveragesSlot?: React.ReactNode;
}

export const EmployeeOverviewTab: React.FC<EmployeeOverviewTabProps> = ({
  currentEmp,
  hourlyRate,
  onOpenEditModal: _onOpenEditModal,
  renderBiometricStatus,
  monthlyAveragesSlot,
}) => {
  const navigate = useNavigate();

  return (
    <div className="space-y-6">
      {/* KHỐI TRÊN: 2 CỘT (7 CỘT THÔNG TIN + 5 CỘT SINH TRẮC HỌC) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* CỘT TRÁI: THÔNG TIN HỒ SƠ NHÂN VIÊN (7 Cột) */}
        <div className="lg:col-span-7 bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl overflow-hidden shadow-xs flex flex-col justify-between transition-colors">
          <div className="divide-y divide-slate-100 dark:divide-[var(--border-card)]">
            {/* Hàng 1: Avatar, Họ tên & Trạng thái */}
            <div className="p-5 bg-slate-50/70 dark:bg-[var(--bg-page)]/70 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0 flex-1">
                <div className="relative shrink-0">
                  <Avatar src={currentEmp.avatar} name={currentEmp.full_name} size={56}/>
                  <span
                    className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[var(--border-card)] ${currentEmp.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                      }`}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2
                      className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white font-heading truncate max-w-[180px] sm:max-w-[240px]"
                      title={currentEmp.full_name}
                    >
                      {currentEmp.full_name}
                    </h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase font-mono border shrink-0 ${currentEmp.status === 'ACTIVE'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/50'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                        }`}
                    >
                      {currentEmp.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm ngưng'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Hàng 2: Mã Nhân Viên & Phòng ban & Chức vụ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-[var(--border-card)]">
              <div className="p-4 space-y-1 min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Mã Nhân Viên:</span>
                <p className="text-sm font-mono font-bold text-blue-600 dark:text-blue-400 truncate" title={currentEmp.employee_id}>
                  {currentEmp.employee_id}
                </p>
              </div>
              <div className="p-4 space-y-1 min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Phòng ban & Chức vụ:</span>
                <p
                  className="text-sm font-semibold text-slate-900 dark:text-white truncate"
                  title={`${currentEmp.department || 'Chung'} (${currentEmp.position || 'Nhân viên'})`}
                >
                  {currentEmp.department || 'Chung'}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">
                    ({currentEmp.position || 'Nhân viên'})
                  </span>
                </p>
              </div>
            </div>

            {/* Hàng 3: Email & Số điện thoại */}
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-[var(--border-card)]">
              <div className="p-4 space-y-1 min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Email:</span>
                <p className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate" title={currentEmp.email || 'Chưa cập nhật'}>
                  {currentEmp.email || 'Chưa cập nhật'}
                </p>
              </div>
              <div className="p-4 space-y-1 min-w-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Số điện thoại:</span>
                <p className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate" title={currentEmp.phone || 'Chưa cập nhật'}>
                  {currentEmp.phone || 'Chưa cập nhật'}
                </p>
              </div>
            </div>

            {/* Hàng 4: Lương theo giờ & Ngày tham gia */}
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-[var(--border-card)]">
              <div className="p-4 space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Lương theo giờ:</span>
                <p className="text-sm font-mono font-extrabold text-blue-600 dark:text-blue-400">
                  {hourlyRate.toLocaleString('vi-VN')} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">đ</span>
                </p>
              </div>
              <div className="p-4 space-y-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Ngày tham gia:</span>
                <p className="text-xs font-mono text-slate-800 dark:text-slate-200">{formatVNDate(currentEmp.created_at)}</p>
              </div>
            </div>
          </div>
        </div>

        {/* CỘT PHẢI: SINH TRẮC HỌC (5 Cột) */}
        <div className="lg:col-span-5 bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl overflow-hidden shadow-xs flex flex-col justify-between transition-colors">
          <div className="divide-y divide-slate-100 dark:divide-[var(--border-card)]">
            {/* Hàng 1: Header Sinh trắc học */}
            <div className="p-5 bg-slate-50/70 dark:bg-[var(--bg-page)]/70 flex items-center">
              <h3 className="text-base font-bold text-slate-900 dark:text-white font-heading">
                Sinh trắc học
              </h3>
            </div>

            {/* Hàng 2: Nhận diện khuôn mặt (Face ID) */}
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ScanFace className={`w-4 h-4 ${currentEmp.face_enrolled ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Nhận diện khuôn mặt (Face ID)</span>
                </div>
                {renderBiometricStatus?.(currentEmp.face_enrolled)}
              </div>

              <button
                type="button"
                onClick={() => navigate(`/app/manager/biometrics?employee_id=${currentEmp.employee_id}`)}
                className={`w-full py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${currentEmp.face_enrolled
                  ? 'bg-slate-100 hover:bg-slate-200 dark:bg-[var(--bg-page)] dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[var(--border-card)]'
                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20'
                  }`}
              >
                <ScanFace className="w-3.5 h-3.5" />
                <span>{currentEmp.face_enrolled ? 'Chỉnh sửa' : 'Đăng ký'}</span>
              </button>
            </div>

            {/* Hàng 3: Cảm biến vân tay (FAP30) */}
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Fingerprint className={`w-4 h-4 ${currentEmp.fingerprint_enrolled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">Cảm biến vân tay (FAP30)</span>
                </div>
                {renderBiometricStatus?.(currentEmp.fingerprint_enrolled)}
              </div>

              <button
                type="button"
                onClick={() => navigate(`/app/manager/biometrics?employee_id=${currentEmp.employee_id}&tab=fingerprint`)}
                className={`w-full py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${currentEmp.fingerprint_enrolled
                  ? 'bg-slate-100 hover:bg-slate-200 dark:bg-[var(--bg-page)] dark:hover:bg-[var(--bg-hover)] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[var(--border-card)]'
                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20'
                  }`}
              >
                <Fingerprint className="w-3.5 h-3.5" />
                <span>{currentEmp.fingerprint_enrolled ? 'Chỉnh sửa' : 'Đăng ký'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {monthlyAveragesSlot}

    </div>
  );
};
