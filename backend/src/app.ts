import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { env } from './config/env.js';
import { prisma } from './config/database.js';
import { createRedisRateLimitStore, isRedisConfigured, pingRedis } from './config/redis.js';
import { errorHandler, notFound } from './middlewares/errorHandler.js';
import { successResponse } from './common/response.js';
import { apiRouter } from './routes.js';
import './composition.js';

export function configureTrustProxy(targetApp: express.Express, hops: number) {
  if (!Number.isInteger(hops) || hops < 0 || hops > 5) {
    throw new Error(`Invalid TRUST_PROXY_HOPS: ${hops}`)
  }
  targetApp.set('trust proxy', hops > 0 ? hops : false)
}

export const app = express();
configureTrustProxy(app, env.TRUST_PROXY_HOPS);

app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN.split(',').map((x) => x.trim()),
    credentials: true,
  })
);
const globalApiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: createRedisRateLimitStore('rl:api:'),
  skip: () => env.NODE_ENV === 'test',
  message: {
    success: false,
    message: 'Quá nhiều yêu cầu từ địa chỉ IP này. Vui lòng thử lại sau giây lát.',
    code: 'GLOBAL_RATE_LIMIT',
  },
});

app.use(cookieParser());
// Mount global rate limiter ONCE on /api prefix (covers both /api/* and /api/v1/*) BEFORE JSON parsing
app.use('/api', globalApiLimiter);
app.use(['/api/auth/face-login', '/api/v1/auth/face-login'], express.json({ limit: '300kb' }));
app.use(['/api/biometrics', '/api/v1/biometrics'], express.json({ limit: '20mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Liveness probe (never queries DB)
app.get('/health', (_req, res) =>
  successResponse(res, { status: 'ok', timestamp: new Date().toISOString() })
);

// Readiness probe (verifies database and optional Redis connectivity with bounded timeout, never leaks DSN)
const READY_TIMEOUT_MS = 3000;
app.get('/ready', async (_req, res) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const checks: Promise<unknown>[] = [prisma.$queryRaw`SELECT 1`];
    if (isRedisConfigured()) {
      checks.push(
        pingRedis().then((ok) => {
          if (!ok) throw new Error('Redis ping failed');
        })
      );
    }
    await Promise.race([
      Promise.all(checks),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Readiness timeout')), READY_TIMEOUT_MS);
      }),
    ]);
    successResponse(res, {
      status: 'ready',
      database: 'ok',
      redis: isRedisConfigured() ? 'ok' : 'disabled',
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      success: false,
      message: 'Service is not ready',
      code: 'NOT_READY',
      timestamp: new Date().toISOString(),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
});

// Centralized API Routes (/api/* & /api/v1/*)
app.use('/api', apiRouter);
app.use('/api/v1', apiRouter);

// Global Error & 404 Handlers
app.use(notFound);
app.use(errorHandler);
