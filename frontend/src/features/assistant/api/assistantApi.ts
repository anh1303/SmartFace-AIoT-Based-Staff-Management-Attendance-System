import { api, ApiError, resolveApiUrl } from '../../../api/client';
import type {
  AssistantChatResponse,
  AssistantHistoryItem,
  AssistantMessage,
} from '../types';

interface AssistantStreamCallbacks {
  onStatus?: (message: string) => void;
  onDelta?: (text: string) => void;
}

type StreamPayload =
  | { type: 'status'; message: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; data: AssistantChatResponse }
  | { type: 'error'; statusCode: number; code?: string; message: string };

const MAX_HISTORY_ITEMS = 6;
const MAX_USER_HISTORY_CHARS = 500;
const MAX_ASSISTANT_HISTORY_CHARS = 1200;

function truncate(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

export function normalizeOutgoingHistory(
  messages: AssistantMessage[],
): AssistantHistoryItem[] {
  return messages
    .filter((m) => !m.isError && !m.excludeFromHistory &&
      (m.role === 'user' || m.role === 'assistant') && m.text.trim().length > 0)
    .slice(-MAX_HISTORY_ITEMS)
    .map((m) => m.role === 'assistant' && m.listContext ? {
      role: m.role,
      text: 'Đã hiển thị danh sách trong phạm vi quyền.',
      listContext: m.listContext,
    } : ({
      role: m.role,
      text: truncate(
        m.text,
        m.role === 'user' ? MAX_USER_HISTORY_CHARS : MAX_ASSISTANT_HISTORY_CHARS,
      ),
    }));
}

async function sendAssistantJson(
  message: string,
  history: AssistantHistoryItem[],
  signal?: AbortSignal,
): Promise<AssistantChatResponse> {
  const res = await api.post<AssistantChatResponse>(
    '/api/assistant/chat',
    { message, history },
    { signal },
  );
  if (!res.data) {
    throw new Error('Không nhận được phản hồi từ Trợ lý SmartFace.');
  }
  return res.data;
}

function parseSseBlock(block: string): StreamPayload | null {
  const dataLines: string[] = [];
  for (const rawLine of block.split(/\r?\n/)) {
    if (rawLine.startsWith('data:')) {
      dataLines.push(rawLine.slice(5).trimStart());
    }
  }
  if (!dataLines.length) return null;
  try {
    return JSON.parse(dataLines.join('\n')) as StreamPayload;
  } catch {
    return null;
  }
}

export async function sendAssistantMessage(
  message: string,
  history: AssistantHistoryItem[],
  signal?: AbortSignal,
  callbacks?: AssistantStreamCallbacks,
): Promise<AssistantChatResponse> {
  const isDemoMode = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === 'true';
  if (!callbacks || isDemoMode) {
    return sendAssistantJson(message, history, signal);
  }

  const response = await fetch(resolveApiUrl('/api/assistant/chat/stream'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ message, history }),
    signal,
  });

  if (response.status === 404) {
    return sendAssistantJson(message, history, signal);
  }

  if (!response.ok) {
    const resData = await response.json().catch(() => null);
    const errorMsg = resData?.message || `HTTP error! status: ${response.status}`;
    throw new ApiError(errorMsg, response.status, resData?.details, resData?.code);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !response.body) {
    const resData = await response.json().catch(() => null);
    if (!resData?.data) {
      throw new Error('Không nhận được phản hồi từ Trợ lý SmartFace.');
    }
    return resData.data as AssistantChatResponse;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finalResponse: AssistantChatResponse | null = null;

  const handleBlock = (block: string) => {
    const payload = parseSseBlock(block);
    if (!payload) return;
    if (payload.type === 'status') {
      callbacks.onStatus?.(payload.message);
    } else if (payload.type === 'delta') {
      callbacks.onDelta?.(payload.text);
    } else if (payload.type === 'done') {
      finalResponse = payload.data;
    } else if (payload.type === 'error') {
      throw new ApiError(payload.message, payload.statusCode, undefined, payload.code);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        if (block.trim()) handleBlock(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleBlock(buffer);
  } finally {
    reader.releaseLock();
  }

  if (!finalResponse) {
    throw new Error('Kết nối phản hồi từ Trợ lý SmartFace bị gián đoạn.');
  }
  return finalResponse;
}
