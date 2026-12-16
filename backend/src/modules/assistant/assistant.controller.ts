import type { Request, Response } from 'express';
import { AppError } from '../../common/AppError.js';
import { successResponse } from '../../common/response.js';
import { assistantChatSchema } from './assistant.dto.js';
import { chatWithAssistant } from './assistant.service.js';
import type { AssistantStreamEvent } from './assistant.types.js';

export async function chat(req: Request, res: Response) {
  if (!req.user) {
    throw AppError.unauthorized('Yêu cầu đăng nhập để sử dụng Trợ lý SmartFace.');
  }

  const parsed = assistantChatSchema.parse(req.body);

  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', onClose);

  try {
    const result = await chatWithAssistant(req.user, parsed, {
      signal: abortController.signal,
    });
    if (res.writableEnded || res.destroyed) return;
    return successResponse(res, result);
  } finally {
    res.off('close', onClose);
  }
}

export async function chatStream(req: Request, res: Response) {
  if (!req.user) {
    throw AppError.unauthorized('Yêu cầu đăng nhập để sử dụng Trợ lý SmartFace.');
  }

  const parsed = assistantChatSchema.parse(req.body);

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', onClose);

  const writeEvent = (event: AssistantStreamEvent) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };

  try {
    const result = await chatWithAssistant(req.user, parsed, {
      signal: abortController.signal,
      onEvent: writeEvent,
    });
    if (!res.writableEnded && !res.destroyed) {
      writeEvent({ type: 'done', data: result });
      res.end();
    }
  } catch (err) {
    if (!abortController.signal.aborted && !res.writableEnded && !res.destroyed) {
      const appErr = err instanceof AppError
        ? err
        : new AppError(500, 'Không thể xử lý câu hỏi lúc này. Vui lòng thử lại.', undefined, 'ASSISTANT_STREAM_ERROR');
      writeEvent({
        type: 'error',
        statusCode: appErr.statusCode,
        code: appErr.code,
        message: appErr.message,
      });
      res.end();
    }
  } finally {
    res.off('close', onClose);
  }
}
