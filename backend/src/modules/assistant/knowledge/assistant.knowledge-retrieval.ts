import { WEBSITE_PAGES, WEBSITE_WORKFLOWS, type Page } from './assistant.knowledge.js';
import { canReadDevices, canReadManagementData, canReadPersonalData } from '../security/assistant.access.js';
import { normalizeVietnamese } from '../conversation/assistant.text.js';
import { DATE_REFERENCE } from '../conversation/assistant.time.js';
import type { AssistantChatResponse, AssistantHistoryItem } from '../assistant.types.js';

type Navigation = Pick<AssistantChatResponse, 'reply' | 'citations'>;
type WebsitePage = (typeof WEBSITE_PAGES)[number];

const GUIDE_WORDS = /\b(?:cach|lam sao|lam the nao|nhu the nao|nhu nao|the nao|ra sao|kieu gi|bang cach nao|cac buoc|o dau|nam o dau|vao dau|bam(?: vao)? dau|muc nao|trang nao|man hinh nao|cho nao|goc nao|phan nao|tab nao|nut nao|huong dan|chi (?:(?:giup|cho) )?(?:toi|minh)|chi cach)\b/;
const GUIDE_FOLLOW_UP = /^(?:(?:ban|hay|vay) )?(?:(?:chi|huong dan)(?: (?:giup|cho))?(?: (?:toi|minh))? (?:cach lam|cach thuc hien|cac buoc|thao tac do)(?: (?:thoi|di|voi))?(?: chu khong (?:phai )?(?:de )?ban lam)?|(?:lam the nao|lam sao|cach lam|ra sao|nhu nao)(?: vay)?)$/;
const WEBSITE_ACTION = /^(?:xoa|go bo|them|tao|lap|sua|chinh sua|cap nhat|chen|doi|thay doi|phan ca|phan lich|phan cong ca|xet duyet|duyet|chot|khoa|mo khoa|xuat|tai(?: xuong)?|dang ky|cai dat|thiet lap|huy|khoi phuc|tam ngung|dat lai|reset|sao chep|copy|tinh lai|dieu chinh|nhap|quen)\b/;
const POLICY_REQUEST = /^(?:(?:cho (?:toi|minh) biet|giai thich) )?(?:quy dinh|chinh sach|noi quy|dieu \d+)\b/;
const DATA_LOOKUP_SIGNAL = /\b(?:bao nhieu|co may|tong so|so luong|ai chua|ai di muon|ai ve som|con ai|thuc linh|di muon may)\b/;
const EXECUTION_PREFIX = /^(?:(?:ban|hay|nho ban|giup (?:toi|minh)) )+/;
const EXECUTION_SUFFIX = /\b(?:giup|ho|thay) (?:toi|minh)$/;
const WEBSITE_HELP = /\b(?:huong dan su dung|cach su dung|(?:tren|trong) (?:website|smartface))\b/;
const OBJECT_QUANTITY = /\b(?:\d{1,4}|mot vai|mot|hai|ba|vai|cac|nhung) (?=(?:(?:ho so|thong tin|tai khoan|ban ghi) )?(?:nhan vien|nhan su|phong ban|chuc vu|thiet bi|may cham cong|phieu luong|bao cao|ngay cong|ky luong)\b)/g;

function normalizeWorkflowTopic(topic: string): string {
  return topic.replace(EXECUTION_PREFIX, '')
    .replace(/^(?:(?:vui long|co the) )+/, '')
    .replace(/^(?:toi|minh) (?:(?:muon|can|nen) )?/, '')
    .replace(/^(?:muon|can|nen) /, '')
    .replace(/^(?:huong dan|chi)(?: giup| cho)?(?: (?:toi|minh))? /, '')
    .replace(/^(?:cach|cac buoc|thao tac|lam sao de|lam the nao de|toi muon|muon) /, '')
    .replace(/^xem va /, '')
    .replace(OBJECT_QUANTITY, '')
    .replace(/\bnhan su\b/g, 'nhan vien');
}

function linkTo(page: Pick<Page, 'label' | 'path'>, reply: string): Navigation {
  return {
    reply,
    citations: [{ id: `navigation:${page.path}`, kind: 'navigation',
      label: `Mở ${page.label}`, targetPath: page.path }],
  };
}

function visiblePage(page: WebsitePage, role: string): Page | undefined {
  if (page.adminOnly && !canReadDevices(role)) return undefined;
  return canReadManagementData(role) ? page.management
    : canReadPersonalData(role) ? page.self : undefined;
}

