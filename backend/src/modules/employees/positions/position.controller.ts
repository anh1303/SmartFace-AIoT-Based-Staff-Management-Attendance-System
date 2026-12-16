import { Request, Response } from 'express';
import { successResponse } from '../../../common/response.js';
import { AppError } from '../../../common/AppError.js';
import * as service from './position.service.js';

function parsePositiveIntId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw AppError.badRequest('ID chức vụ không hợp lệ');
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw AppError.badRequest('ID chức vụ không hợp lệ');
  return id;
}

export const listPositions = async (_req: Request, res: Response) => {
  successResponse(res, await service.listPositions());
};

export const createPosition = async (req: Request, res: Response) => {
  const created = await service.createPosition(req.body, req.user?.id);
  successResponse(res, created, 'Đã tạo chức vụ mới thành công', 201);
};

export const updatePosition = async (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id ?? ''));
  const updated = await service.updatePosition(id, req.body, req.user?.id);
  successResponse(res, updated, 'Đã cập nhật chức vụ thành công');
};

export const deletePosition = async (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id ?? ''));
  await service.deletePosition(id, req.user?.id);
  successResponse(res, null, 'Đã xóa chức vụ thành công');
};

