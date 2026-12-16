import { useToast } from '@/context/ToastContext';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ScanFace,
  X,
  Send,
  Copy,
  Plus,
  Square,
  RotateCcw,
  ExternalLink,
  ArrowUpRight,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { MAX_INPUT_CHARS, useAssistantChat } from '../hooks/useAssistantChat';
import type { AssistantCitation } from '../types';

const POLICY_PATH_RE = /^\/policies(#dieu-(?:[1-9]|10))?$/;
const APP_PATH_RE = /^\/app\/(employee|manager)\/[a-z-]+$/;
const PAYROLL_PATH_RE = /^\/app\/(employee|manager)\/payroll\?period=\d{4}-(?:0[1-9]|1[0-2])$/;
const ATTENDANCE_PATH_RE = /^\/app\/(employee|manager)\/attendance\?date=\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const REPORT_PATH_RE = /^\/app\/manager\/reports\?period=\d{4}-(?:0[1-9]|1[0-2])$/;
const EMPLOYEE_DETAIL_PATH_RE = /^\/app\/manager\/employees\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}(?:\?tab=(?:attendance|schedule|payroll(?:&period=\d{4}-(?:0[1-9]|1[0-2]))?))?$/i;
const EMPLOYEE_LIST_PATH_RE = /^\/app\/manager\/employees\?(?:status=ACTIVE(?:&scope=managed)?|search=[A-Za-z0-9%._~-]+)$/;

function isAllowedPolicyPath(path: string): boolean {
  return POLICY_PATH_RE.test(path);
}

function isAllowedAppPath(path: string): boolean {
  return path === '/app/account/profile' || APP_PATH_RE.test(path) ||
    PAYROLL_PATH_RE.test(path) || ATTENDANCE_PATH_RE.test(path) || REPORT_PATH_RE.test(path) ||
    EMPLOYEE_DETAIL_PATH_RE.test(path) || EMPLOYEE_LIST_PATH_RE.test(path);
}

const MARKDOWN_COMPONENTS = {
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="sf-assistant-table">
      <table>{children}</table>
    </div>
  ),
};

function renderAssistantMarkdown(text: string) {
  return (
    <div className="sf-assistant-text sf-assistant-markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['a', 'img', 'input']}
        unwrapDisallowed
        components={MARKDOWN_COMPONENTS}
      >
        {text}
      </Markdown>
    </div>
  );
}

