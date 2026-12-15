import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { AppError } from '../../common/AppError.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { asyncHandler } from '../../middlewares/asyncHandler.js';
import * as assistantController from './assistant.controller.js';

interface AssistantRateLimitOverrides {
  perMin?: number;
  perDay?: number;
  globalPerMin?: number;
}

const userKeyGenerator = (req: Request): string =>
  req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip || '127.0.0.1');

export function createAssistantRouter(overrides?: AssistantRateLimitOverrides): Router {
  const router = Router();
  const inFlightUsers = new Set<string>();

  const globalMinLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: overrides?.globalPerMin ?? env.ASSISTANT_GLOBAL_RATE_LIMIT_PER_MIN,
    identifier: 'assistant-global-min',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: () => 'global',
    message: {
      success: false,
      message: 'Hệ thống Trợ lý AI đang bận do nhiều lượt truy cập. Vui lòng thử lại sau ít phút.',
      code: 'ASSISTANT_RATE_LIMIT',
    },
  });

  const userMinLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: overrides?.perMin ?? env.ASSISTANT_RATE_LIMIT_PER_MIN,
    identifier: 'assistant-user-min',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: userKeyGenerator,
    message: {
      success: false,
      message: 'Bạn đã gửi quá nhiều câu hỏi trong một phút. Vui lòng chờ giây lát rồi thử lại.',
      code: 'ASSISTANT_RATE_LIMIT',
    },
  });

  const userDayLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    limit: overrides?.perDay ?? env.ASSISTANT_RATE_LIMIT_PER_DAY,
    identifier: 'assistant-user-day',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: userKeyGenerator,
    message: {
      success: false,
      message: 'Bạn đã đạt giới hạn lượt hỏi Trợ lý AI trong ngày. Vui lòng quay lại vào ngày mai.',
      code: 'ASSISTANT_RATE_LIMIT',
    },
  });

  const singleFlightPerUser = (req: Request, res: Response, next: NextFunction) => {
    const key = userKeyGenerator(req);
    if (inFlightUsers.has(key)) {
      return next(
        new AppError(
          429,
          'Trợ lý đang xử lý câu hỏi trước của bạn. Vui lòng chờ giây lát.',
          undefined,
          'ASSISTANT_BUSY',
        ),
      );
    }

    inFlightUsers.add(key);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      inFlightUsers.delete(key);
      res.off('close', cleanup);
      res.off('finish', cleanup);
    };
    res.once('close', cleanup);
    res.once('finish', cleanup);
    next();
  };

  router.post(
    '/chat',
    authenticate,
    globalMinLimiter,
    userMinLimiter,
    userDayLimiter,
    singleFlightPerUser,
    asyncHandler(assistantController.chat),
  );

  router.post(
    '/chat/stream',
    authenticate,
    globalMinLimiter,
    userMinLimiter,
    userDayLimiter,
    singleFlightPerUser,
    asyncHandler(assistantController.chatStream),
  );

  return router;
}

export const assistantRouter = createAssistantRouter();
