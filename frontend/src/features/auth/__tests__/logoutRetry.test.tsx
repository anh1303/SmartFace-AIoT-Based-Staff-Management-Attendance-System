// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { ToastProvider } from '@/context/ToastContext';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const logoutApiMock = vi.fn();
const meApiMock = vi.fn();

vi.mock('../api/authApi', () => ({
  loginApi: vi.fn(),
  logoutApi: (...args: unknown[]) => logoutApiMock(...args),
  meApi: (...args: unknown[]) => meApiMock(...args),
  DEFAULT_USERS: {},
}));

vi.mock('../api/faceLoginApi', () => ({
  faceLoginApi: {
    complete: vi.fn(),
    status: vi.fn(),
  },
}));

import { AuthProvider, useAuth, type LogoutResult } from '../context/AuthContext';

const sampleSession = {
  username: 'admin.user',
  employee_id: 'NV-001',
  full_name: 'Admin User',
  email: 'admin@smartface.local',
  role: 'admin' as const,
  role_name: 'ADMIN',
  is_manager: true,
  position: 'Quản trị viên',
  department: 'Ban Quản Trị',
  avatar: '',
};

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('AuthContext logout 503 retry flow', () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;
  let authHandle: ReturnType<typeof useAuth> | null = null;

  const Probe: React.FC = () => {
    authHandle = useAuth();
    return null;
  };

  beforeEach(async () => {
    logoutApiMock.mockReset();
    meApiMock.mockReset();
    meApiMock.mockResolvedValue(sampleSession);
    sessionStorage.clear();
    localStorage.clear();
    authHandle = null;

    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <AuthProvider>
              <Probe />
            </AuthProvider>
          </ToastProvider>
        </QueryClientProvider>
      );
    });
    await flush();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('preserves local session and surfaces retry error when logout returns 503, then succeeds on retry', async () => {
    expect(authHandle?.currentUser?.username).toBe('admin.user');
    expect(sessionStorage.getItem('userSession')).toContain('admin.user');

    logoutApiMock.mockRejectedValueOnce(new ApiError('Logout failed temporarily', 503));

    let firstResult: LogoutResult | undefined;
    await act(async () => {
      firstResult = await authHandle!.logout();
    });

    expect(firstResult).toEqual({
      ok: false,
      status: 503,
      message: expect.stringContaining('503'),
    });
    expect(authHandle?.currentUser?.username).toBe('admin.user');
    expect(sessionStorage.getItem('userSession')).toContain('admin.user');
    expect(authHandle?.logoutRetryError).toContain('503');

    // Retry succeeds when backend recovers
    logoutApiMock.mockResolvedValueOnce(undefined);

    let retryResult: LogoutResult | undefined;
    await act(async () => {
      retryResult = await authHandle!.logout();
    });

    expect(retryResult).toEqual({ ok: true, status: 200 });
    expect(authHandle?.currentUser).toBeNull();
    expect(sessionStorage.getItem('userSession')).toBeNull();
    expect(authHandle?.logoutRetryError).toBeNull();
  });

  it('allows dismissing the 503 retry banner while keeping the session intact', async () => {
    logoutApiMock.mockRejectedValueOnce(new ApiError('DB unavailable', 503));

    await act(async () => {
      await authHandle!.logout();
    });
    expect(authHandle?.logoutRetryError).toBeTruthy();

    await act(async () => {
      authHandle!.dismissLogoutRetryError();
    });
    expect(authHandle?.logoutRetryError).toBeNull();
    expect(authHandle?.currentUser?.username).toBe('admin.user');
  });

  it('clears local session on non-503 network errors so user is not trapped offline', async () => {
    logoutApiMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    let result: LogoutResult | undefined;
    await act(async () => {
      result = await authHandle!.logout();
    });

    expect(result?.ok).toBe(true);
    expect(authHandle?.currentUser).toBeNull();
    expect(sessionStorage.getItem('userSession')).toBeNull();
    expect(authHandle?.logoutRetryError).toBeNull();
  });
});
