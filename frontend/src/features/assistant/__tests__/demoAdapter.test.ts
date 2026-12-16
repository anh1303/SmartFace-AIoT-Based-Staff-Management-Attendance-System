// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { demoRequest } from '../../../mocks/demoAdapter';
import type { AssistantChatResponse } from '../types';

afterEach(() => sessionStorage.clear());

const post = (message: string): RequestInit => ({ method: 'POST', body: JSON.stringify({ message }) });

describe.each(['/api/assistant/chat', '/api/v1/assistant/chat'])('demo assistant on %s', (path) => {
  it.each([
    ['employee', '/app/employee/attendance', 'search_company_policy'],
    ['manager', '/app/manager/attendance', 'get_pending_approvals_summary'],
    ['admin', '/app/manager/attendance', 'get_pending_approvals_summary'],
  ])('serves the %s role with its own destination and tools', async (role, targetPath, tool) => {
    await demoRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'demo-' + role, password: 'demo' }),
    });
    const result = await demoRequest<AssistantChatResponse>(path, post('Tôi còn mục nào chờ duyệt?'));
    expect(result).toMatchObject({
      success: true,
      data: {
        reply: expect.any(String),
        model: 'demo-assistant',
        citations: expect.arrayContaining([expect.objectContaining({ targetPath })]),
        toolsUsed: [tool],
      },
    });
  });

  it('requires a demo session', async () => {
    await expect(demoRequest(path, post('Lịch ca?'))).rejects.toThrow('đăng nhập');
  });
});
