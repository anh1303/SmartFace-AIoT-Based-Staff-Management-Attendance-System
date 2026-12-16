import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { formatVNDateISO } from '../../../common/utils.js';
import { formatShiftTime } from '../../shifts/public.js';
import type { AssistantChatResponse, AssistantCitationKind, AssistantListContext } from '../assistant.types.js';
import { MAX_LIST_PAGE } from '../conversation/assistant.list-intent.js';
import { escapeMarkdown } from '../conversation/assistant.text.js';
import { canReadPersonalData } from '../security/assistant.access.js';
import { getAssistantDataPort, type AssistantDataPort } from './assistant.data-port.js';

const PAGE_SIZE = 10;
type Row = Awaited<ReturnType<AssistantDataPort['readEmployeeDetailPage']>>[number];
type ListResult = Pick<AssistantChatResponse, 'reply' | 'citations' | 'toolsUsed' | 'listContext'>;

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const LABELS = {
  payroll: 'Bảng lương',
  attendance: 'Bảng chấm công',
  schedule: 'Lịch làm việc',
  employees: 'Hồ sơ nhân viên',
};
const PAYROLL_STATUS: Record<string, string> = {
  PENDING: 'Tạm tính', FINALIZED: 'Đã chốt', CONFIRMED: 'Đã chốt', PAID: 'Đã thanh toán',
};
const EMPLOYEE_STATUS: Record<string, string> = {
  ACTIVE: 'Hoạt động', INACTIVE: 'Tạm ngưng', TERMINATED: 'Đã nghỉ việc',
};

function numeric(value: unknown): string {
  if (value === undefined || value === null || !Number.isFinite(Number(value))) return '—';
  return number.format(Number(value));
}

function shortDate(date: Date): string {
  return date.toISOString().slice(0, 10).split('-').slice(1).reverse().join('/');
}

function tableRow(cells: string[]): string {
  return `| ${cells.map(escapeMarkdown).join(' | ')} |`;
}

function tableContent(rows: Row[], query: AssistantListContext): [string[], string[][]] {
  const { kind, expanded } = query;
  if (kind === 'payroll') {
    return [
      ['Thực lĩnh (đ)', 'Trạng thái', ...(expanded ? ['Giờ công', 'Giờ OT', 'Phụ cấp (đ)'] : [])],
      rows.map(row => {
        const pay = row.payrollRecords?.[0];
        return [
          numeric(pay?.net_salary), pay ? PAYROLL_STATUS[pay.status] ?? pay.status : 'Chưa có phiếu',
          ...(expanded ? [numeric(pay?.total_working_hours), numeric(pay?.total_overtime), numeric(pay?.allowance)] : []),
        ];
      }),
    ];
  }
  if (kind === 'attendance') {
    const metric = query.attendanceMetric;
    const showHours = !metric || metric === 'hours';
    const showLate = !metric || metric === 'late' || metric === 'punctuality';
    const showEarly = !metric || metric === 'early' || metric === 'punctuality';
    return [
      [
        ...(showHours ? ['Giờ công'] : []), ...(showLate ? ['Ngày đi muộn'] : []),
        ...(showEarly ? ['Ngày về sớm'] : []), ...(expanded ? ['Ngày cần rà soát'] : []),
      ],
      rows.map(row => {
        const punches = row.daily_attendance_summary ?? [];
        const late = punches.filter(day => ['LATE', 'LATE_AND_EARLY'].includes(day.attendance_status)).length;
        const early = punches.filter(day => ['EARLY_LEAVE', 'LATE_AND_EARLY'].includes(day.attendance_status)).length;
        const review = punches.flatMap(day => (day.requires_review || day.attendance_status === 'INCOMPLETE') && day.work_date
          ? [shortDate(day.work_date)] : []).join(', ');
        return [
          ...(showHours ? [numeric(punches.reduce((sum, day) => sum + Number(day.total_working_hours), 0))] : []),
          ...(showLate ? [String(late)] : []), ...(showEarly ? [String(early)] : []), ...(expanded ? [review || '—'] : []),
        ];
      }),
    ];
  }
  if (kind === 'schedule') {
    const withTimes = expanded || query.from === query.to;
    return [
      ['Số ca', ...(withTimes ? ['Giờ theo lịch'] : [])],
      rows.map(row => {
        const shifts = row.employee_shifts ?? [];
        const times = shifts.map(shift => {
          const range = shift.start_time && shift.end_time
            ? `${formatShiftTime(shift.start_time)}–${formatShiftTime(shift.end_time)}` : 'Chưa có giờ';
          return shift.work_date ? `${shortDate(shift.work_date)} ${range}` : range;
        });
        return [String(shifts.length), ...(withTimes ? [times.join(', ') || '—'] : [])];
      }),
    ];
  }
  return [
    ['Phòng ban', 'Chức vụ', 'Trạng thái', ...(expanded ? ['Ngày tạo hồ sơ'] : [])],
    rows.map(row => [
      row.department?.name ?? '—', row.position?.name ?? '—', EMPLOYEE_STATUS[row.status ?? ''] ?? row.status ?? '—',
      ...(expanded ? [row.createdAt ? formatVNDateISO(row.createdAt).split('-').reverse().join('/') : '—'] : []),
    ]),
  ];
}

