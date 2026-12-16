import { useUnsavedChanges } from '@/components/common/overlays/useUnsavedChanges';
import { ConfirmAction } from '@/components/common/overlays/ConfirmAction';
import { ActionButton } from '@/components/common/feedback/ActionFeedback';
import React, { useState, useEffect, useRef, useId } from 'react';
import { createPortal } from 'react-dom';
import { X, Clock, AlertTriangle, Loader2 } from 'lucide-react';
import { useDialogFocus } from '@/components/common/overlays/useDialogFocus';
import { AttendancePairItem } from '../../hooks/records/useAttendancePairs';
import { formatSecondsToHHMMSS, roundPayableHours } from '../../../../utils/timeUtils';

export interface EditingItemState {
  employee: AttendancePairItem['employee'];
  shiftName: string;
  shiftTimeRange: string;
  start_time: string;
  end_time: string;
  inTime: string;
  outTime: string;
  initialOTSec: number | null;
  currentOTSec: number;
  initialLateEarlySec: number | null;
  currentLateEarlySec: number;
  date: string;
  isOffDay?: boolean;
  rawWorkSeconds?: number;
}

interface AttendanceEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingItem: EditingItemState | null;
  onSave: (payload: {
    employeeId: string;
    date: string;
    late_early: number;
    overtime: number;
    reason: string;
  }) => Promise<void>;
}

