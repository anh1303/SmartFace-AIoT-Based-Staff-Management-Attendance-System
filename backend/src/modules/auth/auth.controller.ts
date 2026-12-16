import type { CookieOptions, Request, Response } from 'express';
import { successResponse } from '../../common/response.js';
import { AppError } from '../../common/AppError.js';
import { loginSchema, registerSchema } from './auth.dto.js';
import * as service from './auth.service.js';
import { env } from '../../config/env.js';
import {
  FACE_LOGIN_BINDING_COOKIE,
  clearFaceLoginBindingCookie,
} from './face-login/face-login.cookies.js';
import {
  dropCompletedFaceLoginRecovery,
  invalidateFaceLoginBinding,
} from './face-login/face-login.service.js';

const isAllowedOrigin = (origin: string | undefined): boolean => {
  if (!origin) return false;
  return env.CORS_ORIGIN.split(',').map(value => value.trim()).includes(origin);
};

export const getCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: env.NODE_ENV === 'production' ? 'strict' : 'lax',
  path: '/',
});

export function clearSessionCookie(res: Response, options = getCookieOptions()) {
  const { maxAge: _maxAge, expires: _expires, ...scope } = options;
  res.clearCookie('token', scope);
}

export const login = async (req: Request, res: Response) => {
  const body = loginSchema.parse(req.body);
  const result = await service.login(body);
  dropCompletedFaceLoginRecovery(req.cookies?.[FACE_LOGIN_BINDING_COOKIE]);
  res.cookie('token', result.accessToken, getCookieOptions());
  successResponse(res, { user: result.user }, 'Logged in');
};

export const logout = async (req: Request, res: Response) => {
  if (isAllowedOrigin(req.get('origin'))) {
    invalidateFaceLoginBinding(req.cookies?.[FACE_LOGIN_BINDING_COOKIE]);
  }
  if (req.user?.id) {
    try {
      await service.logout(req.user.id);
    } catch {
      throw new AppError(503, 'Không thể thu hồi phiên đăng nhập trên máy chủ. Vui lòng thử lại.');
    }
  }

  const baseOptions = getCookieOptions();
  clearSessionCookie(res, baseOptions);
  clearFaceLoginBindingCookie(res, baseOptions);
  successResponse(res, null, 'Logged out');
};

export const me = async (req: Request, res: Response) => {
  if (!req.user?.id) throw AppError.unauthorized();
  successResponse(res, await service.me(req.user.id), 'Current user profile');
};

export const session = async (req: Request, res: Response) => {
  if (req.user) return me(req, res);
  successResponse(res, null);
};

export const register = async (req: Request, res: Response) => {
  const result = await service.register(registerSchema.parse(req.body), req.user?.id);
  successResponse(res, { user: result.user }, 'Registered', 201);
};
