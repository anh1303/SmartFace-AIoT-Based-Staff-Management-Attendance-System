import type { KeyboardEvent } from 'react';

export function tabButtonProps(id: string, value: string, active: string) {
  return {
    role: 'tab',
    id: id + '-tab-' + value,
    'aria-selected': value === active,
    'aria-controls': id + '-panel',
    tabIndex: value === active ? 0 : -1,
  };
}

export function tabPanelProps(id: string, active: string) {
  return { role: 'tabpanel', id: id + '-panel', 'aria-labelledby': id + '-tab-' + active, tabIndex: 0 };
}

export function handleTabListKey(event: KeyboardEvent<HTMLElement>) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
  const index = tabs.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const vertical = event.currentTarget.getAttribute('aria-orientation') === 'vertical';
  const key = vertical && event.key === 'ArrowUp' ? 'ArrowLeft'
    : vertical && event.key === 'ArrowDown' ? 'ArrowRight' : event.key;
  let next: number;
  switch (key) {
    case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break;
    case 'ArrowRight': next = (index + 1) % tabs.length; break;
    case 'Home': next = 0; break;
    case 'End': next = tabs.length - 1; break;
    default: return;
  }
  event.preventDefault();
  tabs[next].focus();
  if (next !== index) tabs[next].click();
}
