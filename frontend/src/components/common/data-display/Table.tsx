import React from 'react';
import { ChevronUp, ChevronDown, Edit } from 'lucide-react';

export const TableSortIndicator = ({ direction }: { direction?: React.AriaAttributes['aria-sort'] }) => (
  <span aria-hidden="true" className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex shrink-0 flex-col text-slate-500 dark:text-slate-400">
    <ChevronUp className={`h-2.5 w-3 ${direction === 'ascending' ? 'text-blue-600 dark:text-blue-400' : direction === 'descending' ? 'opacity-40' : ''}`} />
    <ChevronDown className={`h-2.5 w-3 ${direction === 'descending' ? 'text-blue-600 dark:text-blue-400' : direction === 'ascending' ? 'opacity-40' : ''}`} />
  </span>
);

/**
 * Container bao bọc bảng theo chuẩn Bento Design System:
 * Nền card tối ưu dark/light mode, viền border-slate-300/dark:border-[var(--border-card)], bo góc rounded-xl,
 * thanh cuộn ngang tự động (overflow-x-auto) và table table-fixed đồng bộ.
 */
export interface TableContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  minWidth?: string;
  tableClassName?: string;
  maxHeight?: string;
}

export const TableContainer: React.FC<TableContainerProps> = ({
  children,
  className = '',
  minWidth = '1000px',
  tableClassName = '',
  maxHeight = '620px',
  ...props
}) => {
  return (
    <div
      className={`bg-white dark:bg-[var(--bg-card)] border border-slate-300 dark:border-[var(--border-card)] rounded-xl overflow-hidden shadow-xs transition-colors ${className}`}
      {...props}
    >
      <div
        tabIndex={0}
        role="region"
        aria-label="Bảng dữ liệu, cuộn ngang để xem đầy đủ cột"
        className="overflow-x-auto overflow-y-auto"
        style={{ maxHeight: maxHeight === 'none' ? undefined : maxHeight }}
      >
        <table
          style={{ minWidth }}
          className={`w-full text-left text-xs border-collapse table-fixed ${tableClassName}`}
        >
          {children}
        </table>
      </div>
    </div>
  );
};

/**
 * Header thead chuẩn: nền theo chủ đề, chữ uppercase font-mono đậm, viền đáy dày 2px
 */
export interface TableHeadProps extends React.HTMLAttributes<HTMLTableSectionElement> {
  children: React.ReactNode;
}

export const TableHead: React.FC<TableHeadProps> = ({
  children,
  className = '',
  ...props
}) => {
  return (
    <thead
      className={`sticky top-0 z-10 border-b border-slate-200 dark:border-[var(--border-card)] bg-slate-50 dark:bg-[var(--bg-page)] text-[11px] font-bold text-slate-800 dark:text-slate-200 tracking-normal font-sans ${className}`}
      {...props}
    >
      {children}
    </thead>
  );
};

export const TableHeadRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  children,
  className = '',
  ...props
}) => {
  return (
    <tr className={className} {...props}>
      {children}
    </tr>
  );
};

/**
 * Ô tiêu đề cột th chuẩn: có vạch kẻ dọc phân chia cột border-r, padding py-4 px-4, căn giữa/trái/phải
 */
export interface TableHeadCellProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  onSort?: () => void;
  children?: React.ReactNode;
  isLast?: boolean;
  align?: 'left' | 'center' | 'right';
  width?: string | number;
}

export const TableHeadCell: React.FC<TableHeadCellProps> = ({
  onSort,
  children,
  className = '',
  isLast = false,
  align,
  width,
  style,
  ...props
}) => {
  const finalAlign = align || (className.includes('text-left') ? 'left' : className.includes('text-right') ? 'right' : 'center');
  const alignClass =
    finalAlign === 'left' ? 'text-left' : finalAlign === 'right' ? 'text-right' : 'text-center';
  const borderClass = isLast
    ? ''
    : 'border-r border-slate-300 dark:border-[var(--border-card)]';

  return (
    <th scope="col"
      style={{ width, ...style }}
      className={`sticky top-0 z-10 bg-slate-50 dark:bg-[var(--bg-page)] border-b border-slate-200 dark:border-[var(--border-card)] py-4 px-4 font-bold ${alignClass} ${borderClass} ${className}`}
      {...props}
    >
      {onSort ? <button type="button" onClick={onSort} className={`inline-flex w-full items-center px-2 cursor-pointer text-inherit [text-align:inherit] focus-visible:outline-blue-500 ${finalAlign === 'left' ? 'justify-start' : finalAlign === 'right' ? 'justify-end' : 'justify-center'}`}><span>{children}</span><TableSortIndicator direction={props['aria-sort']} /></button> : children}
    </th>
  );
};

/**
 * Thân bảng tbody chuẩn
 */
export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  children,
  className = '',
  ...props
}) => {
  return (
    <tbody
      className={`text-slate-700 dark:text-slate-300 ${className}`}
      {...props}
    >
      {children}
    </tbody>
  );
};

/**
 * Dòng bảng tr chuẩn: hiệu ứng hover tím mờ, đường kẻ viền đáy
 */
export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  children,
  className = '',
  ...props
}) => {
  return (
    <tr
      className={`hover:bg-blue-50/40 dark:hover:bg-[var(--bg-hover)]/50 transition-colors border-b border-slate-200 dark:border-[var(--border-card)] ${className}`}
      {...props}
    >
      {children}
    </tr>
  );
};

