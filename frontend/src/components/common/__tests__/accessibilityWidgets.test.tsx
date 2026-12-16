// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeBadge } from '@/components/common/data-display/Table';
import { DashboardAlertsCard } from '@/features/dashboard/components/DashboardAlertsCard';
import { ToastContainer } from '@/components/common/feedback/Toast';
import { ToastProvider, useToast } from '@/context/ToastContext';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('WCAG 2.2 AA semantic interactive controls', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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

  it('renders CodeBadge as a native button when clickable and a span when static', async () => {
    const onClick = vi.fn();
    await act(async () => {
      root.render(
        <div>
          <CodeBadge code="NV-001" onClick={onClick} />
          <CodeBadge code="NV-002" />
        </div>
      );
    });

    const btn = container.querySelector('button');
    expect(btn).not.toBeNull();
    expect(btn?.getAttribute('type')).toBe('button');
    expect(btn?.textContent).toBe('NV-001');

    await act(async () => {
      btn?.click();
    });
    expect(onClick).toHaveBeenCalledTimes(1);

    const staticSpan = container.querySelector('span');
    expect(staticSpan?.textContent).toBe('NV-002');
  });

  it('renders DashboardAlertsCard actions as keyboard-accessible native buttons', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <DashboardAlertsCard
            alerts={{
              overdueEmployees: ['NV-001', 'NV-002'],
              upcomingShiftNotice: { name: 'Ca sáng', time: '08:00', minutesLeft: 15 },
            }}
          />
        </MemoryRouter>
      );
    });

    const buttons = container.querySelectorAll('button[type="button"]');
    expect(buttons.length).toBe(2);
    expect(buttons[0].textContent).toContain('2 nhân viên chưa check-in');
    expect(buttons[1].textContent).toContain('Ca sáng sắp bắt đầu');
  });

  it('renders ToastContainer without nested interactive controls inside clickable article', async () => {
    const TriggerToast: React.FC = () => {
      const { showToast } = useToast();
      React.useEffect(() => {
        showToast('Nội dung thông báo', 'info', 'Tiêu đề thông báo');
      }, [showToast]);
      return null;
    };

    const onOpenNotifications = vi.fn();
    await act(async () => {
      root.render(
        <ToastProvider>
          <TriggerToast />
          <ToastContainer onOpenNotifications={onOpenNotifications} />
        </ToastProvider>
      );
    });

    const article = document.body.querySelector('[data-toast-layer] article');
    expect(article).not.toBeNull();
    expect(article?.textContent).toContain('Tiêu đề thông báo');
    expect(article?.textContent).toContain('Nội dung thông báo');
    // Clicking the non-interactive article container itself should not trigger notification open;
    // only the dedicated action button should.
    const buttons = article!.querySelectorAll('button[type="button"]');
    expect(buttons.length).toBe(2);
    expect(buttons[0].getAttribute('aria-label')).toContain('Mở thông báo');
    expect(buttons[1].getAttribute('aria-label')).toBe('Đóng thông báo');

    await act(async () => {
      (buttons[0] as HTMLButtonElement).click();
    });
    expect(onOpenNotifications).toHaveBeenCalledTimes(1);
  });
});
