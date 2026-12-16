import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { createRedisRateLimitStore } from '../../config/redis.js'
import { logger } from '../../common/logger.js'

const rumLogger = logger.child('RUM')

const webVitalSchema = z
  .object({
    name: z.enum(['LCP', 'INP', 'CLS', 'FCP', 'TTFB']),
    value: z.number().finite().min(0).max(600_000),
    rating: z.enum(['good', 'needs-improvement', 'poor']),
    path: z
      .string()
      .min(1)
      .max(120)
      .regex(/^\/[a-zA-Z0-9/_-]*$/, 'Invalid telemetry path'),
    navigationType: z.enum(['navigate', 'reload', 'back_forward', 'prerender', 'unknown']).optional(),
  })
  .strict()

const rumLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: createRedisRateLimitStore('rl:rum:'),
  skip: () => env.NODE_ENV === 'test',
  message: {
    success: false,
    message: 'Too many telemetry events',
    code: 'RUM_RATE_LIMIT',
  },
})

export const telemetryRouter = Router()

telemetryRouter.post('/web-vitals', rumLimiter, (req, res, next) => {
  try {
    const metric = webVitalSchema.parse(req.body)
    rumLogger.info('web_vital', {
      metric: metric.name,
      value: Number(metric.value.toFixed(metric.name === 'CLS' ? 4 : 1)),
      rating: metric.rating,
      path: metric.path,
      navigationType: metric.navigationType ?? 'unknown',
    })
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})
