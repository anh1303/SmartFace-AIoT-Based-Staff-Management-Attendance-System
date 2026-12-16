import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicGuard } from './PublicGuard';

const authMock = {
  currentUser: { role: 'manager' } as { role: string } | null,
  isInitializing: false,
};

vi.mock('@/features/auth', () => ({
  useAuth: () => authMock,
}));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ state: { from: { pathname: '/app/manager/employees' } } }),
  Navigate: ({ to }: { to: string }) => <span>{to}</span>,
  Outlet: () => null,
}));

describe('PublicGuard', () => {
  beforeEach(() => {
    authMock.currentUser = { role: 'manager' };
    authMock.isInitializing = false;
  });

  it('opens the dashboard even when login has a previous destination', () => {
    expect(renderToString(<PublicGuard />)).toContain('/app/manager/dashboard');
  });

  it('renders public guest content immediately while background session check is initializing', () => {
    authMock.currentUser = null;
    authMock.isInitializing = true;

    const html = renderToString(
      <PublicGuard>
        <main>Đăng nhập SmartFace</main>
      </PublicGuard>
    );

    expect(html).toContain('Đăng nhập SmartFace');
    expect(html).not.toContain('Đang kiểm tra trạng thái đăng nhập');
  });
});