function findRelatedPage(topic: string, role: string): Page | undefined {
  const words = topic.replace(/[?!.,:]/g, ' ').split(/\s+/);
  const matches = new Map<string, Page>();
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= Math.min(start + 6, words.length); end++) {
      const phrase = words.slice(start, end).join(' ');
      const entry = WEBSITE_PAGES.find(page => page.match.test(phrase));
      const page = entry && visiblePage(entry, role);
      if (page) matches.set(page.path, page);
    }
  }
  return matches.size === 1 ? [...matches.values()][0] : undefined;
}

function retrieveWorkflow(
  normalized: string, role: string, history: AssistantHistoryItem[],
): Navigation | undefined {
  const question = normalized.replace(/[?!.]+$/, '');
  const followUp = GUIDE_FOLLOW_UP.test(question);
  const lastTopic = followUp
    ? [...history].reverse().find(item => item.role === 'user' &&
      !GUIDE_FOLLOW_UP.test(normalizeVietnamese(item.text).replace(/[?!.]+$/, '')))
    : undefined;
  const topic = lastTopic ? normalizeVietnamese(lastTopic.text) : question;
  const workflowTopic = normalizeWorkflowTopic(topic)
    .replace(/\b(?:pass|password|mk)\b/g, 'mat khau');
  const namesAction = WEBSITE_ACTION.test(workflowTopic);
  const directWorkflow = namesAction ? WEBSITE_WORKFLOWS.filter(entry =>
    entry.match.test(workflowTopic) && (!('exclude' in entry) || !entry.exclude.test(workflowTopic)),
  ) : [];
  const guidance = followUp || GUIDE_WORDS.test(question);
  if (POLICY_REQUEST.test(question) || POLICY_REQUEST.test(topic)) return undefined;

  if (!guidance) {
    const command = (EXECUTION_PREFIX.test(question) || EXECUTION_SUFFIX.test(question)) &&
      WEBSITE_ACTION.test(question.replace(EXECUTION_PREFIX, ''));
    if (!command) return undefined;
    return { reply: 'Chatbox chỉ hỗ trợ tra cứu và hướng dẫn. Bạn có thể hỏi mình cách thực hiện trên website.', citations: [] };
  }

  // Fallback intent/token matching for inverted Vietnamese phrasing (e.g. "sinh trắc học cập nhật kiểu gì", "mật khẩu đổi ở đâu").
  const flexibleWorkflow = !directWorkflow.length && !namesAction && !DATA_LOOKUP_SIGNAL.test(topic)
    ? matchFlexibleWorkflow(workflowTopic)
    : [];
  const workflow = directWorkflow.length ? directWorkflow : flexibleWorkflow;

  if (!workflow.length && followUp && lastTopic) {
    const previousGuide = retrievePage(topic, role, true);
    if (previousGuide) return previousGuide;
  }
  if (!workflow.length && !namesAction && !followUp && !WEBSITE_HELP.test(topic)) {
    // Last-resort page lookup when user clearly asks where a screen/section is using unusual phrasing.
    if (!DATA_LOOKUP_SIGNAL.test(topic) && /\b(?:o dau|nam o dau|cho nao|goc nao|muc nao|trang nao|man hinh nao|tab nao|vao dau|bam(?: vao)? dau)\b/.test(question)) {
      const page = findRelatedPage(workflowTopic, role);
      if (page) return linkTo(page, page.instruction);
    }
    return undefined;
  }
  if (workflow.length > 1) {
    return { reply: 'Bạn muốn mình hướng dẫn thao tác nào trước?', citations: [] };
  }
  const [entry] = workflow;
  if (!entry) {
    const page = findRelatedPage(workflowTopic, role);
    return page
      ? linkTo(page, `Mình chưa có hướng dẫn đã xác minh cho thao tác này. Bạn có thể mở **${page.label}** để xem các tùy chọn trên trang.`)
      : { reply: 'Bạn muốn mình hướng dẫn thao tác nào và ở mục nào trên website?', citations: [] };
  }
  if ('personalGuidance' in entry && (role === 'EMPLOYEE' ||
    (role === 'MANAGER' && /\b(?:cua toi|cua minh|tu dang ky|cho ban than)\b/.test(topic)))) {
    return linkTo(entry.personalGuidance.page, entry.personalGuidance.instruction);
  }
  const canUse = entry.access === 'admin' ? role === 'ADMIN'
    : entry.access === 'management' ? canReadManagementData(role) : canReadPersonalData(role);
  if (!canUse) {
    return {
      reply: entry.access === 'admin' ? 'Thao tác này chỉ dành cho Quản trị viên (Admin).'
        : 'Tài khoản của bạn không có quyền thực hiện thao tác này trên website.',
      citations: [],
    };
  }
  return linkTo(entry.page, entry.instruction);
}

