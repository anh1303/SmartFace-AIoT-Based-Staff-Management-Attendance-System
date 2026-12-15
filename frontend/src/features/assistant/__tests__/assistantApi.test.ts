import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeOutgoingHistory, sendAssistantMessage } from '../api/assistantApi';
import type { AssistantMessage } from '../types';

const post = vi.hoisted(() => vi.fn());
vi.mock('../../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/client')>();
  return {
    ...actual,
    api: { post },
  };
});

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

describe('assistant API', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    post.mockReset();
  });

  it('forwards list context while omitting the employee rows from outgoing history', () => {
    const listContext = { kind: 'payroll' as const, from: '2026-11-01', to: '2026-11-30', page: 1, self: false };
    expect(normalizeOutgoingHistory([{
      id: 'table', role: 'assistant', text: '| NV-001 | 6.000.000 |', listContext,
    }])).toEqual([{ role: 'assistant', text: 'Đã hiển thị danh sách trong phạm vi quyền.', listContext }]);
  });
  it('keeps six recent usable messages, trimming and limiting each role', () => {
    const messages: AssistantMessage[] = [
      ...Array.from({ length: 6 }, (_, i): AssistantMessage => ({ id: String(i), role: 'user', text: String(i) })),
      { id: 'user-long', role: 'user', text: 'u'.repeat(501) },
      { id: 'assistant-long', role: 'assistant', text: 'a'.repeat(1300) },
      { id: 'blank', role: 'user', text: '  ' },
      { id: 'error', role: 'assistant', text: 'Network error', isError: true },
      { id: 'private-contact', role: 'assistant', text: 'Email: employee@example.invalid', excludeFromHistory: true },
    ];
    const history = normalizeOutgoingHistory(messages);
    expect(history.slice(0, 4).map(({ text }) => text)).toEqual(['2', '3', '4', '5']);
    expect(history[4]).toEqual({ role: 'user', text: 'u'.repeat(499) + '…' });
    expect(history[5]).toEqual({ role: 'assistant', text: 'a'.repeat(1199) + '…' });
    expect(history).toHaveLength(6);
  });

  it('unwraps the data envelope and forwards the caller signal', async () => {
    const payload = { reply: 'Kết quả', citations: [], toolsUsed: [], model: 'test' };
    post.mockResolvedValue({ success: true, data: payload });
    const signal = new AbortController().signal;
    const history = [{ role: 'user' as const, text: 'Lịch ca?' }];
    await expect(sendAssistantMessage('Ngày hôm nay?', history, signal)).resolves.toBe(payload);
    expect(post).toHaveBeenCalledWith('/api/assistant/chat', { message: 'Ngày hôm nay?', history }, { signal });
  });

  it('streams status, delta chunks, and final done payload over SSE', async () => {
    const donePayload = { reply: 'Xin chào bạn!', citations: [], toolsUsed: [], model: 'gemini' };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeSseResponse([
        `event: status\ndata: ${JSON.stringify({ type: 'status', message: 'Đang tra cứu dữ liệu...' })}\n\n`,
        `event: delta\ndata: ${JSON.stringify({ type: 'delta', text: 'Xin chào ' })}\n\n`,
        `event: delta\ndata: ${JSON.stringify({ type: 'delta', text: 'bạn!' })}\n\n`,
        `event: done\ndata: ${JSON.stringify({ type: 'done', data: donePayload })}\n\n`,
      ]),
    );
    const statuses: string[] = [];
    const deltas: string[] = [];

    const result = await sendAssistantMessage('Chào', [], undefined, {
      onStatus: (m) => statuses.push(m),
      onDelta: (t) => deltas.push(t),
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(['Đang tra cứu dữ liệu...']);
    expect(deltas).toEqual(['Xin chào ', 'bạn!']);
    expect(result).toEqual(donePayload);
  });

  it('falls back to JSON POST /api/assistant/chat if /stream returns 404', async () => {
    const payload = { reply: 'Fallback', citations: [], toolsUsed: [], model: 'test' };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Not Found', { status: 404 }));
    post.mockResolvedValue({ success: true, data: payload });

    await expect(
      sendAssistantMessage('Test', [], undefined, { onDelta: () => {} }),
    ).resolves.toEqual(payload);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('throws ApiError when SSE emits an error event', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeSseResponse([
        `event: error\ndata: ${JSON.stringify({ type: 'error', statusCode: 504, code: 'ASSISTANT_TIMEOUT', message: 'Quá thời gian' })}\n\n`,
      ]),
    );

    await expect(
      sendAssistantMessage('Test', [], undefined, { onDelta: () => {} }),
    ).rejects.toMatchObject({ statusCode: 504, code: 'ASSISTANT_TIMEOUT', message: 'Quá thời gian' });
  });
});
