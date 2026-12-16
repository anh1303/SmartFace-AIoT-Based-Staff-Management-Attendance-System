import { assertDeviceWebhook } from './integrations/device.auth.js';
import { Request, Response } from 'express';
import { successResponse } from '../../common/response.js';
import { eventBus } from '../../common/event-bus.js';
import * as service from './device.service.js';
import {
  createDeviceSchema,
  updateDeviceSchema,
  updateDeviceSettingsSchema,
  bluetoothConnectSchema,
  bluetoothDisconnectSchema,
} from './device.dto.js';

export const modeNotify = async (req: Request, res: Response) => {
  assertDeviceWebhook(req);
  const rawMode = req.body.mode ?? req.body.current_mode ?? req.body.attendance_mode;
  const mode = rawMode === null || rawMode === '' || rawMode === 'NONE' || rawMode === 'IDLE' || rawMode === 'OFF' ? 'OFF' : rawMode;
  if (!mode || !['CHECK_IN', 'CHECK_OUT', 'AUTO', 'OFF'].includes(mode)) {
    return res.status(400).json({ success: false, message: 'Invalid mode: must be CHECK_IN, CHECK_OUT, AUTO, or OFF' });
  }
  console.log(`[Device Mode Notify] Thiết bị ${req.params.id} thông báo đổi chế độ: ${mode}`);
  const state = service.recordDeviceModeNotify(String(req.params.id), mode as service.AttendanceModeValue);
  if (service.isThingsBoardConfigured() && process.env.NODE_ENV !== 'test') {
    service.persistConfirmedAttendanceMode(String(req.params.id), mode as service.AttendanceModeValue).catch(() => {});
  }
  eventBus.publish('device:mode-updated', { deviceId: String(req.params.id), mode, confirmed: true });
  successResponse(res, { deviceId: req.params.id, mode, confirmed: true, lastUpdated: state.lastUpdated }, 'Mode notification received');
};

export const list = async (_req: Request, res: Response) => {
  successResponse(res, await service.list());
};

export const getById = async (req: Request, res: Response) => {
  successResponse(res, await service.get(String(req.params.id)));
};

export const create = async (req: Request, res: Response) => {
  const device = await service.create(createDeviceSchema.parse(req.body), req.user?.id, req.user?.role);
  eventBus.publish('device:created', device);
  successResponse(res, device, 'Device created', 201);
};

export const update = async (req: Request, res: Response) => {
  const device = await service.update(String(req.params.id), updateDeviceSchema.parse(req.body), req.user?.id, req.user?.role);
  eventBus.publish('device:updated', device);
  successResponse(res, device, 'Device updated');
};

export const remove = async (req: Request, res: Response) => {
  await service.remove(String(req.params.id), req.user?.id, req.user?.role);
  eventBus.publish('device:deleted', { id: req.params.id });
  successResponse(res, null, 'Device deleted');
};

export const setMode = async (req: Request, res: Response) => {
  const rawMode = req.body.mode;
  const mode = rawMode === null || rawMode === '' || rawMode === 'NONE' || rawMode === 'IDLE' || rawMode === 'OFF' ? 'OFF' : rawMode;
  if (!mode || !['CHECK_IN', 'CHECK_OUT', 'AUTO', 'OFF'].includes(mode)) {
    return res.status(400).json({ success: false, message: 'Invalid mode: must be CHECK_IN, CHECK_OUT, AUTO, or OFF' });
  }
  const result = await service.setDeviceAttendanceMode(String(req.params.id), mode as service.AttendanceModeValue, req.user?.role);
  eventBus.publish('device:mode-updated', { deviceId: String(req.params.id), mode, confirmed: result.confirmed });
  if (result.confirmed) {
    successResponse(res, result, `Pi đã xác nhận ${mode}`);
  } else {
    successResponse(res, result, `Lệnh chuyển sang ${mode} đã gửi nhưng chưa nhận được xác nhận (ACK) từ Pi`);
  }
};


export const getMode = async (req: Request, res: Response) => {
  const result = await service.getDeviceMode(String(req.params.id));
  successResponse(res, result);
};

export const settingsNotify = async (req: Request, res: Response) => {
  assertDeviceWebhook(req);
  const updated = service.recordDeviceSettingsNotify(String(req.params.id), req.body);
  eventBus.publish('device:settings-updated', updated);
  successResponse(res, updated, 'Device settings notification received');
};

export const getSettings = async (req: Request, res: Response) => {
  const result = await service.getDeviceSettings(String(req.params.id));
  successResponse(res, result);
};

export const updateSettings = async (req: Request, res: Response) => {
  const patch = updateDeviceSettingsSchema.parse(req.body ?? {});
  const result = await service.updateDeviceSettings(String(req.params.id), patch as Partial<service.DeviceSettingsState>);
  eventBus.publish('device:settings-updated', result);
  successResponse(res, result, 'Cài đặt thiết bị đã được cập nhật');
};

export const testAudio = async (req: Request, res: Response) => {
  const result = await service.triggerDeviceAction(String(req.params.id), 'test-audio', {});
  successResponse(res, result, 'Lệnh phát âm thanh thử nghiệm đã được gửi');
};

export const scanWifi = async (req: Request, res: Response) => {
  const result = await service.triggerDeviceAction(String(req.params.id), 'scan-wifi', {});
  successResponse(res, result.data, result.message);
};

export const scanBluetooth = async (req: Request, res: Response) => {
  const result = await service.triggerDeviceAction(String(req.params.id), 'scan-bluetooth', {});
  successResponse(res, result.data, result.message);
};

export const reconnectBluetooth = async (req: Request, res: Response) => {
  const result = await service.triggerDeviceAction(String(req.params.id), 'bluetooth-reconnect', {});
  eventBus.publish('device:settings-updated', await service.getDeviceSettings(String(req.params.id)));
  successResponse(res, result.data, result.message);
};

export const connectBluetooth = async (req: Request, res: Response) => {
  const params = bluetoothConnectSchema.parse(req.body ?? {});
  const result = await service.triggerDeviceAction(String(req.params.id), 'bluetooth-connect', params);
  eventBus.publish('device:settings-updated', await service.getDeviceSettings(String(req.params.id)));
  successResponse(res, result.data, result.message);
};

export const disconnectBluetooth = async (req: Request, res: Response) => {
  const params = bluetoothDisconnectSchema.parse(req.body ?? {});
  const result = await service.triggerDeviceAction(String(req.params.id), 'bluetooth-disconnect', params);
  eventBus.publish('device:settings-updated', await service.getDeviceSettings(String(req.params.id)));
  successResponse(res, result.data, result.message);
};
