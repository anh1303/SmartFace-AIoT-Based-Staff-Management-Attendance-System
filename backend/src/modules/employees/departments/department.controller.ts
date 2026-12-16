import { Request, Response } from 'express';
import { successResponse } from '../../../common/response.js';
import { AppError } from '../../../common/AppError.js';
import * as service from './department.service.js';

function parsePositiveIntId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw AppError.badRequest('ID phòng ban không hợp lệ');
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw AppError.badRequest('ID phòng ban không hợp lệ');
  return id;
}

export const listDepartments = async (_req: Request, res: Response) => {
  successResponse(res, await service.listDepartments());
};

export const createDepartment = async (req: Request, res: Response) => {
  const created = await service.createDepartment(req.body, req.user?.id);
  successResponse(res, created, 'Đã tạo phòng ban mới thành công', 201);
};

export const updateDepartment = async (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id ?? ''));
  const updated = await service.updateDepartment(id, req.body, req.user?.id);
  successResponse(res, updated, 'Đã cập nhật phòng ban thành công');
};

export const deleteDepartment = async (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id ?? ''));
  await service.deleteDepartment(id, req.user?.id);
  successResponse(res, null, 'Đã xóa phòng ban thành công');
};