function retrievePage(normalized: string, role: string, instruction = false): Navigation | undefined {
  if (/\bnhat ky kiem toan\b/.test(normalized) && GUIDE_WORDS.test(normalized)) {
    return role === 'ADMIN'
      ? {
          reply: 'Hiện website chưa có màn hình riêng cho **Nhật ký kiểm toán (Audit Logs)**; quản trị viên tra cứu qua API quản trị (`GET /api/audit-logs`) hoặc log hệ thống.',
          citations: [],
        }
      : { reply: 'Nhật ký kiểm toán hệ thống chỉ dành cho Quản trị viên (Admin).', citations: [] };
  }
  const question = normalized.replace(/^(?:(?:toi|minh) (?:muon |can )?|cho (?:toi|minh) )/, '');
  const howPrefix = /^(?:lam sao|lam the nao) de /;
  const howSuffix = / (?:(?:nam )?o (?:dau|trang nao|man hinh nao|muc nao|cho nao|phan nao|tab nao|nut nao)|(?:thi )?(?:vao (?:dau|muc nao|trang nao|cho nao|phan nao)|bam(?: vao)? dau|lam the nao|lam sao|ra sao|nhu the nao|nhu nao|bang cach nao|kieu gi))[?!.]*$/;
  const topic = question.replace(howPrefix, '').replace(howSuffix, '').trim();
  const pageRequest = /^(cach xem|huong dan(?: (?:toi|minh))? (?:xem|quan ly)|quan ly|mo|vao|di den|xem) (?:trang |muc )?(.+?)[?!.]*$/.exec(topic);
  const guideRequested = question !== topic;
  const strippedTopic = topic.replace(/^(?:trang|muc|man hinh) /, '');
  const section = pageRequest?.[2] ?? (guideRequested ? strippedTopic : undefined);
  if (!section) return undefined;
  const guidance = instruction || guideRequested || /^(?:cach|huong dan|quan ly)/.test(pageRequest?.[1] ?? '');
  const selfRequested = /\b(?:cua toi|cua minh|ca nhan)\b/.test(section);
  const pageTopic = guidance
    ? section
        .replace(DATE_REFERENCE, '')
        .replace(/\bthang \d{1,2}(?:\/\d{4})?\b/g, '')
        .replace(/\b(?:tren web(?:site)?|trong he thong|he thong|phong (?:cua )?(?:toi|minh)|phong ban|cua toi|cua minh|ca nhan)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : section;
  const page = WEBSITE_PAGES.find(entry => entry.match.test(pageTopic));
  if (!page) return undefined;
  if (page.adminOnly && !canReadDevices(role)) {
    return { reply: 'Mục Thiết bị dùng chung chỉ dành cho Admin.', citations: [] };
  }
  const destination = guidance && selfRequested && canReadPersonalData(role) && page.self
    ? page.self : visiblePage(page, role);
  if (!destination) return { reply: 'Tài khoản của bạn không có quyền mở mục này.', citations: [] };
  return linkTo(destination, guidance ? destination.instruction : `Mở mục **${destination.label}** bằng liên kết bên dưới.`);
}

type WorkflowEntry = (typeof WEBSITE_WORKFLOWS)[number];

const FLEXIBLE_WORKFLOW_INTENTS: Array<{
  action: RegExp;
  target: RegExp;
  exclude?: RegExp;
  findEntry: (entry: WorkflowEntry) => boolean;
}> = [
  {
    action: /\b(?:cap nhat|dang ky|them|doi|thay doi)\b/,
    target: /\b(?:sinh trac(?: hoc)?|khuon mat|face id|van tay)\b/,
    findEntry: (e) => e.page.path === '/app/manager/biometrics' && e.instruction.includes('Cập nhật Khuôn mặt'),
  },
  {
    action: /\b(?:xoa|go bo)\b/,
    target: /\b(?:sinh trac(?: hoc)?|khuon mat|face id|van tay)\b/,
    findEntry: (e) => e.page.path === '/app/manager/biometrics' && e.instruction.includes('xóa dữ liệu'),
  },
  {
    action: /\b(?:doi|thay doi|cap nhat)\b/,
    target: /\bmat khau\b/,
    exclude: /\b(?:nhan vien|cho (?:nguoi|nv))\b/,
    findEntry: (e) => e.page.path === '/app/account/profile' && e.instruction.includes('Bảo mật tài khoản'),
  },
  {
    action: /\b(?:dat lai|reset|cap lai)\b/,
    target: /\bmat khau\b/,
    findEntry: (e) => e.page.path === '/app/manager/employees' && e.instruction.includes('Đặt lại mật khẩu'),
  },
  {
    action: /\bquen\b/,
    target: /\bmat khau\b/,
    findEntry: (e) => e.page.path === '/app/account/profile' && e.instruction.includes('quên mật khẩu'),
  },
  {
    action: /\b(?:phan ca|phan lich|phan cong ca|xep ca|doi ca|sua ca)\b/,
    target: /\b(?:ca|lich|nhan vien)\b/,
    exclude: /\b(?:hang loat|cua toi|cua minh)\b/,
    findEntry: (e) => e.page.path === '/app/manager/schedule' && e.instruction.includes('Ca khác'),
  },
  {
    action: /\b(?:duyet|xet duyet)\b/,
    target: /\b(?:ot|tang ca|khoan phat|di muon|ve som)\b/,
    findEntry: (e) => e.page.path === '/app/manager/payroll' && e.instruction.includes('Xét duyệt OT'),
  },
  {
    action: /\b(?:duyet|xet duyet|dieu chinh|sua)\b/,
    target: /\b(?:ngay cong|cham cong|gio cong)\b/,
    findEntry: (e) => e.page.path === '/app/manager/attendance' && e.instruction.includes('Xét duyệt ngày công'),
  },
  {
    action: /\b(?:khoa|mo khoa)\b/,
    target: /\b(?:ngay cong|cong)\b/,
    exclude: /\b(?:ky luong|bang luong|luong)\b/,
    findEntry: (e) => e.page.path === '/app/manager/attendance' && e.instruction.includes('Khóa công'),
  },
  {
    action: /\b(?:chot|khoa so)\b/,
    target: /\b(?:ky luong|bang luong|luong)\b/,
    exclude: /\bmo khoa\b/,
    findEntry: (e) => e.page.path === '/app/manager/payroll' && e.instruction.includes('Chốt kỳ lương'),
  },
  {
    action: /\b(?:xuat|tai|tai xuong)\b/,
    target: /\b(?:bao cao|excel)\b/,
    exclude: /\b(?:them|nhap) nhan vien\b/,
    findEntry: (e) => e.page.path === '/app/manager/reports',
  },
  {
    action: /\b(?:them|dang ky|tao)\b/,
    target: /\b(?:thiet bi|may cham cong|raspberry)\b/,
    findEntry: (e) => e.page.path === '/app/manager/devices' && e.instruction.includes('Thêm thiết bị'),
  },
  {
    action: /\b(?:them|tao|lap)\b/,
    target: /\bnhan vien\b/,
    exclude: /\b(?:excel|xlsx|csv|hang loat|nhap tu (?:file|tep))\b/,
    findEntry: (e) => e.page.path === '/app/manager/employees' && e.instruction.includes('Thêm nhân viên mới'),
  },
  {
    action: /\b(?:xoa|go bo)\b/,
    target: /\bnhan vien\b/,
    findEntry: (e) => e.page.path === '/app/manager/employees' && e.instruction.includes('Xác nhận xóa vĩnh viễn'),
  },
];

function matchFlexibleWorkflow(normalizedTopic: string): WorkflowEntry[] {
  const directAnyPos = WEBSITE_WORKFLOWS.filter(
    (entry) => entry.match.test(normalizedTopic) && (!('exclude' in entry) || !entry.exclude.test(normalizedTopic)),
  );
  if (directAnyPos.length > 0) return directAnyPos;

  const matched: WorkflowEntry[] = [];
  for (const intent of FLEXIBLE_WORKFLOW_INTENTS) {
    if (!intent.action.test(normalizedTopic) || !intent.target.test(normalizedTopic)) continue;
    if (intent.exclude?.test(normalizedTopic)) continue;
    const entry = WEBSITE_WORKFLOWS.find(intent.findEntry);
    if (entry && !matched.includes(entry)) matched.push(entry);
  }
  return matched;
}

export function retrieveWebsiteGuidance(
  normalized: string, role: string, history: AssistantHistoryItem[] = [],
): Navigation | undefined {
  return retrievePage(normalized, role) ?? retrieveWorkflow(normalized, role, history);
}
