import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../../../middlewares/auth.middleware.js';
import { asyncHandler } from '../../../middlewares/asyncHandler.js';
import { successResponse } from '../../../common/response.js';
import { clearSessionCookie } from '../auth.controller.js';
import { profileSchema, changePasswordSchema } from './profile.dto.js';
import {
  getProfile,
  updateProfile,
  changePassword,
  verifyCurrentPassword,
} from './profile.service.js';
import { sendPasswordChangedEmail } from '../../../common/email.service.js';
import { requirePasswordAuth } from '../face-login/require-password.js';
export const profileRouter = Router();
profileRouter.use(authenticate);
profileRouter.get(
  '/profile',
  asyncHandler(async (req, res) => {
    successResponse(res, await getProfile(req.user!.id));
  })
);
profileRouter.patch(
  '/profile',
  requirePasswordAuth,
  asyncHandler(async (req, res) => {
    const input = profileSchema.parse(req.body);
    successResponse(res, await updateProfile(req.user!.id, input), 'Đã lưu hồ sơ tài khoản');
  })
);
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.user!.id,
  message: { success: false, message: 'Đã thử quá nhiều lần. Vui lòng thử lại sau 15 phút.' },
});
profileRouter.post(
  '/verify-password',
  passwordLimiter,
  asyncHandler(async (req, res) => {
    const input = z
      .object({ current_password: z.string().min(1).max(200) })
      .strict()
      .parse(req.body);
    await verifyCurrentPassword(req.user!.id, input.current_password);
    successResponse(res, null, 'Mật khẩu hiện tại chính xác');
  })
);
profileRouter.post(
  '/change-password',
  requirePasswordAuth,
  passwordLimiter,
  asyncHandler(async (req, res) => {
    const input = changePasswordSchema.parse(req.body);
    const profile = await getProfile(req.user!.id);
    await changePassword(req.user!.id, input.current_password, input.new_password);
    clearSessionCookie(res);
    const emailStatus = profile.contact_email
      ? await sendPasswordChangedEmail(profile.contact_email)
      : 'missing';
    successResponse(res, { email_status: emailStatus }, 'Đã đổi mật khẩu. Vui lòng đăng nhập lại.');
  })
);