export const AttendanceEditModal: React.FC<AttendanceEditModalProps> = ({
  isOpen,
  onClose,
  editingItem,
  onSave,
}) => {
  const fieldId = useId();
  const [inputLEHours, setInputLEHours] = useState<number | ''>(0);
  const [inputLEMinutes, setInputLEMinutes] = useState<number | ''>(0);
  const [inputLESeconds, setInputLESeconds] = useState<number | ''>(0);

  const [inputOTHours, setInputOTHours] = useState<number | ''>(0);
  const [inputOTMinutes, setInputOTMinutes] = useState<number | ''>(0);
  const [inputOTSeconds, setInputOTSeconds] = useState<number | ''>(0);

  const [reason, setReason] = useState<string>('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const lateSeconds = Number(inputLEHours) * 3600 + Number(inputLEMinutes) * 60 + Number(inputLESeconds);
  const overtimeSeconds = Number(inputOTHours) * 3600 + Number(inputOTMinutes) * 60 + Number(inputOTSeconds);
  const dirty = Boolean(isOpen && editingItem && (
    reason.trim() || lateSeconds !== editingItem.currentLateEarlySec || overtimeSeconds !== editingItem.currentOTSec
  ));
  const { dialog, requestClose } = useUnsavedChanges(dirty, onClose, isSubmitting);
  useDialogFocus(dialogRef, isOpen && Boolean(editingItem), requestClose);

  useEffect(() => {
    if (editingItem) {
      const [leH, leM, leS] = formatSecondsToHHMMSS(editingItem.currentLateEarlySec).split(':').map(Number);
      setInputLEHours(leH);
      setInputLEMinutes(leM);
      setInputLESeconds(leS);

      const [otH, otM, otS] = formatSecondsToHHMMSS(editingItem.currentOTSec).split(':').map(Number);
      setInputOTHours(otH);
      setInputOTMinutes(otM);
      setInputOTSeconds(otS);

      setReason('');
      setModalError(null);
      setIsSubmitting(false);
    }
  }, [editingItem]);

  if (!isOpen || !editingItem) return null;

  const validateInputs = (
    leH: number,
    leM: number,
    leS: number,
    _otH: number,
    _otM: number,
    _otS: number,
    currentReason: string
  ) => {
    const totalLE = (leH || 0) * 3600 + (leM || 0) * 60 + (leS || 0);

    if (![leH, leM, leS, _otH, _otM, _otS].every(Number.isFinite) || totalLE < 0 || leH < 0 || _otH < 0 || leM < 0 || leM > 59 || _otM < 0 || _otM > 59 || leS < 0 || leS > 59 || _otS < 0 || _otS > 59) {
      setModalError('Nhập thời gian hợp lệ, không âm; phút/giây từ 0–59.');
      return false;
    }

    // Backend là Single Source of Truth kiểm tra toàn bộ giới hạn logic nghiệp vụ:
    // - Tăng ca ca thường <= 4h, ca OFF <= thời gian quét thực tế
    // - Đi trễ/về sớm ca thường <= thời lượng ca làm việc, ca OFF = 0

    if (!currentReason.trim() || currentReason.trim().length < 3) {
      setModalError('Cần ghi lý do duyệt/điều chỉnh (ít nhất 3 ký tự).');
      return false;
    }

    setModalError(null);
    return true;
  };

  const handleLEChange = (h: number | '', m: number | '', s: number | '') => {
    setInputLEHours(h);
    setInputLEMinutes(m);
    setInputLESeconds(s);
  };

  const handleOTChange = (h: number | '', m: number | '', s: number | '') => {
    setInputOTHours(h);
    setInputOTMinutes(m);
    setInputOTSeconds(s);
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    const totalInputLESec = editingItem.isOffDay ? 0 : (inputLEHours || 0) * 3600 + (inputLEMinutes || 0) * 60 + (inputLESeconds || 0);
    const totalInputOTSec = (inputOTHours || 0) * 3600 + (inputOTMinutes || 0) * 60 + (inputOTSeconds || 0);

    if (!validateInputs(editingItem.isOffDay ? 0 : (inputLEHours || 0), editingItem.isOffDay ? 0 : (inputLEMinutes || 0), editingItem.isOffDay ? 0 : (inputLESeconds || 0), inputOTHours || 0, inputOTMinutes || 0, inputOTSeconds || 0, reason)) {
      return;
    }

    const roundedLEHours = editingItem.isOffDay ? 0 : roundPayableHours(totalInputLESec);
    const roundedOTHours = roundPayableHours(totalInputOTSec);

    setIsSubmitting(true);
    setModalError(null);

    try {
      await onSave({
        employeeId: editingItem.employee.employee_id,
        date: editingItem.date,
        late_early: roundedLEHours,
        overtime: roundedOTHours,
        reason: reason.trim(),
      });
      // Chỉ đóng modal sau khi API hoàn tất thành công
      onClose();
    } catch (err: unknown) {
      // Khi API lỗi, giữ form lại để người dùng sửa đổi
      const errMsg = err instanceof Error ? err.message : 'Lỗi không xác định khi lưu điều chỉnh';
      setModalError(errMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const modalNode = (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white dark:bg-[var(--bg-card)] border border-slate-200/80 dark:border-[var(--border-card)] rounded-xl w-full max-w-lg overflow-hidden shadow-2xl animate-in fade-in zoom-in duration-200"
      >
        <div className="p-6 border-b border-slate-100 dark:border-[var(--border-card)] flex items-center justify-between">
          <div>
            <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-white font-heading">
              Điều Chỉnh Thời Gian Chấm Công
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {editingItem.employee.full_name} · {editingItem.employee.employee_id}
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng hộp thoại điều chỉnh chấm công"
            onClick={requestClose}
            disabled={isSubmitting}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[var(--bg-hover)] transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs max-h-[75vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="sf-field">Ngày làm việc<input className="sf-input font-semibold" value={editingItem.date.split('-').reverse().join('/')} readOnly /></label>
            <label className="sf-field">Ca làm việc<input className="sf-input font-semibold" value={editingItem.shiftName} readOnly /></label>
            <label className="sf-field">Giờ làm việc<input className="sf-input font-semibold" value={editingItem.shiftTimeRange} readOnly /></label>
            <label className="sf-field">Vào ca – Tan ca<input className="sf-input font-semibold" value={`${editingItem.inTime} – ${editingItem.outTime}`} readOnly /></label>
          </div>

          {editingItem.isOffDay && (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-700 dark:text-blue-300 text-[11px] leading-relaxed">
              ℹ️ <strong>Ngày nghỉ / Chưa có ca:</strong> Không áp dụng đi trễ / về sớm. Quản lý có thể phê duyệt tăng ca (OT) dựa trên thời gian làm việc thực tế.
            </div>
          )}

          {modalError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{modalError}</span>
            </div>
          )}

          {/* Input 1: Late / Early (Vô hiệu hóa nếu là ngày OFF / chưa xếp ca) */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <h4 className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-rose-500 dark:text-rose-400" />
                Thời gian Đi trễ / Về sớm
                {editingItem.isOffDay && (
                  <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500 italic">
                    (Vô hiệu hóa cho ca OFF / Chưa xếp ca)
                  </span>
                )}
              </h4>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                Thực tế: <span className="font-mono text-rose-600 dark:text-rose-400 font-semibold">{editingItem.isOffDay ? '00:00:00' : (editingItem.initialLateEarlySec == null ? '—' : formatSecondsToHHMMSS(editingItem.initialLateEarlySec))}</span>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block mb-1">Giờ</span>
                <input
                  aria-label="Đi trễ / về sớm (giờ)"
                  type="number"
                  min={0}
                  max={23}
                  value={editingItem.isOffDay ? 0 : inputLEHours}
                  disabled={isSubmitting || Boolean(editingItem.isOffDay)}
                  onChange={(e) => handleLEChange(e.target.value === '' ? '' : Number(e.target.value), inputLEMinutes, inputLESeconds)}
                  className="w-full bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-3 py-2 text-slate-900 dark:text-white text-center font-mono focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block mb-1">Phút</span>
                <input
                  aria-label="Đi trễ / về sớm (phút)"
                  type="number"
                  min={0}
                  max={59}
                  value={editingItem.isOffDay ? 0 : inputLEMinutes}
                  disabled={isSubmitting || Boolean(editingItem.isOffDay)}
                  onChange={(e) => handleLEChange(inputLEHours, e.target.value === '' ? '' : Number(e.target.value), inputLESeconds)}
                  className="w-full bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-3 py-2 text-slate-900 dark:text-white text-center font-mono focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block mb-1">Giây</span>
                <input
                  aria-label="Đi trễ / về sớm (giây)"
                  type="number"
                  min={0}
                  max={59}
                  value={editingItem.isOffDay ? 0 : inputLESeconds}
                  disabled={isSubmitting || Boolean(editingItem.isOffDay)}
                  onChange={(e) => handleLEChange(inputLEHours, inputLEMinutes, e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-3 py-2 text-slate-900 dark:text-white text-center font-mono focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          {/* Input 2: Overtime */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <h4 className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                Thời gian Tăng ca (OT)
              </h4>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                Thực tế: <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">{editingItem.isOffDay ? (editingItem.rawWorkSeconds ? formatSecondsToHHMMSS(editingItem.rawWorkSeconds) : (editingItem.initialOTSec != null ? formatSecondsToHHMMSS(editingItem.initialOTSec) : '—')) : (editingItem.initialOTSec == null ? '—' : formatSecondsToHHMMSS(editingItem.initialOTSec))}</span>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block mb-1">Giờ</span>
                <input
                  aria-label="Tăng ca (giờ)"
                  type="number"
                  min={0}
                  value={inputOTHours}
                  disabled={isSubmitting}
                  onChange={(e) => handleOTChange(e.target.value === '' ? '' : Number(e.target.value), inputOTMinutes, inputOTSeconds)}
                  className="w-full bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-3 py-2 text-slate-900 dark:text-white text-center font-mono focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block mb-1">Phút</span>
                <input
                  aria-label="Tăng ca (phút)"
                  type="number"
                  min={0}
                  max={59}
                  value={inputOTMinutes}
                  disabled={isSubmitting}
                  onChange={(e) => handleOTChange(inputOTHours, e.target.value === '' ? '' : Number(e.target.value), inputOTSeconds)}
                  className="w-full bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-3 py-2 text-slate-900 dark:text-white text-center font-mono focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
                />
              </div>
              <div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block mb-1">Giây</span>
                <input
                  aria-label="Tăng ca (giây)"
                  type="number"
                  min={0}
                  max={59}
                  value={inputOTSeconds}
                  disabled={isSubmitting}
                  onChange={(e) => handleOTChange(inputOTHours, inputOTMinutes, e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-3 py-2 text-slate-900 dark:text-white text-center font-mono focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30"
                />
              </div>
            </div>
          </div>

          {/* Input 3: Lý do điều chỉnh (Bắt buộc) */}
          <div className="space-y-1.5">
            <label htmlFor={fieldId + '-1'} className="font-semibold text-slate-900 dark:text-white flex items-center justify-between">
              <span>Lý do điều chỉnh <span className="text-rose-500 font-bold">*</span></span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400" id={fieldId + "-reason-hint"}>Bắt buộc giải trình</span>
            </label>
            <textarea id={fieldId + '-1'} required aria-describedby={fieldId + "-reason-hint"}
              value={reason}
              disabled={isSubmitting}
              onChange={(e) => {
                setReason(e.target.value);
                if (modalError) setModalError(null);
              }}
              rows={2}
              placeholder="Nhập lý do điều chỉnh (ví dụ: Phê duyệt OT ngày nghỉ, điều chỉnh giờ công theo đề xuất quản lý...)"
              className="w-full bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl px-3 py-2 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 resize-none placeholder:text-slate-400"
            />
          </div>

        </div>

        <div className="p-6 border-t border-slate-100 dark:border-[var(--border-card)] flex justify-end gap-3">
          <button
            type="button"
            onClick={requestClose}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-[var(--bg-page)] hover:bg-slate-200 dark:hover:bg-[var(--bg-hover)] transition-colors cursor-pointer disabled:opacity-50"
          >
            Hủy
          </button>
          <ActionButton busyLabel="Đang lưu…"
            type="button"
            onClick={handleSave}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition-all cursor-pointer shadow-sm shadow-blue-600/20 disabled:opacity-50 flex items-center gap-1.5"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
          </ActionButton>
        </div>
      </div>
    </div>
  );

  return <>{createPortal(modalNode, document.body)}<ConfirmAction {...dialog} /></>;
};
