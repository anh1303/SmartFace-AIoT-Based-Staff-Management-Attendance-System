// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const authState = {
  role: 'employee' as 'employee' | 'manager' | 'admin',
  sessionId: 1,
  currentUser: { username: 'NV-002', employee_id: 'NV-002', full_name: 'Lê Thu Trang', role: 'employee' } as
    { username: string; employee_id: string; full_name: string; role: string } | null,
};

const sendMock = vi.fn();

vi.mock('@/features/auth', () => ({
  useAuth: () => authState,
}));

vi.mock('../api/assistantApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/assistantApi')>();
  return {
    ...actual,
    sendAssistantMessage: (...args: unknown[]) => sendMock(...args),
  };
});

import { AssistantWidget } from '../components/AssistantWidget';
import { ApiError } from '../../../api/client';

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('AssistantWidget v1.1', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    sendMock.mockReset();
    authState.role = 'employee';
    authState.sessionId = 1;
    authState.currentUser = { username: 'NV-002', employee_id: 'NV-002', full_name: 'Lê Thu Trang', role: 'employee' };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('shows employee suggestion chips, sends message, and renders policy link in new tab to preserve RAM chat', async () => {
    sendMock.mockResolvedValueOnce({
      reply: 'Theo Điều 03, bạn cần làm tối thiểu 2/3 ca.',
      citations: [
        {
          id: 'policy:dieu-3',
          kind: 'policy',
          label: 'Điều 03 · Công thường và điều kiện 2/3 ca',
          targetPath: '/policies#dieu-3',
          version: '2026-10-29-v6',
        },
      ],
      toolsUsed: ['search_company_policy'],
      model: 'gemini-3.5-flash-lite',
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AssistantWidget />
        </MemoryRouter>,
      );
    });

    const openBtn = container.querySelector('button[aria-label*="Trợ lý SmartFace"]') as HTMLButtonElement;
    expect(openBtn).toBeTruthy();

    await act(async () => {
      openBtn.click();
    });

    // Verify drawer uses role="complementary" and NEVER role="dialog" (print safety)
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('[role="complementary"]')).toBeTruthy();

    const chip = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tháng này tôi đi muộn'),
    )!;
    expect(chip).toBeTruthy();

    await act(async () => {
      chip.click();
    });
    await flush();

    expect(container.textContent).toContain('Theo Điều 03');
    const policyLink = container.querySelector('a[href="/policies#dieu-3"]') as HTMLAnchorElement;
    expect(policyLink).toBeTruthy();
    expect(policyLink.getAttribute('target')).toBe('_blank');
    expect(policyLink.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('aborts in-flight request and wipes conversation when user/role changes (Zero Leak on account switch)', async () => {
    let capturedSignal: AbortSignal | undefined;
    sendMock.mockImplementationOnce((_msg: string, _hist: unknown, signal?: AbortSignal) => {
      capturedSignal = signal;
      return new Promise(() => {}); // stays pending
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AssistantWidget />
        </MemoryRouter>,
      );
    });

    const openBtn = container.querySelector('button[aria-label*="Trợ lý SmartFace"]') as HTMLButtonElement;
    await act(async () => {
      openBtn.click();
    });

    const chip = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tháng này tôi đi muộn'),
    )!;
    await act(async () => {
      chip.click();
    });

    expect(capturedSignal?.aborted).toBe(false);
    expect(container.textContent).toContain('Tháng này tôi đi muộn');

    // Switch account / role while request is still in-flight
    authState.role = 'manager';
    authState.sessionId = 2;
    authState.currentUser = { username: 'NV-001', employee_id: 'NV-001', full_name: 'Trần Thị Mai', role: 'manager' };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AssistantWidget />
        </MemoryRouter>,
      );
    });
    await flush();

    expect(capturedSignal?.aborted).toBe(true);
    // Re-open under Manager and verify previous Employee question is completely wiped
    const reopenedBtn = container.querySelector('button[aria-label*="Trợ lý SmartFace"]') as HTMLButtonElement;
    if (reopenedBtn) {
      await act(async () => {
        reopenedBtn.click();
      });
    }
    expect(container.textContent).toContain('Hôm nay còn ai chưa check-in');
    expect(localStorage.getItem('smartface_assistant_history')).toBeNull();
  });
});

function CurrentLocation() {
  const { pathname, search } = useLocation();
  return <output data-location data-search={search}>{pathname}</output>;
}

