import { Request, Response } from 'express';
import { successResponse } from '../../common/response.js';
import { createEmployeeSchema, updateEmployeeSchema } from './employee.dto.js';
import * as service from './employee.service.js';
import { z } from 'zod';
import { announceDataChange, wakeOperationWorker } from '../operations/public.js';


export const list = async (req: Request, res: Response) => {
  successResponse(res, await service.list(req.query, req.user));
};

export const create = async (req: Request, res: Response) => {
  const body = createEmployeeSchema.parse(req.body);
  const key = req.header('Idempotency-Key');
  const result = await service.createWithManagerCheck(body, req.user?.id, req.user?.role, key ? { key: z.string().uuid().parse(key), fingerprint: body } : undefined);
  if (result.email_status === 'queued') wakeOperationWorker();
  await announceDataChange('employees', [result.id], req.user?.id);
  res.set('Cache-Control', 'no-store');
  successResponse(res, result, 'Employee created', 201);
};

export const update = async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const updates = updateEmployeeSchema.parse(req.body);
  const result = await service.updateWithManagerCheck(id, updates, req.user);
  await announceDataChange('employees', [result.id], req.user?.id);
  successResponse(res, result, 'Employee updated');
};

export const remove = async (req: Request, res: Response) => {
  const id = req.params.id as string;
  await service.remove(id, req.user?.id);
  successResponse(res, null, 'Employee deactivated');
};

export const getById = async (req: Request, res: Response) => {
  const id = req.params.id as string;
  successResponse(res, await service.getByIdWithManagerCheck(id, req.user));
};

export const resetPassword = async (req: Request, res: Response) => {
  const id = req.params.id as string;
  res.set('Cache-Control', 'no-store');
  successResponse(res, await service.resetPassword(id, req.user?.id, req.user?.role), 'Mật khẩu đã được đặt lại thành công');
};
