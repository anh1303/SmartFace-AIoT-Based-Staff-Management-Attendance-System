import bcrypt from 'bcryptjs';
import type {Prisma} from '@prisma/client';
import {prisma} from '../../../config/database.js';
import {AppError} from '../../../common/AppError.js';
import {storedProfile,type ProfileInput} from './profile.dto.js';
import {updateEmployeePersonalDetails} from '../../employees/public.js';
export async function getProfile(userId:string){const user=await prisma.user.findUnique({where:{id:userId},include:{roles:true,employees:{include:{department:true,position:true}}}});if(!user||!user.is_active)throw AppError.unauthorized();const p=storedProfile(user.profile);const emp=user.employees;return {display_name:emp?.full_name??p.display_name??user.username,contact_email:emp?.email??p.contact_email??'',phone:emp?.phone??p.phone??'',avatar:p.avatar!==undefined?p.avatar:emp?.avatar_url??null,account:{username:user.username,role:user.roles.role_name,employee_code:emp?.employee_code??null,official_name:emp?.full_name??null,department:emp?.department?.name??null,position:emp?.position?.name??null,joined_at:null,status:emp?.status??null}};}
export async function updateProfile(userId: string, input: ProfileInput) {
  await prisma.$transaction(async tx => {
    if (typeof (tx as any).$executeRaw === 'function') {
      await (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'user-auth:' + userId}))`;
    }
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, is_active: true, profile: true } });
    if (!user?.is_active) throw AppError.unauthorized();
    const existingProfile = (user.profile && typeof user.profile === 'object') ? (user.profile as Record<string, unknown>) : {};
    const updatedProfile = {
      ...existingProfile,
      ...storedProfile(user.profile),
      ...input,
    };
    await updateEmployeePersonalDetails(userId, {
      full_name: input.display_name,
      email: input.contact_email || null,
      phone: input.phone || null,
      ...(input.avatar !== undefined ? { avatar_url: input.avatar } : {}),
    }, tx);
    await tx.user.update({
      where: { id: userId },
      data: {
        profile: updatedProfile as Prisma.InputJsonValue,
        updated_at: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        userId,
        action: 'UPDATE_OWN_PROFILE',
        target_table: 'users',
        record_id: userId,
        new_values: { fields: Object.keys(input) },
      },
    });
  });
  return getProfile(userId);
}

export async function verifyCurrentPassword(userId: string, current: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { is_active: true, passwordHash: true } });
  if (!user?.is_active || !(await bcrypt.compare(current, user.passwordHash))) throw new AppError(400, 'Mật khẩu hiện tại không đúng');
}

export async function changePassword(userId: string, current: string, next: string) {
  await prisma.$transaction(async tx => {
    if (typeof (tx as any).$executeRaw === 'function') {
      await (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'user-auth:' + userId}))`;
    }
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, passwordHash: true, is_active: true, profile: true } });
    if (!user?.is_active || !(await bcrypt.compare(current, user.passwordHash))) {
      throw new AppError(400, 'Mật khẩu hiện tại không đúng');
    }
    const hash = await bcrypt.hash(next, 12);
    const p = (user.profile && typeof user.profile === 'object') ? (user.profile as Record<string, unknown>) : {};
    const nextTv = (typeof p.token_version === 'number' ? p.token_version : 1) + 1;
    const result = await tx.user.updateMany({
      where: { id: userId, passwordHash: user.passwordHash, is_active: true },
      data: {
        passwordHash: hash,
        updated_at: new Date(),
        profile: {
          ...p,
          token_version: nextTv,
          password_changed_at: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
    if (result.count !== 1) {
      throw new AppError(409, 'Thông tin tài khoản đã thay đổi. Vui lòng đăng nhập lại.');
    }
    await tx.auditLog.create({
      data: {
        userId,
        action: 'CHANGE_OWN_PASSWORD',
        target_table: 'users',
        record_id: userId,
        new_values: { password_changed: true },
      },
    });
  });
}

