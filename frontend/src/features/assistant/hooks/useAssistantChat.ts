import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/features/auth';
import { ApiError } from '../../../api/client';
import { normalizeOutgoingHistory, sendAssistantMessage } from '../api/assistantApi';
import type { AssistantMessage } from '../types';

export const MAX_INPUT_CHARS = 500;

const ROLE_SUGGESTIONS: Record<'employee' | 'manager' | 'admin', string[]> = {
  employee: [
    'Tháng này tôi đi muộn mấy buổi và bị phạt bao nhiêu giờ?',
    'Làm bao nhiêu giờ thì được tính đủ công?',
    'Phiếu lương tháng này của tôi gồm những khoản nào?',
    'Lịch làm việc 7 ngày tới của tôi?',
  ],
  manager: [
    'Hôm nay còn ai chưa check-in, ai đã quá giờ vào ca?',
    'Tôi còn bao nhiêu mục đang chờ xét duyệt?',
    'Quy định duyệt tăng ca (OT) và làm tròn giờ thế nào?',
    'Lịch làm việc 7 ngày tới của tôi?',
  ],
  admin: [
    'Hôm nay toàn hệ thống có bao nhiêu người chưa check-in?',
    'Toàn hệ thống còn bao nhiêu mục đang chờ xét duyệt?',
    'Quy định duyệt tăng ca (OT) và làm tròn giờ thế nào?',
    'Tôi có phiếu lương cá nhân không?',
  ],
};

function formatAssistantError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.statusCode === 401) {
      return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.';
    }
    if (err.statusCode === 429) {
      if (err.code === 'ASSISTANT_BUSY') {
        return err.message || 'Trợ lý đang xử lý câu hỏi trước của bạn. Vui lòng chờ giây lát.';
      }
      return err.message || 'Bạn đã gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau ít phút.';
    }
    if (err.statusCode === 503) {
      return err.message || 'Trợ lý AI hiện chưa được cấu hình hoặc tạm gián đoạn. Vui lòng thử lại sau.';
    }
    if (err.statusCode === 504) {
      return err.message || 'Trợ lý AI phản hồi quá thời gian cho phép. Vui lòng thử lại.';
    }
    return err.message || 'Không thể xử lý câu hỏi lúc này. Vui lòng thử lại.';
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return 'Không thể kết nối tới Trợ lý SmartFace. Vui lòng kiểm tra mạng và thử lại.';
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || /aborted/i.test(err.message))
  );
}

function createMessageId(prefix: 'u' | 'a' | 'e'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function useAssistantChat(onIdentityReset?: () => void) {
  const { role, currentUser, sessionId } = useAuth();

  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [statusLabel, setStatusLabel] = useState('');

  const activeAbortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<AssistantMessage[]>(messages);
  messagesRef.current = messages;
  const onIdentityResetRef = useRef(onIdentityReset);
  onIdentityResetRef.current = onIdentityReset;

  const identityKey = `${sessionId}:${currentUser?.username ?? ''}:${role}`;
  const suggestions = useMemo(() => ROLE_SUGGESTIONS[role], [role]);

  // Strict in-memory session isolation: abort in-flight request & wipe chat on user/role switch or unmount
  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, []);

  const prevIdentityRef = useRef(identityKey);
  useEffect(() => {
    if (prevIdentityRef.current !== identityKey) {
      prevIdentityRef.current = identityKey;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      setMessages([]);
      setDraft('');
      setIsLoading(false);
      setStreamingText('');
      setStatusLabel('');
      onIdentityResetRef.current?.();
    }
  }, [identityKey]);

  const submitPrompt = useCallback(
    async (rawText: string, retry?: { userMessageId: string; errorMessageId: string }) => {
      const trimmed = rawText.trim();
      if (!trimmed || activeAbortRef.current) return;

      const clampedText = trimmed.slice(0, MAX_INPUT_CHARS);
      const keepMessage = (message: AssistantMessage) =>
        message.id !== retry?.userMessageId && message.id !== retry?.errorMessageId;
      const historyPayload = normalizeOutgoingHistory(messagesRef.current.filter(keepMessage));

      const userMsg: AssistantMessage = {
        id: createMessageId('u'),
        role: 'user',
        text: clampedText,
      };

      setMessages((prev) => [...prev.filter(keepMessage), userMsg]);
      setDraft('');
      setIsLoading(true);
      setStreamingText('');
      setStatusLabel('');

      const controller = new AbortController();
      activeAbortRef.current = controller;

      try {
        const res = await sendAssistantMessage(clampedText, historyPayload, controller.signal, {
          onStatus: (message) => {
            if (!controller.signal.aborted) setStatusLabel(message);
          },
          onDelta: (chunk) => {
            if (!controller.signal.aborted) {
              setStatusLabel('');
              setStreamingText((prev) => prev + chunk);
            }
          },
        });
        if (controller.signal.aborted) return;

        const botMsg: AssistantMessage = {
          id: createMessageId('a'),
          role: 'assistant',
          text: res.reply,
          listContext: res.listContext,
          excludeFromHistory: res.excludeFromHistory === true,
          context: Array.isArray(res.context) ? res.context : [],
          citations: Array.isArray(res.citations) ? res.citations : [],
        };
        setStreamingText('');
        setStatusLabel('');
        setMessages((prev) => [...prev, botMsg]);
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) return;

        const errMsg: AssistantMessage = {
          id: createMessageId('e'),
          role: 'assistant',
          text: formatAssistantError(err),
          isError: true,
          failedTurn: { userMessageId: userMsg.id, prompt: clampedText },
        };
        setMessages((prev) => [...prev, errMsg]);
      } finally {
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
          setIsLoading(false);
          setStreamingText('');
          setStatusLabel('');
        }
      }
    },
    [],
  );

  function stop() {
    const controller = activeAbortRef.current;
    if (!controller) return;
    activeAbortRef.current = null;
    controller.abort();
    setMessages(previous => {
      const messages = previous.map((message, index) =>
        index === previous.length - 1 && message.role === 'user' ? { ...message, excludeFromHistory: true } : message,
      );
      if (streamingText) messages.push({
        id: createMessageId('a'),
        role: 'assistant',
        text: streamingText,
        excludeFromHistory: true,
        stopped: true,
      });
      return messages;
    });
    setIsLoading(false);
    setStreamingText('');
    setStatusLabel('Đã dừng phản hồi');
  }

  function reset() {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    messagesRef.current = [];
    setMessages([]);
    setDraft('');
    setIsLoading(false);
    setStreamingText('');
    setStatusLabel('');
  }

  return {
    stop,
    reset,
    role,
    suggestions,
    messages,
    draft,
    setDraft,
    isLoading,
    streamingText,
    statusLabel,
    submitPrompt,
  };
}