export async function readAssistantList(query: AssistantListContext, actor: AuthUser): Promise<ListResult> {
  const role = actor.role.toUpperCase();
  if (!actor.id || !canReadPersonalData(role)) {
    return { reply: 'Tài khoản của bạn không có quyền tra cứu danh sách này.', citations: [], toolsUsed: [] };
  }
  const self = query.self || role === 'EMPLOYEE';
  const skip = (query.page - 1) * PAGE_SIZE;
  const entries = await getAssistantDataPort().readEmployeeDetailPage({ id: actor.id, role }, {
    ...query, self, skip, take: PAGE_SIZE + 1,
  });
  const rows = entries.slice(0, PAGE_SIZE);
  const hasMore = entries.length > PAGE_SIZE;
  const label = LABELS[query.kind];
  const period = query.kind === 'payroll' ? query.from.slice(0, 7)
    : query.from === query.to ? query.from : `${query.from}..${query.to}`;
  const pageBase = role === 'EMPLOYEE' ? '/app/employee' : '/app/manager';
  const targets: Record<AssistantListContext['kind'], { personal: AssistantCitationKind; group: AssistantCitationKind; path: string }> = {
    payroll: { personal: 'payroll', group: 'payroll_scope', path: `${self ? '/app/employee' : pageBase}/payroll?period=${period}` },
    attendance: { personal: 'attendance', group: 'attendance_scope',
      path: `${self ? '/app/employee' : pageBase}/attendance${query.from === query.to ? `?date=${query.from}` : ''}` },
    schedule: { personal: 'schedule', group: 'schedule_scope', path: `${self ? '/app/employee' : pageBase}/schedule` },
    employees: { personal: 'profile', group: 'employees', path: self ? '/app/account/profile' : '/app/manager/employees' },
  };
  const target = targets[query.kind];
  let reply = query.page > 1 ? 'Trang này không còn kết quả trong phạm vi được xem.' : `Chưa có dữ liệu ${label.toLocaleLowerCase('vi-VN')} trong phạm vi được xem.`;
  if (rows.length) {
    const [columns, cells] = tableContent(rows, query);
    const headers = ['Mã nhân viên', 'Họ và tên', ...columns];
    const table = [
      tableRow(headers),
      tableRow(headers.map(() => '---')),
      ...rows.map((row, index) => tableRow([row.employee_code, row.full_name, ...cells[index]])),
    ].join('\n');
    const heading = query.page > 1 ? `${label} · Trang ${query.page}` : label;
    const continuation = hasMore
      ? query.page < MAX_LIST_PAGE ? '\n\nCòn kết quả. Gõ **trang tiếp** để xem thêm.' : '\n\nMở trang nguồn để xem các dòng còn lại.'
      : '';
    reply = `${heading}\n\n${table}${continuation}`;
  }
  return {
    reply,
    listContext: { ...query, self },
    toolsUsed: [`list_${query.kind}_by_employee`],
    citations: [{
      id: `list:${query.kind}:${period}:${self ? 'self' : 'scope'}`,
      kind: self ? target.personal : target.group, targetPath: target.path, label, period,
    }],
  };
}
