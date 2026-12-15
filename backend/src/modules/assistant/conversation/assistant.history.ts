import { containsSensitiveSecretInput } from '../security/assistant.rules.js';
import type { AssistantHistoryItem } from '../assistant.types.js';

const MAX_HISTORY_ITEMS = 6;
const USER_TEXT_LIMIT = 500;
const ASSISTANT_TEXT_LIMIT = 1200;
const PRIVATE_REPLY = /^(?:Email|Số điện thoại):/im;

export function recentHistory(history?: AssistantHistoryItem[]): AssistantHistoryItem[] {
  return (history ?? []).slice(-MAX_HISTORY_ITEMS);
}

export function containsSecretInTurn(message: string, history: AssistantHistoryItem[]): boolean {
  return containsSensitiveSecretInput(message) || history.some(item => containsSensitiveSecretInput(item.text));
}

export function buildConversationInput(message: string, history: AssistantHistoryItem[]): Array<Record<string, unknown>> {
  const steps = history.flatMap(({ role, text, listContext }) => {
    const trimmed = role === 'assistant' && listContext ? 'Đã hiển thị danh sách trong phạm vi quyền.' : text.trim();
    if (!trimmed || (role === 'assistant' && PRIVATE_REPLY.test(trimmed))) return [];
    const max = role === 'user' ? USER_TEXT_LIMIT : ASSISTANT_TEXT_LIMIT;
    return [{
      type: role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…` }],
    }];
  });
  return [...steps, { type: 'user_input', content: [{ type: 'text', text: message }] }];
}
