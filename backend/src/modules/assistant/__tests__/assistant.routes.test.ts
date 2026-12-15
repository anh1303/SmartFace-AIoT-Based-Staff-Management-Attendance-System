import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { AppError } from '../../../common/AppError.js';
import { errorHandler } from '../../../middlewares/errorHandler.js';

vi.mock('../../../middlewares/auth.middleware.js', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    const userHeader = req.headers['x-test-user'];
    if (!userHeader) {
      return next(new AppError(401, 'Authentication token is required'));
    }
    req.user = {
      id: String(userHeader),
      employeeId: 'NV-002',
      role: 'EMPLOYEE',
      username: 'NV-002',
    };
    next();
  },
}));

const chatMock = vi.fn();
vi.mock('../assistant.service.js', () => ({
  chatWithAssistant: (...args: unknown[]) => chatMock(...args),
}));

import { createAssistantRouter } from '../assistant.routes.js';

function buildTestApp(limits?: { perMin?: number; perDay?: number; globalPerMin?: number }) {
  const testApp = express();
  testApp.use(express.json());
  const router = createAssistantRouter(limits);
  testApp.use('/api/assistant', router);
  testApp.use('/api/v1/assistant', router);
  testApp.use(errorHandler);
  return testApp;
}

describe('POST /api/assistant/chat & /api/v1/assistant/chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chatMock.mockResolvedValue({
      reply: 'Theo Điều 01, ca hành chính từ 08:00 đến 17:30.',
      citations: [
        {
          id: 'policy:dieu-1',
          kind: 'policy',
          label: 'Điều 01 · Lịch làm việc',
          targetPath: '/policies#dieu-1',
          version: '2026-10-29-v6',
        },
      ],
      toolsUsed: ['search_company_policy'],
      model: 'gemini-3.5-flash-lite',
    });
  });

  it('returns 401 on both /api and /api/v1 when unauthenticated', async () => {
    const app = buildTestApp();
    const r1 = await request(app).post('/api/assistant/chat').send({ message: 'Xin chào' });
    const r2 = await request(app).post('/api/v1/assistant/chat').send({ message: 'Xin chào' });
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
  });

  it('returns 400 on malformed JSON and 422 on Zod field validation errors (>500 chars or empty)', async () => {
    const app = buildTestApp();
    const badJson = await request(app)
      .post('/api/assistant/chat')
      .set('x-test-user', 'u-json')
      .set('Content-Type', 'application/json')
      .send('{"message":');
    expect(badJson.status).toBe(400);

    const tooLong = await request(app)
      .post('/api/assistant/chat')
      .set('x-test-user', 'u-zod')
      .send({ message: 'a'.repeat(501) });
    expect(tooLong.status).toBe(422);
  });

  it('accepts assistant history items up to 2000 chars so multi-turn follow-ups do not 422', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/assistant/chat')
      .set('x-test-user', 'u-hist')
      .send({
        message: 'Giải thích thêm mục vừa rồi?',
        history: [
          { role: 'user', text: 'Câu hỏi đầu tiên' },
          { role: 'assistant', text: 'Trả lời chi tiết '.repeat(80) }, // ~1440 chars (>800)
        ],
      });
    expect(res.status).toBe(200);
  });

  it('returns 429 when per-user minute rate limit is exceeded without ERR_ERL_KEY_GEN_IPV6', async () => {
    const app = buildTestApp({ perMin: 2, perDay: 50, globalPerMin: 50 });
    const ok1 = await request(app).post('/api/assistant/chat').set('x-test-user', 'u-rate').send({ message: '1' });
    const ok2 = await request(app).post('/api/assistant/chat').set('x-test-user', 'u-rate').send({ message: '2' });
    const blocked = await request(app).post('/api/assistant/chat').set('x-test-user', 'u-rate').send({ message: '3' });
    const otherUser = await request(app).post('/api/assistant/chat').set('x-test-user', 'u-other').send({ message: '1' });

    expect(ok1.status).toBe(200);
    expect(ok2.status).toBe(200);
    expect(blocked.status).toBe(429);
    expect(otherUser.status).toBe(200);
  });

  it('returns 429 ASSISTANT_BUSY when the same user sends a concurrent overlapping request', async () => {
    let releaseFirst!: () => void;
    chatMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = () =>
            resolve({
              reply: 'Xong lượt 1',
              citations: [],
              toolsUsed: [],
              model: 'gemini-3.5-flash-lite',
            });
        }),
    );

    const app = buildTestApp();
    const p1 = request(app)
      .post('/api/assistant/chat')
      .set('x-test-user', 'u-busy')
      .send({ message: 'Lượt 1' })
      .then((r) => r);

    // Give p1 a tick to enter chatWithAssistant
    await new Promise((r) => setTimeout(r, 25));

    const r2 = await request(app)
      .post('/api/assistant/chat')
      .set('x-test-user', 'u-busy')
      .send({ message: 'Lượt 2 gửi trùng' });
    expect(r2.status).toBe(429);
    expect(r2.body.code).toBe('ASSISTANT_BUSY');

    releaseFirst();
    const r1 = await p1;
    expect(r1.status).toBe(200);
  });

  it('returns 503 when service throws AppError(503) for missing GEMINI_API_KEY or disabled assistant', async () => {
    chatMock.mockRejectedValueOnce(
      new AppError(503, 'Trợ lý AI hiện chưa được cấu hình hoặc đang tạm tắt.', undefined, 'ASSISTANT_UNAVAILABLE'),
    );
    const app = buildTestApp();
    const res = await request(app).post('/api/assistant/chat').set('x-test-user', 'u-503').send({ message: 'Alo' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ASSISTANT_UNAVAILABLE');
  });
});