describe('AssistantWidget keyboard, session and citation regressions', () => {
  let container: HTMLDivElement;
  let root: Root;
  const trigger = () => container.querySelector<HTMLButtonElement>('.sf-assistant-trigger')!;
  const textarea = () => container.querySelector<HTMLTextAreaElement>('textarea')!;
  const button = (label: string) => Array.from(container.querySelectorAll('button'))
    .find((candidate) => candidate.textContent?.includes(label))!;

  const render = () => act(async () => {
    root.render(<MemoryRouter><AssistantWidget /><CurrentLocation /></MemoryRouter>);
  });
  const click = (element: HTMLElement) => act(async () => { element.click(); });

  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea(), value);
    textarea().dispatchEvent(new Event('input', { bubbles: true }));
  });

  const key = (element: EventTarget, name: string, options: KeyboardEventInit = {}) => act(async () => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options }));
  });

  beforeEach(() => {
    authState.role = 'employee';
    authState.sessionId = 1;
    authState.currentUser = { username: 'NV-002', employee_id: 'NV-002', full_name: 'Nhân viên thử nghiệm', role: 'employee' };
    sendMock.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
  });

  it.each([
    ['employee', 'Tháng này tôi đi muộn'],
    ['manager', 'Hôm nay còn ai chưa check-in'],
    ['admin', 'Hôm nay toàn hệ thống'],
  ] as const)('shows role-specific suggestions for %s', async (role, suggestion) => {
    authState.role = role;
    await render();
    await click(trigger());
    expect(button(suggestion)).toBeTruthy();
  });

  it('ignores Shift+Enter and IME Enter, then sends on Enter and restores focus on Escape', async () => {
    sendMock.mockResolvedValue({ reply: 'Kết quả', citations: [], toolsUsed: [] });
    await render();
    await click(trigger());
    expect(document.activeElement).toBe(textarea());
    await type('Lịch làm việc');
    await key(textarea(), 'Enter', { shiftKey: true });
    await key(textarea(), 'Enter', { isComposing: true });
    expect(sendMock).not.toHaveBeenCalled();
    await key(textarea(), 'Enter');
    expect(sendMock).toHaveBeenCalledWith(
      'Lịch làm việc',
      [],
      expect.any(AbortSignal),
      expect.objectContaining({ onStatus: expect.any(Function), onDelta: expect.any(Function) }),
    );
    await key(document, 'Escape');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(document.activeElement).toBe(trigger());
  });

  it('renders live streaming status and delta text before final response resolves', async () => {
    let resolveTurn!: (value: unknown) => void;
    let streamCbs: { onStatus?: (m: string) => void; onDelta?: (t: string) => void } | undefined;
    sendMock.mockImplementation((_m: string, _h: unknown, _s: AbortSignal, cbs?: typeof streamCbs) => {
      streamCbs = cbs;
      return new Promise((resolve) => {
        resolveTurn = resolve;
      });
    });

    await render();
    await click(trigger());
    await type('Quy định tăng ca?');
    await key(textarea(), 'Enter');

    await act(async () => {
      streamCbs?.onStatus?.('Đang tra cứu nội quy công ty...');
    });
    expect(container.textContent).toContain('Đang tra cứu nội quy công ty...');

    await act(async () => {
      streamCbs?.onDelta?.('Tăng ca cần ');
      streamCbs?.onDelta?.('quản lý duyệt.');
    });
    expect(container.textContent).toContain('Tăng ca cần quản lý duyệt.');

    await act(async () => {
      resolveTurn({ reply: 'Tăng ca cần quản lý duyệt.', citations: [], toolsUsed: ['search_company_policy'], model: 'gemini' });
    });
    await flush();
    expect(container.textContent).toContain('Tăng ca cần quản lý duyệt.');
    expect(container.textContent).toContain('Trợ lý AI có thể sai sót · Vui lòng đối chiếu nguồn');
  });

  it('prevents duplicate submits in the same render and announces loading', async () => {
    sendMock.mockReturnValue(new Promise(() => undefined));
    await render();
    await click(trigger());
    await type('Lịch ca');
    const form = container.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(textarea().disabled).toBe(true);
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain('Đang tra cứu');
  });

  it.each([
    new Error('Lỗi mạng thử nghiệm'), new ApiError('Hết hạn mức', 429), new ApiError('Tạm gián đoạn', 503),
  ])('can retry the original question after %s', async (error) => {
    sendMock.mockRejectedValueOnce(error).mockResolvedValueOnce({ reply: 'Kết quả', citations: [], toolsUsed: [] });
    await render();
    await click(trigger());
    await type('Câu hỏi cần gửi lại');
    await key(textarea(), 'Enter');
    expect(container.textContent).toContain(error.message);
    await click(button('Thử lại'));
    expect(sendMock.mock.calls.map(([message]) => message)).toEqual(['Câu hỏi cần gửi lại', 'Câu hỏi cần gửi lại']);
    expect(sendMock.mock.calls[1][1]).toEqual([]);
    expect(container.querySelectorAll('.sf-assistant-msg--user')).toHaveLength(1);
    expect(container.textContent).toContain('Kết quả');
    expect(container.textContent).not.toContain(error.message);
  });

  it.each(['account', 'role', 'logout'])('ignores late responses after a change of %s', async (change) => {
    let finish!: (result: unknown) => void;
    sendMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await render();
    await click(trigger());
    await type('SENTINEL_OLD_QUESTION');
    await key(textarea(), 'Enter');
    const signal = sendMock.mock.calls[0][2] as AbortSignal;
    if (change === 'account') authState.currentUser = { ...authState.currentUser!, username: 'NV-004' };
    if (change === 'role') authState.role = 'manager';
    if (change === 'logout') {
      authState.sessionId++;
      authState.currentUser = null;
    }
    await render();
    expect(signal.aborted).toBe(true);
    await act(async () => { finish({ reply: 'SENTINEL_OLD_ANSWER', citations: [], toolsUsed: [] }); });
    await click(trigger());
    expect(container.textContent).not.toContain('SENTINEL_OLD_QUESTION');
    expect(container.textContent).not.toContain('SENTINEL_OLD_ANSWER');
  });

  it('sends a normalized long reply in the next turn', async () => {
    const longReply = 'Công thường và giờ phạt. '.repeat(100);
    sendMock.mockResolvedValueOnce({ reply: longReply, citations: [], toolsUsed: [] })
      .mockResolvedValueOnce({ reply: 'Kết quả tiếp theo', citations: [], toolsUsed: [] });
    await render();
    await click(trigger());
    await type('Chi tiết công tháng này');
    await key(textarea(), 'Enter');
    expect(container.querySelector('.sf-assistant-markdown')?.textContent).toBe(longReply.trimEnd());
    await type('Giải thích tiếp');
    await key(textarea(), 'Enter');
    expect(sendMock.mock.calls[1][1]).toEqual([
      { role: 'user', text: 'Chi tiết công tháng này' },
      { role: 'assistant', text: longReply.slice(0, 1199) + '…' },
    ]);
    expect(container.textContent).toContain('Kết quả tiếp theo');
  });

  it('renders Gemini emphasis, lists, and tables as readable markup', async () => {
    const reply = [
      'Dựa trên dữ liệu chấm công hôm nay:',
      '',
      '* **Số người đã quá giờ vào ca mà chưa check-in:** **1** nhân viên (Mã: `NV-009`).',
      '* **Số người chưa đến giờ vào ca:** **0** nhân viên.',
      '',
      '| Phạm vi | Số người |',
      '| --- | ---: |',
      '| Toàn công ty | 1 |',
      '',
      '[Liên kết ngoài](https://example.test) ![Ảnh](https://example.test/pixel.png)',
    ].join('\n');
    sendMock.mockResolvedValue({ reply, citations: [], toolsUsed: [] });
    await render();
    await click(trigger());
    await type('**Tổng quan chấm công**');
    await key(textarea(), 'Enter');

    const answer = container.querySelector('.sf-assistant-msg--assistant .sf-assistant-text')!;
    const items = answer.querySelectorAll('ul > li');
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('strong')?.textContent).toBe('Số người đã quá giờ vào ca mà chưa check-in:');
    expect(items[0].querySelector('code')?.textContent).toBe('NV-009');
    expect(answer.querySelector('tbody td')?.textContent).toBe('Toàn công ty');
    expect(answer.textContent).toContain('Liên kết ngoài');
    expect(answer.querySelector('a, img')).toBeNull();
    expect(answer.textContent).not.toContain('**');
    expect(container.querySelector('.sf-assistant-msg--user')?.textContent).toBe('**Tổng quan chấm công**');
  });

  it('shows the server-provided time and scope before the answer and its evidence after it', async () => {
    sendMock.mockResolvedValue({
      reply: 'Có **2 nhân viên** đang làm việc.',
      context: [{ time: '10:24, 15/12/2026', scope: 'Phòng ban: Kỹ thuật' }],
      citations: [{ id: 'dashboard', kind: 'dashboard', label: 'Tổng quan chấm công hôm nay', targetPath: '/app/manager/dashboard' }],
      toolsUsed: ['get_today_attendance_overview'],
    });
    authState.role = 'manager';
    await render();
    await click(trigger());
    await type('Hiện tại có bao nhiêu người đang làm việc?');
    await key(textarea(), 'Enter');
    const bubble = container.querySelector('.sf-assistant-msg--assistant .sf-assistant-bubble')!;
    expect(Array.from(bubble.children, (element) => element.className)).toEqual([
      'sf-assistant-context',
      'sf-assistant-text sf-assistant-markdown',
      'sf-assistant-citations',
    ]);
    expect(bubble.querySelector('.sf-assistant-context')?.textContent).toBe('10:24, 15/12/2026Phòng ban: Kỹ thuật');
    expect(bubble.querySelector('strong')?.textContent).toBe('2 nhân viên');
    expect(bubble.querySelector('.sf-assistant-citations button')?.textContent).toContain('Tổng quan chấm công hôm nay');
  });

  it.each(['employee', 'manager'] as const)('navigates to the %s attendance page and renders unsafe paths as text', async (role) => {
    authState.role = role;
    const target = '/app/' + role + '/attendance';
    const paths = [target, 'javascript:alert(1)', 'https://evil.test/phish', '//evil.test'];
    sendMock.mockResolvedValue({
      reply: 'Kết quả',
      citations: paths.map((targetPath, i) => ({ id: String(i), label: 'Nguồn ' + i, targetPath, kind: 'attendance' })),
      toolsUsed: [],
    });
    await render();
    await click(trigger());
    await type('Tra cứu chấm công');
    await key(textarea(), 'Enter');
    await click(button('Nguồn 0'));
    expect(container.querySelector('[data-location]')?.textContent).toBe(target);
    expect(container.textContent).toContain('Kết quả');
    expect(container.querySelectorAll('.sf-assistant-citation--static')).toHaveLength(3);
    expect(container.querySelector('.sf-assistant-citations a')).toBeNull();
    expect(container.querySelectorAll('.sf-assistant-citations button')).toHaveLength(1);
  });

  it.each([
    ['/app/manager/employees?search=Nguy%E1%BB%85n%20V%C4%83n%20A', '/app/manager/employees', '?search=Nguy%E1%BB%85n%20V%C4%83n%20A'],
    ['/app/manager/employees?status=ACTIVE', '/app/manager/employees', '?status=ACTIVE'],
    ['/app/manager/payroll?period=2026-11', '/app/manager/payroll', '?period=2026-11'],
    ['/app/manager/reports', '/app/manager/reports', ''],
    ['/app/manager/reports?period=2026-11', '/app/manager/reports', '?period=2026-11'],
    ['/app/manager/employees/46777777-7777-4777-8777-777777777777?tab=payroll&period=2026-11', '/app/manager/employees/46777777-7777-4777-8777-777777777777', '?tab=payroll&period=2026-11'],
    ['/app/manager/devices', '/app/manager/devices', ''],
  ])('opens the exact screen or filter for %s', async (targetPath, pathname, search) => {
    authState.role = 'admin';
    sendMock.mockResolvedValue({
      reply: 'Xem thông tin ở màn hình tương ứng.',
      citations: [
        { id: 'route', label: 'Mở màn hình', targetPath, kind: 'navigation' },
        { id: 'unsafe', label: 'Liên kết lạ', kind: 'navigation', targetPath: '/app/manager/employees?redirect=https://evil.test' },
      ],
      toolsUsed: [],
    });
    await render();
    await click(trigger());
    await type('Tìm thông tin');
    await key(textarea(), 'Enter');
    expect(container.querySelectorAll('.sf-assistant-citations button')).toHaveLength(1);
    await click(button('Mở màn hình'));
    const location = container.querySelector('[data-location]');
    expect(location?.textContent).toBe(pathname);
    expect(location?.getAttribute('data-search')).toBe(search);
    expect(container.textContent).toContain('Xem thông tin ở màn hình tương ứng.');
  });

  it('hides the assistant root in print media', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../../../index.css'), 'utf8');
    expect(css).toMatch(/@media\s+print\s*\{[^{}]*\.sf-assistant-root\s*\{\s*display\s*:\s*none\s*!important/);
  });
});