export const AssistantWidget: React.FC = () => {
  const toast = useToast(true);
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);

  const handleIdentityReset = useCallback(() => setIsOpen(false), []);
  const {
    role,
    suggestions,
    messages,
    draft,
    setDraft,
    isLoading,
    streamingText,
    statusLabel,
    submitPrompt,
    stop,
    reset,
  } = useAssistantChat(handleIdentityReset);

  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);

  const closeDrawer = useCallback(() => {
    setIsOpen(false);
    window.setTimeout(() => {
      triggerBtnRef.current?.focus();
    }, 0);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDrawer();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, closeDrawer]);

  useEffect(() => {
    if (isOpen) {
      textareaRef.current?.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    const body = bodyRef.current;
    if (body && followLatest.current) body.scrollTop = body.scrollHeight;
  }, [isOpen, messages, isLoading, streamingText, statusLabel]);

  async function copyReply(reply: string) {
    try {
      await navigator.clipboard.writeText(reply);
      toast?.showToast('Đã sao chép câu trả lời.', 'success');
    } catch {
      toast?.showToast('Hãy chọn và sao chép văn bản trực tiếp.', 'error', 'Không thể sao chép');
    }
  }

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submitPrompt(draft);
    }
  };

  const renderCitation = (citation: AssistantCitation) => {
    if (isAllowedPolicyPath(citation.targetPath)) {
      return (
        <a
          key={citation.id}
          href={citation.targetPath}
          target="_blank"
          rel="noopener noreferrer"
          className="sf-assistant-citation"
        >
          <span>{citation.label}</span>
          <ExternalLink size={12} aria-hidden="true" />
        </a>
      );
    }
    if (isAllowedAppPath(citation.targetPath)) {
      return (
        <button
          key={citation.id}
          type="button"
          className="sf-assistant-citation"
          onClick={() => navigate(citation.targetPath)}
        >
          <span>{citation.label}</span>
          <ArrowUpRight size={12} aria-hidden="true" />
        </button>
      );
    }
    return (
      <span key={citation.id} className="sf-assistant-citation sf-assistant-citation--static">
        {citation.label}
      </span>
    );
  };

  return (
    <div className="sf-assistant-root">
      {!isOpen && (
        <button
          ref={triggerBtnRef}
          type="button"
          className="sf-assistant-trigger"
          aria-label="Mở Trợ lý SmartFace"
          aria-expanded={false}
          onClick={() => { followLatest.current = true; setIsOpen(true); }}
        >
          <ScanFace size={24} aria-hidden="true" />
        </button>
      )}

      {isOpen && (
        <aside
          role="complementary"
          aria-label="Trợ lý SmartFace"
          className="sf-assistant-drawer"
        >
          <header className="sf-assistant-header">
            <div className="sf-assistant-title-wrap">
              <div className="sf-assistant-icon">
                <ScanFace size={18} aria-hidden="true" />
              </div>
              <div>
                <h2 className="sf-assistant-title">Trợ lý SmartFace</h2>
                <p className="sf-assistant-subtitle">
                  <ShieldCheck size={12} aria-hidden="true" />
                  <span>Chỉ đọc · Dữ liệu theo quyền ({role.toUpperCase()})</span>
                </p>
              </div>
            </div>
            <div className="sf-assistant-header-actions">
              <button type="button" className="sf-assistant-icon-btn" disabled={!messages.length && !draft} aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới" onClick={() => { followLatest.current = true; reset(); textareaRef.current?.focus(); }}>
                <Plus size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="sf-assistant-icon-btn"
                aria-label="Đóng Trợ lý SmartFace"
                title="Đóng (Esc)"
                onClick={closeDrawer}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="sf-assistant-body" ref={bodyRef} onScroll={event => {
            const body = event.currentTarget;
            followLatest.current = body.scrollHeight - body.scrollTop - body.clientHeight < 48;
          }}>
            {messages.length === 0 ? (
              <div className="sf-assistant-empty">
                <p className="sf-assistant-welcome">
                  Xin chào! Tôi hỗ trợ tra cứu chính sách công ty và giải thích số liệu lịch ca, chấm công, phiếu lương trong phạm vi quyền của bạn.
                </p>
                <p className="sf-assistant-chips-label">Gợi ý nhanh:</p>
                <div className="sf-assistant-chips">
                  {suggestions.map((text) => (
                    <button
                      key={text}
                      type="button"
                      className="sf-assistant-chip"
                      disabled={isLoading}
                      onClick={() => void submitPrompt(text)}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="sf-assistant-messages">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`sf-assistant-msg sf-assistant-msg--${msg.role}${msg.isError ? ' sf-assistant-msg--error' : ''}`}
                  >
                    {msg.role === 'assistant' && (
                      <div className="sf-assistant-msg-avatar" aria-hidden="true">
                        <ScanFace size={15} />
                      </div>
                    )}
                    <div className="sf-assistant-bubble">
                      {msg.isError && (
                        <div className="sf-assistant-error-head">
                          <AlertCircle size={14} aria-hidden="true" />
                          <span>Không thể hoàn tất yêu cầu</span>
                        </div>
                      )}
                      {msg.context?.map(({ time, scope }) => (
                        <div key={JSON.stringify([time, scope])} className="sf-assistant-context">
                          {time && <span>{time}</span>}
                          <span>{scope}</span>
                        </div>
                      ))}
                      {msg.role === 'assistant' && !msg.isError ? (
                        renderAssistantMarkdown(msg.text)
                      ) : (
                        <div className="sf-assistant-text">{msg.text}</div>
                      )}
                      {msg.stopped && <p className="sf-secondary">Phản hồi đã dừng</p>}
                      {msg.failedTurn && (
                        <button
                          type="button"
                          className="sf-assistant-retry-btn"
                          disabled={isLoading}
                          onClick={() => {
                            if (!msg.failedTurn) return;
                            void submitPrompt(msg.failedTurn.prompt, {
                              userMessageId: msg.failedTurn.userMessageId,
                              errorMessageId: msg.id,
                            });
                          }}
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          <span>Thử lại</span>
                        </button>
                      )}
                      {!msg.isError && msg.citations && msg.citations.length > 0 && (
                        <div className="sf-assistant-citations" aria-label={
                          msg.citations.every(citation => citation.kind === 'navigation') ? 'Mở màn hình tra cứu' : 'Nguồn tham chiếu'
                        }>
                          {msg.citations.map(renderCitation)}
                        </div>
                      )}
                      {msg.role === 'assistant' && !msg.isError && <button type="button" className="sf-assistant-retry-btn min-h-8" onClick={() => void copyReply(msg.text)}><Copy size={14} aria-hidden="true" /> Sao chép</button>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="sf-assistant-status">
              <p role="status" aria-live="polite" className="sr-only">{statusLabel || (isLoading ? 'Đang tra cứu' : '')}</p>
              {isLoading ? (
                <div className="sf-assistant-msg sf-assistant-msg--assistant">
                  <div className="sf-assistant-msg-avatar" aria-hidden="true">
                    <ScanFace size={15} />
                  </div>
                  <div className="sf-assistant-bubble">
                    {streamingText ? (
                      renderAssistantMarkdown(streamingText)
                    ) : (
                      <>
                        {statusLabel && (
                          <div className="sf-assistant-text" style={{ marginBottom: 4, fontSize: 12, opacity: 0.8 }}>
                            {statusLabel}
                          </div>
                        )}
                        <span className="sf-assistant-typing" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                ''
              )}
            </div>
          </div>

          <form
            className="sf-assistant-footer"
            onSubmit={(e) => {
              e.preventDefault();
              void submitPrompt(draft);
            }}
          >
            <div className="sf-assistant-input-wrap">
              <textarea
                ref={textareaRef}
                className="sf-assistant-textarea"
                rows={1}
                maxLength={MAX_INPUT_CHARS}
                value={draft}
                disabled={isLoading}
                placeholder="Hãy hỏi điều bạn muốn hỏi Trợ lý SmartFace..."
                aria-label="Nhập câu hỏi cho Trợ lý SmartFace"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
              />
              {isLoading ? <button type="button" className="sf-assistant-send-btn" aria-label="Dừng phản hồi" onClick={() => { stop(); requestAnimationFrame(() => textareaRef.current?.focus()); }}><Square size={16} aria-hidden="true" /></button> : <button
                type="submit"
                className="sf-assistant-send-btn"
                aria-label="Gửi câu hỏi"
                disabled={isLoading || draft.trim().length === 0}
              >
                <Send size={16} aria-hidden="true" />
              </button>}
            </div>
            <div className="sf-assistant-meta-row">
              <span>Trợ lý AI có thể sai sót · Vui lòng đối chiếu nguồn</span>
              <span>
                {draft.length}/{MAX_INPUT_CHARS}
              </span>
            </div>
          </form>
        </aside>
      )}
    </div>
  );
};