describe('assistant route failure and lifecycle regression', () => {
  const send = (app: ReturnType<typeof buildTestApp>, actor: string, data: object = { message: 'Tra cứu' }) =>
    request(app).post('/api/assistant/chat').set('x-test-user', actor).send(data);

  beforeEach(() => {
    chatMock.mockReset().mockResolvedValue({ reply: 'Xong', citations: [], toolsUsed: [], model: 'test' });
  });

  it.each([
    ['empty', { message: '   ' }],
    ['history count', { history: Array.from({ length: 7 }, () => ({ role: 'user', text: 'hello' })) }],
    ['history text length', { history: [{ role: 'assistant', text: 'a'.repeat(2001) }] }],
    ['invalid role', { history: [{ role: 'system', text: 'hello' }] }],
  ])('returns 422 for %s', async (_name, data) => {
    const response = await send(buildTestApp(), 'invalid', { message: 'Tra cứu', ...data });
    expect(response.status).toBe(422);
    expect(chatMock).not.toHaveBeenCalled();
  });

  it.each([
    ['daily', { perMin: 10, perDay: 2, globalPerMin: 10 }, ['user-a', 'user-a', 'user-a']],
    ['global', { perMin: 10, perDay: 10, globalPerMin: 2 }, ['user-a', 'user-b', 'user-c']],
  ] as const)('enforces the %s limit', async (_name, limits, actors) => {
    const app = buildTestApp(limits);
    expect((await send(app, actors[0])).status).toBe(200);
    expect((await send(app, actors[1])).status).toBe(200);
    const blocked = await send(app, actors[2]);
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('ASSISTANT_RATE_LIMIT');
    expect(chatMock).toHaveBeenCalledTimes(2);
  });

  it.each([200, 503, 504])('releases a busy slot after HTTP %s without aborting completed requests', async (status) => {
    let enter!: () => void;
    const started = new Promise<void>((resolve) => { enter = resolve; });
    let finish!: () => void;
    let signal: AbortSignal | undefined;
    chatMock.mockImplementationOnce((_actor, _input, options) => {
      signal = options.signal;
      return new Promise((resolve, reject) => {
        finish = () => status === 200
          ? resolve({ reply: 'Xong', citations: [], toolsUsed: [], model: 'test' })
          : reject(new AppError(status, 'Assistant test error', undefined, 'EXPECTED_ASSISTANT_ERROR'));
        enter();
      });
    });

    const app = buildTestApp();
    const first = send(app, 'busy-user').then((response) => response);
    await started;
    try {
      const busy = await send(app, 'busy-user');
      expect(busy.status).toBe(429);
      expect(busy.body.code).toBe('ASSISTANT_BUSY');
    } finally {
      finish();
    }
    const response = await first;
    expect(response.status).toBe(status);
    if (status !== 200) expect(response.body.code).toBe('EXPECTED_ASSISTANT_ERROR');
    expect(signal?.aborted).toBe(false);
    expect((await send(app, 'busy-user')).status).toBe(200);
  });

  it('aborts the service signal when the HTTP client disconnects', async () => {
    let enter!: () => void;
    let notifyAbort!: () => void;
    const started = new Promise<void>((resolve) => { enter = resolve; });
    const aborted = new Promise<void>((resolve) => { notifyAbort = resolve; });
    chatMock.mockImplementationOnce((_actor, _input, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          notifyAbort();
          reject(new AppError(499, 'Aborted'));
        }, { once: true });
        enter();
      }),
    );
    const app = buildTestApp();
    const pending = send(app, 'disconnect');
    pending.end(() => undefined);
    await started;
    pending.abort();
    await aborted;
    expect((await send(app, 'disconnect')).status).toBe(200);
  });
});
