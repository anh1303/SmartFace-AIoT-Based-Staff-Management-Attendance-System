import { useEffect, useRef, type RefObject } from 'react';

const stack: RefObject<HTMLElement | null>[] = [];
const isolated = new Set<HTMLElement>();
let originalOverflow = '';

function isolateBackground(dialog: HTMLElement | null) {
  isolated.forEach(element => element.inert = false);
  isolated.clear();
  for (let element = dialog; element?.parentElement && element !== document.body; element = element.parentElement) {
    for (const sibling of element.parentElement.children) {
      if (sibling === element || !(sibling instanceof HTMLElement) || sibling.inert || ['SCRIPT', 'STYLE'].includes(sibling.tagName)) continue;
      sibling.inert = true;
      isolated.add(sibling);
    }
  }
}

export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    if (!stack.length) {
      originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    stack.push(ref);
    const isTop = () => stack.at(-1) === ref;
    const focusable = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
    ) ?? []).filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0);
    const frame = requestAnimationFrame(() => {
      if (!isTop()) return;
      isolateBackground(ref.current);
      const initial = ref.current?.querySelector<HTMLElement>('[data-dialog-autofocus]') ?? focusable()[0] ?? ref.current;
      initial?.focus();
    });

    const handle = (event: KeyboardEvent) => {
      if (!isTop() || !ref.current) return;
      if (event.key === 'Escape') {
        if ((event.target as HTMLElement | null)?.closest('[role="combobox"][aria-expanded="true"], details[open]')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        close.current();
      }
      if (event.key !== 'Tab') return;
      const nodes = focusable();
      const first = nodes[0];
      const last = nodes.at(-1);
      const active = document.activeElement as HTMLElement;
      if (!nodes.includes(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };

    document.addEventListener('keydown', handle, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handle, true);
      const wasTop = isTop();
      stack.splice(stack.lastIndexOf(ref), 1);
      isolateBackground(stack.at(-1)?.current ?? null);
      if (!stack.length) document.body.style.overflow = originalOverflow;
      if (wasTop && previous?.isConnected) previous.focus();
    };
  }, [open, ref]);
}
