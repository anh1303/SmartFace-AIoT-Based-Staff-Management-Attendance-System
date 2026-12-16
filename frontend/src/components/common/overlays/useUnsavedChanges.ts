import { useEffect } from 'react';
import { useConfirmation } from './ConfirmAction';

export function useUnsavedChanges(dirty: boolean, onClose: () => void, busy = false) {
  const { requestConfirmation, dialog } = useConfirmation();

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function requestClose() {
    if (busy) return;
    if (!dirty) { onClose(); return; }
    requestConfirmation({
      title: 'Bỏ thay đổi chưa lưu?',
      description: 'Các thay đổi trong biểu mẫu này sẽ bị mất khi đóng.',
      label: 'Bỏ thay đổi',
      danger: true,
      run: onClose,
    });
  }

  return { dialog, requestClose };
}
