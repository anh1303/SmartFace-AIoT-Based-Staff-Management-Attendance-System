import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, apiFetch, resolveApiUrl } from '../client';

describe('API client (resolveApiUrl, apiFetch, api helpers)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves endpoints cleanly without duplicate /api/api prefixes', () => {
    expect(resolveApiUrl('/api/auth/me', 'https://api.example.com/api')).toBe(
      'https://api.example.com/api/auth/me'
    );
    expect(resolveApiUrl('/api/auth/me', 'https://api.example.com/')).toBe(
      'https://api.example.com/api/auth/me'
    );
    expect(resolveApiUrl('employees', 'https://api.example.com/api/')).toBe(
      'https://api.example.com/api/employees'
    );
    expect(resolveApiUrl('https://other.example.com/health', 'https://api.example.com')).toBe(
      'https://other.example.com/health'
    );
  });

  it('sends credentials=include and JSON content-type for object bodies', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { id: 42 } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await api.post('/api/departments', { name: 'Engineering' });
    expect(res).toEqual({ success: true, data: { id: 42 } });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ name: 'Engineering' }));
  });

  it('throws structured ApiError with statusCode, code, and details on non-2xx responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        success: false,
        message: 'Service temporarily unavailable',
        code: 'LOGOUT_REVOCATION_FAILED',
        details: { retryable: true },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/api/auth/logout', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Service temporarily unavailable',
      statusCode: 503,
      code: 'LOGOUT_REVOCATION_FAILED',
      details: { retryable: true },
    });
  });

  it('falls back to HTTP status error message when error body is non-JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      await api.get('/api/health');
      expect.unreachable('Should have thrown ApiError');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).statusCode).toBe(502);
      expect((error as ApiError).message).toContain('502');
    }
  });
});
