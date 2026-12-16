import React, { useRef } from 'react';
import { Search, X } from 'lucide-react';

export interface SearchInputProps {
  value: string;
  onChange: (val: string) => void;
  onClear?: () => void;
  placeholder?: string;
  label?: string;
  className?: string;
  containerClassName?: string;
  autoFocus?: boolean;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  onClear,
  placeholder = 'Tìm kiếm nhân viên',
  label,
  className = '',
  containerClassName = 'relative w-full lg:w-96',
  autoFocus,
}) => {
  const input = useRef<HTMLInputElement>(null);
  const handleClear = () => {
    input.current?.focus();
    if (onClear) {
      onClear();
    } else {
      onChange('');
    }
  };

  return (
    <div className={containerClassName}>
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      <input
        ref={input}
        type="text"
        aria-label={label || placeholder}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full pl-9 pr-12 py-2 bg-slate-50 dark:bg-[var(--bg-page)] border border-slate-200 dark:border-[var(--border-card)] rounded-xl text-xs text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-colors ${className}`}
      />
      {value && (
        <button
          type="button"
          onClick={handleClear}
          aria-label="Xóa tìm kiếm"
          className="grid size-11 place-items-center absolute right-0 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