/**
 * Ô dữ liệu td chuẩn: có vạch kẻ dọc border-r, padding py-4 px-4
 */
export interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  children?: React.ReactNode;
  isLast?: boolean;
  align?: 'left' | 'center' | 'right';
}

export const TableCell: React.FC<TableCellProps> = ({
  children,
  className = '',
  isLast = false,
  align,
  ...props
}) => {
  const finalAlign = align || (className.includes('text-left') ? 'left' : className.includes('text-right') ? 'right' : 'center');
  const alignClass =
    finalAlign === 'left' ? 'text-left' : finalAlign === 'right' ? 'text-right' : 'text-center';
  const borderClass = isLast
    ? ''
    : 'border-r border-slate-200 dark:border-[var(--border-card)]';

  return (
    <td
      className={`py-4 px-4 ${alignClass} ${borderClass} ${className}`}
      {...props}
    >
      {children}
    </td>
  );
};

/**
 * Dòng thông báo khi không có dữ liệu phù hợp
 */
export interface TableEmptyProps {
  colSpan: number;
  message?: React.ReactNode;
  className?: string;
}

export const TableEmpty: React.FC<TableEmptyProps> = ({
  colSpan,
  message = 'Không tìm thấy dữ liệu nào phù hợp.',
  className = '',
}) => {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className={`py-12 text-center text-slate-400 dark:text-slate-500 font-medium ${className}`}
      >
        {message}
      </td>
    </tr>
  );
};

/**
 * Badge mã nhân viên / mã đối tượng chuẩn (font-mono tím)
 */
export interface CodeBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  code?: string;
  children?: React.ReactNode;
  variant?: 'purple' | 'slate' | 'emerald' | 'amber';
  onClick?: () => void;
  title?: string;
}

export const CodeBadge: React.FC<CodeBadgeProps> = ({
  code,
  children,
  variant = 'purple',
  onClick,
  className = '',
  title,
  ...props
}) => {
  const variantStyles = {
    purple:
      'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200/80 dark:border-blue-500/20',
    slate:
      'bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700/60',
    emerald:
      'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20',
    amber:
      'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20',
  }[variant];

  const clickableStyles = onClick
    ? 'hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500'
    : '';
  const sharedClasses = `font-mono font-bold px-2 py-0.5 rounded-lg border text-xs inline-flex items-center gap-1 max-w-full truncate ${variantStyles} ${clickableStyles} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className={sharedClasses}
        {...(props as React.ButtonHTMLAttributes<HTMLButtonElement>)}
      >
        {children ?? code}
      </button>
    );
  }

  return (
    <span
      title={title}
      className={sharedClasses}
      {...props}
    >
      {children ?? code}
    </span>
  );
};

/**
 * Badge trạng thái bo tròn (Pill Badge) chuẩn như trang Quản lý nhân viên
 */
export interface StatusBadgeProps {
  status: 'ACTIVE' | 'INACTIVE' | boolean | string;
  activeText?: string;
  inactiveText?: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  title?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  activeText = 'Hoạt động',
  inactiveText = 'TẠM NGƯNG',
  onClick,
  disabled = false,
  className = '',
  title,
}) => {
  const isActive = status === 'ACTIVE' || status === true || status === 'active';
  const label = isActive ? activeText : inactiveText;

  const colorStyles = disabled
    ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-400 border border-slate-200 dark:border-slate-700'
    : isActive
    ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20 hover:bg-emerald-100'
    : 'bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-[var(--border-card)] hover:bg-slate-200';

  const badgeClass = `sf-badge ${isActive ? 'success' : ''} ${className}`;
  if (!onClick) return <span title={title} className={badgeClass}>{label}</span>;

  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      className={`min-h-6 ${badgeClass} ${colorStyles}`}>
      {label}
    </button>
  );
};

/**
 * Nút Thao Tác (Action Button - Nút Sửa/Chỉnh sửa) chuẩn
 */
export interface ActionEditButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label?: string;
  icon?: React.ReactNode | React.ComponentType<{ className?: string }>;
}

export const ActionEditButton: React.FC<ActionEditButtonProps> = ({
  label = 'Sửa',
  icon,
  className = '',
  disabled = false,
  ...props
}) => {
  const renderIcon = () => {
    if (!icon) return <Edit className="w-3.5 h-3.5 text-slate-400" />;
    if (React.isValidElement(icon)) {
      return icon;
    }
    if (typeof icon === 'function' || (typeof icon === 'object' && icon !== null && (icon as any).$$typeof === Symbol.for('react.forward_ref'))) {
      const IconComp = icon as React.ComponentType<{ className?: string }>;
      return <IconComp className="w-3.5 h-3.5 text-slate-400" />;
    }
    return icon as React.ReactNode;
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`p-2 rounded-xl border inline-flex items-center justify-center transition-all shadow-xs ${
        disabled
          ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-[var(--bg-hover)] text-slate-400 border-slate-200 dark:border-slate-800'
          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-[var(--bg-hover)] dark:hover:bg-[var(--bg-hover-strong)] dark:text-slate-200 border-slate-200 dark:border-[var(--border-card)] cursor-pointer'
      } ${className}`}
      {...props}
    >
      {renderIcon()}
    </button>
  );
};
