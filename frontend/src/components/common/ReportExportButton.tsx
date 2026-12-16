import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { ActionButton } from './feedback/ActionFeedback';

export type ReportFormat = 'excel' | 'pdf';

const formats = [
  { format: 'excel', label: 'Xuất Excel', detail: 'Định dạng .xlsx', Icon: FileSpreadsheet },
  { format: 'pdf', label: 'Xuất PDF', detail: 'Định dạng .pdf', Icon: FileText },
] as const;

export function ReportExportButton({ onExport, disabled = false }: {
  onExport: (format: ReportFormat) => unknown;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const initialIndex = useRef(0);
  const menuId = useId();

  const menuItems = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    menuItems()[initialIndex.current]?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  function showMenu(index = 0) {
    initialIndex.current = index;
    setOpen(true);
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!exporting) { setOpen(false); trigger.current?.focus(); }
      return;
    }
    const items = menuItems();
    const index = items.indexOf(event.target as HTMLButtonElement);
    const last = items.length - 1;
    if (event.key === 'ArrowDown') items[(index + 1) % items.length]?.focus();
    else if (event.key === 'ArrowUp') items[(index - 1 + items.length) % items.length]?.focus();
    else if (event.key === 'Home') items[0]?.focus();
    else if (event.key === 'End') items[last]?.focus();
    else return;
    event.preventDefault();
  }

  return (
    <div className="relative w-fit" ref={root} onBlur={event => {
      if (!exporting && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button ref={trigger} type="button" disabled={disabled} aria-busy={exporting || undefined}
        aria-expanded={open} aria-haspopup="menu" aria-controls={open ? menuId : undefined}
        onClick={() => { if (exporting) return; if (open) setOpen(false); else showMenu(); }}
        onKeyDown={event => {
          if (exporting || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
          event.preventDefault();
          showMenu(event.key === 'ArrowUp' ? formats.length - 1 : 0);
        }}
        className="sf-button whitespace-nowrap">
        <Download size={16} aria-hidden="true" />
        {exporting ? 'Đang xuất…' : 'Xuất báo cáo'}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div ref={menu} id={menuId} role="menu" aria-label="Định dạng xuất báo cáo" onKeyDown={onMenuKey}
          className="sf-panel absolute right-0 top-full z-50 mt-2 min-w-44 shadow-lg">
          {formats.map(({ format, label, detail, Icon }) => (
            <ActionButton key={format} role="menuitem" tabIndex={-1} busyLabel="Đang xuất…" disabled={exporting}
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg-hover)]"
              onClick={async () => {
                setExporting(true);
                try {
                  await onExport(format);
                  setOpen(false);
                  trigger.current?.focus();
                } finally {
                  setExporting(false);
                }
              }}>
              <Icon size={16} aria-hidden="true" />
              <span><span className="block font-semibold">{label}</span><span className="sf-secondary block">{detail}</span></span>
            </ActionButton>
          ))}
        </div>
      )}
    </div>
  );
}
