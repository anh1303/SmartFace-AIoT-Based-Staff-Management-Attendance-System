import type { AssistantChatResponse, AssistantHistoryItem } from '../assistant.types.js';

type ChitchatReply = Pick<AssistantChatResponse, 'reply' | 'citations' | 'toolsUsed'>;

const GREETING_RE = /^(?:xin chao|chao(?: ban| tro ly| smartface)?|chao buoi (?:sang|trua|chieu|toi)|hello|hi|hey)(?: (?:ban|tro ly|smartface|nhe|nha|a))?[!.?]*$/;
const THANKS_RE = /^(?:cam on|cam on (?:ban|tro ly|nhieu|ban nhieu)|thank(?:s| you))(?: (?:nhieu|nhe|nha|a))?[!.?]*$/;
const FAREWELL_RE = /^(?:tam biet|bye|goodbye|hen gap lai)(?: (?:ban|tro ly|nhe|nha))?[!.?]*$/;
const IDENTITY_RE = /^(?:ban la ai|tro ly la ai|ban ten(?: la)? gi)(?: vay| the)?[!.?]*$/;
const CAPABILITY_RE = /^(?:ban co the giup (?:toi|minh)(?: duoc)? (?:nhung )?gi|ban lam duoc (?:nhung )?gi|(?:toi|minh) can ho tro chung|ban ho tro (?:nhung )?gi)[!.?]*$/;
const READONLY_RE = /^(?:tro ly|ban|chatbox) co (?:sua|chinh sua|thay doi|xoa|them|cap nhat) duoc du lieu(?: cham cong| luong| lich| nhan vien)? khong[!.?]*$/;
const TIMEZONE_RE = /^(?:ban|tro ly|he thong)(?: dang)? hoat dong theo mui gio nao[!.?]*$/;
const SMARTFACE_INTRO_RE = /^(?:he thong )?smartface(?: dung de| la)? (?:lam gi|gi)[!.?]*$/;

const ROLE_SCOPE_HINT: Record<string, string> = {
  EMPLOYEE: 'lịch làm việc, chấm công, phiếu lương cá nhân và nội quy công ty',
  MANAGER: 'chấm công, lịch ca, phiếu lương cá nhân/phòng ban quản lý, mục chờ duyệt và nội quy công ty',
  ADMIN: 'chấm công, lịch ca, lương, báo cáo, sinh trắc học, thiết bị toàn hệ thống và nội quy công ty',
};

/**
 * Local zero-LLM fast-path for unambiguous chitchat and static assistant meta-questions.
 * Only triggers on standalone turns without prior conversation history so follow-ups stay contextual.
 */
export function matchChitchatFastPath(
  normalized: string,
  role: string,
  history: AssistantHistoryItem[],
): ChitchatReply | undefined {
  if (history.length > 0) return undefined;
  const scope = ROLE_SCOPE_HINT[role] ?? ROLE_SCOPE_HINT.EMPLOYEE;

  if (GREETING_RE.test(normalized)) {
    return {
      reply: `Xin chào! Tôi là **Trợ lý SmartFace** (chế độ chỉ đọc). Tôi có thể giúp bạn tra cứu ${scope}.`,
      citations: [],
      toolsUsed: [],
    };
  }
  if (THANKS_RE.test(normalized)) {
    return {
      reply: 'Không có gì! Nếu bạn cần tra cứu thêm về chấm công, lịch ca, lương hoặc nội quy công ty, cứ nhắn cho tôi nhé.',
      citations: [],
      toolsUsed: [],
    };
  }
  if (FAREWELL_RE.test(normalized)) {
    return {
      reply: 'Tạm biệt bạn! Chúc bạn làm việc hiệu quả.',
      citations: [],
      toolsUsed: [],
    };
  }
  if (IDENTITY_RE.test(normalized) || CAPABILITY_RE.test(normalized)) {
    return {
      reply: `Tôi là **Trợ lý SmartFace** (chỉ đọc). Trong phạm vi quyền **${role}**, tôi hỗ trợ tra cứu ${scope} và hướng dẫn thao tác trên website.`,
      citations: [],
      toolsUsed: [],
    };
  }
  if (READONLY_RE.test(normalized)) {
    return {
      reply: 'Không. **Trợ lý SmartFace hoạt động ở chế độ chỉ đọc**, chỉ hỗ trợ tra cứu số liệu và hướng dẫn thao tác — không thể thêm, sửa hay xóa dữ liệu hệ thống.',
      citations: [],
      toolsUsed: [],
    };
  }
  if (TIMEZONE_RE.test(normalized)) {
    return {
      reply: 'Hệ thống và Trợ lý SmartFace hoạt động theo múi giờ Việt Nam (**Asia/Ho_Chi_Minh, UTC+7**).',
      citations: [],
      toolsUsed: [],
    };
  }
  if (SMARTFACE_INTRO_RE.test(normalized)) {
    return {
      reply: '**SmartFace** là hệ thống quản lý nhân sự và chấm công AIoT (nhận diện khuôn mặt/vân tay), hỗ trợ phân ca, theo dõi chấm công, xét duyệt tăng ca/phạt và tính lương theo phân quyền.',
      citations: [],
      toolsUsed: [],
    };
  }
  return undefined;
}
