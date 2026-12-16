import { apiFetch, type ApiResponse } from '../../../api/client';
import type { UserSession, Role } from '../types';

export const DEFAULT_USERS: Record<Role, UserSession> = import.meta.env.DEV
  ? {
      admin: {
        username: 'admin',
        employee_id: 'ADMIN',
        full_name: 'Quản trị viên',
        email: 'admin@aiot.corp',
        role: 'admin',
        role_name: 'ADMIN',
        is_manager: true,
        position: 'Quản trị hệ thống',
        department: 'Ban Quản Trị',
        avatar: '',
      },
      manager: {
        username: 'manager',
        employee_id: 'NV-001',
        full_name: 'Nguyễn Văn A',
        email: 'anv@aiot.corp',
        role: 'manager',
        role_name: 'MANAGER',
        is_manager: true,
        position: 'Trưởng phòng Nhân sự',
        positionId: 1,
        department: 'Nhân sự',
        departmentId: 1,
        avatar: '',
      },
      employee: {
        username: 'employee',
        employee_id: 'NV-002',
        full_name: 'Lê Hoàng Phúc',
        email: 'employee@company.com',
        role: 'employee',
        role_name: 'EMPLOYEE',
        is_manager: false,
        position: 'Thu ngân chính',
        positionId: 2,
        department: 'Nhân sự',
        departmentId: 1,
        avatar: '',
      },
    }
  : ({} as Record<Role, UserSession>);

export async function loginApi(identifier: string, password?: string) {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: identifier.trim(), password }),
  });

  return normalizeLoginResponse(res);
}

export function normalizeLoginResponse(res: ApiResponse<any> | null | undefined) {

  if (res?.success && res.data) {
    const { user } = res.data;
    const roleName = (user.role_name || user.role || '').toUpperCase();
    let targetRole: Role;
    if (roleName === 'ADMIN') {
      targetRole = 'admin';
    } else if (roleName === 'MANAGER' || user.is_manager) {
      targetRole = 'manager';
    } else {
      targetRole = 'employee';
    }

    const isManagerOrAdmin = targetRole === 'admin' || targetRole === 'manager';

    const session: UserSession = {
      username: user.username || user.employee_id || (targetRole === 'admin' ? 'admin' : 'employee'),
      employee_id: user.employee_id || user.username || (targetRole === 'admin' ? 'ADMIN' : 'EMP-001'),
      full_name: user.full_name || user.username,
      email: user.email || '',
      role: targetRole,
      role_name: roleName || targetRole.toUpperCase(),
      is_manager: isManagerOrAdmin,
      position: user.position || (targetRole === 'admin' ? 'Quản trị viên' : targetRole === 'manager' ? 'Quản lý' : 'Nhân viên'),
      positionId: user.positionId ?? user.position_id ?? null,
      department: user.department || (targetRole === 'admin' ? 'Ban Quản Trị' : 'Chung'),
      departmentId: user.departmentId ?? user.department_id ?? null,
      avatar: user.avatar || '',
    };

    return { session, targetRole };
  }

  throw new Error(res?.message || 'Xác thực thất bại!');
}

export async function logoutApi(signal?: AbortSignal): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST', signal });
}

export async function meApi({ allowGuest = false } = {}): Promise<UserSession | null> {
  try {
    const res = await apiFetch(allowGuest ? '/api/auth/session' : '/api/auth/me');
    if (res.success && res.data) {
      const user = res.data;
      const roleName = (user.role_name || user.role || '').toUpperCase();
      let targetRole: Role = 'employee';
      if (roleName === 'ADMIN') {
        targetRole = 'admin';
      } else if (roleName === 'MANAGER' || user.is_manager) {
        targetRole = 'manager';
      } else {
        targetRole = 'employee';
      }

      const isManagerOrAdmin = targetRole === 'admin' || targetRole === 'manager';

      return {
        username: user.username || user.employee_id || (targetRole === 'admin' ? 'admin' : 'employee'),
        employee_id: user.employee_id || user.username || (targetRole === 'admin' ? 'ADMIN' : 'EMP-001'),
        full_name: user.full_name || user.username,
        email: user.email || '',
        role: targetRole,
        role_name: roleName || targetRole.toUpperCase(),
        is_manager: isManagerOrAdmin,
        position: user.position || (targetRole === 'admin' ? 'Quản trị viên' : targetRole === 'manager' ? 'Quản lý' : 'Nhân viên'),
        positionId: user.positionId ?? user.position_id ?? null,
        department: user.department || (targetRole === 'admin' ? 'Ban Quản Trị' : 'Chung'),
        departmentId: user.departmentId ?? user.department_id ?? null,
        avatar: user.avatar || '',
      };
    }
  } catch (error) {
    if (allowGuest) throw error;
  }
  return null;
}
