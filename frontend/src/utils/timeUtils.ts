/** Half-hour floor rule: 0-29m -> 0h; 30-59m -> 0.5h. Backend remains authoritative for paid time. */
export const roundPayableHours = (seconds: number): number => {
  const duration = Math.max(0, seconds);
  const whole = Math.floor(duration / 3600);
  const remainder = duration - whole * 3600;
  return whole + (remainder >= 1800 ? 0.5 : 0);
};

export const formatSecondsToHHMMSS = (totalSec: number): string => {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '00:00:00';
  // Discard milliseconds before splitting so every display uses whole seconds.
  totalSec = Math.floor(totalSec);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export const parseTimeToSeconds = (timeStr?: string): number | null => {
  if (!timeStr) return null;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return null;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const s = parts.length > 2 ? parseInt(parts[2], 10) : 0;
  if (isNaN(h) || isNaN(m)) return null;
  return h * 3600 + m * 60 + (isNaN(s) ? 0 : s);
};

/**
 * Tính số giờ làm việc chuẩn trong ngày = thời gian kết thúc ca - thời gian bắt đầu ca
 * (Ví dụ ca hành chính: 17:30 - 08:30 = 9.0 giờ)
 */
export const calculateShiftWorkingHours = (
  shift: { start_time?: string; end_time?: string }
): number => {
  const startSec = parseTimeToSeconds(shift.start_time || '08:00');
  const endSec = parseTimeToSeconds(shift.end_time || '17:00');
  if (startSec === null || endSec === null) return 8;
  let diffSec = endSec - startSec;
  if (diffSec < 0) diffSec += 24 * 3600;
  return Math.round((diffSec / 3600) * 100) / 100;
};
export const getStatusBadge = (status: string) => {
  switch (status) {
    case 'PRESENT':
    case 'ON_TIME':
      return { label: 'Đúng giờ', color: 'bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20' };
    case 'LATE':
      return { label: 'Đi trễ', color: 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20' };
    case 'EARLY_LEAVE':
      return { label: 'Về sớm', color: 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20' };
    case 'LATE_AND_EARLY':
      return { label: 'Trễ & Sớm', color: 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20' };
    case 'ABSENT':
      return { label: 'Vắng mặt', color: 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20' };
    case 'OFF': return { label: 'Ngày OFF', color: 'text-slate-500' };
    case 'INCOMPLETE': return { label: 'Chưa đủ điều kiện ca', color: 'bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20' };
    case 'NO_SHIFT':
      return { label: 'Không có ca', color: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700' };
    case 'UNRECORDED':
      return { label: 'UNRECORDED', color: 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-[#171b30] dark:text-slate-400 dark:border-slate-700/60' };
    default:
      return { label: status, color: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700' };
  }
};
