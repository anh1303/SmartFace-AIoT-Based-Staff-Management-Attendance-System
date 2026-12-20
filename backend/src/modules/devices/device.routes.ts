import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { readAttendanceInterval } from '../attendance/capture/attendance.interval.js';
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { authorize } from '../../middlewares/rbac.middleware.js';
import { asyncHandler } from '../../middlewares/asyncHandler.js';
import * as controller from './device.controller.js';
import { authenticateFaceExtraction, faceExtractionLimiter, extractDeviceFace } from './integrations/face-extraction.js';

export const deviceRouter = Router();

// Webhook / Callback từ Raspberry Pi hoặc ThingsBoard khi chế độ đổi từ phần cứng (không cần JWT)
deviceRouter.post('/:id/mode-notify', asyncHandler(controller.modeNotify));
deviceRouter.post('/:id/settings-notify', asyncHandler(controller.settingsNotify));

deviceRouter.post('/:id/face-embedding', asyncHandler(authenticateFaceExtraction), faceExtractionLimiter, asyncHandler(extractDeviceFace));


deviceRouter.use(authenticate, authorize('ADMIN'));

deviceRouter.get('/camera-access', (_req, res) => { res.sendStatus(204); });

deviceRouter.get('/attendance-interval', asyncHandler(async (_req, res) => {
  res.json({ success: true, data: { seconds: await readAttendanceInterval() } });
}));
deviceRouter.patch('/attendance-interval', asyncHandler(async (req, res) => {
  const { seconds } = z.object({ seconds: z.number().int().min(1).max(1800) }).parse(req.body);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('attendance_interval_setting'))`;
    const old = await readAttendanceInterval(tx);
    await tx.$executeRaw`INSERT INTO attendance_interval_setting (id, seconds) VALUES (1, ${seconds})
      ON CONFLICT (id) DO UPDATE SET seconds = EXCLUDED.seconds`;
    await tx.auditLog.create({ data: {
      userId: req.user!.id, action: 'UPDATE', target_table: 'attendance_interval_setting',
      record_id: '1', old_values: { seconds: old }, new_values: { seconds },
    } });
  });
  res.json({ success: true, data: { seconds } });
}));

deviceRouter.get('/', asyncHandler(controller.list));
deviceRouter.get('/:id/mode', asyncHandler(controller.getMode));
deviceRouter.get('/:id/settings', asyncHandler(controller.getSettings));
deviceRouter.get('/:id', asyncHandler(controller.getById));
deviceRouter.patch('/:id/settings', asyncHandler(controller.updateSettings));
deviceRouter.post('/:id/actions/test-audio', asyncHandler(controller.testAudio));
deviceRouter.post('/:id/actions/scan-wifi', asyncHandler(controller.scanWifi));
deviceRouter.post('/:id/actions/scan-bluetooth', asyncHandler(controller.scanBluetooth));
deviceRouter.post('/:id/actions/bluetooth-reconnect', asyncHandler(controller.reconnectBluetooth));
deviceRouter.post('/:id/actions/bluetooth-connect', asyncHandler(controller.connectBluetooth));
deviceRouter.post('/:id/actions/bluetooth-disconnect', asyncHandler(controller.disconnectBluetooth));
deviceRouter.post('/', asyncHandler(controller.create));
deviceRouter.put('/:id', asyncHandler(controller.update));
deviceRouter.delete('/:id', asyncHandler(controller.remove));
deviceRouter.patch('/:id/mode', asyncHandler(controller.setMode));
