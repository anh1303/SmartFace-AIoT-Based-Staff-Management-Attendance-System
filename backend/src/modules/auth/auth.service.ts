import { storedProfile } from './profile/profile.dto.js';
import { readAuthUser, readAuthUsers, type AuthScopeUser } from './auth.read.js'
import type { Prisma } from '@prisma/client'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { prisma } from '../../config/database.js'
import { env } from '../../config/env.js'
import { AppError } from '../../common/AppError.js'
import { USER_ROLES } from '../../common/constants.js'
import { generateUniqueEmployeeCode, findEmployeeByEmail, createEmployee, findDepartmentByIdOrCode, findPositionByName } from '../employees/public.js'
import { logAction } from '../audit-logs/public.js'
import type { z } from 'zod'
import type { loginSchema, registerSchema } from './auth.dto.js'
import { faceSessionAllowed } from './face-login/face-login.policy.js'
import { authBiometrics } from './auth.biometrics-port.js'

function safeUser(user: {
  id: string
  profile?: unknown
  username: string
  roles: { role_name: string }
  employees: {
    id: string
    employee_code: string
    full_name: string
    email: string | null
    position?: { name?: string | null; id?: number } | string | null
    positionId?: number | null
    avatar_url?: string | null
    department: { name: string } | null
  } | null
}) {
  const roleName = user.roles.role_name.toUpperCase()
  const isManager = roleName === 'ADMIN' || roleName === 'MANAGER'
  const profile = storedProfile(user.profile)
  const emp = user.employees
  const posName = typeof emp?.position === 'string' ? emp.position : emp?.position?.name || ''

  return {
    id: user.id,
    username: user.username,
    role: roleName, // 'ADMIN' | 'MANAGER' | 'EMPLOYEE'
    role_name: roleName,
    is_manager: isManager,
    employee_id: emp?.employee_code || user.id,
    employeeId: emp?.employee_code || user.id,
    full_name: profile.display_name || emp?.full_name || user.username,
    email: emp?.email || '',
    position: posName,
    positionId: emp?.positionId ?? (typeof emp?.position === 'object' ? emp.position?.id : null),
    department: emp?.department?.name || '',
    avatar: profile.avatar !== undefined ? profile.avatar || '' : emp?.avatar_url || '',
  }
}

const DUMMY_PASSWORD_HASH = '$2b$12$CwTycUXWue0Thq9StjUM0uJ8uP2pK6x9n5aL7f3mV9vN0e8rQ2W9K'

const tokenFor = (
  user: ReturnType<typeof safeUser>,
  tokenVersion: number = 1,
  method: 'pwd' | 'face' = 'pwd',
) => {
  // Profile images belong in API responses; embedding them can exceed browser cookie limits.
  const { avatar: _avatar, ...claims } = user
  const expiresIn: jwt.SignOptions['expiresIn'] =
    method === 'face' ? '30m' : (env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'])
  return jwt.sign({ ...claims, tv: tokenVersion, amr: [method] }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn,
  })
}

export async function assertFaceSession(amr: unknown, employeeId: string | null | undefined, role: string) {
  if (!faceSessionAllowed(amr, role, env.FACE_LOGIN_ENABLED)
    || (Array.isArray(amr) && amr.includes('face') && (!employeeId || !(await authBiometrics().hasFaceLoginTemplate(employeeId))))) {
    throw AppError.unauthorized('Phiên đăng nhập khuôn mặt đã hết hiệu lực. Vui lòng đăng nhập bằng mật khẩu.')
  }
}

export async function createFaceSession(employeeId: string) {
  const user = await prisma.user.findFirst({
    where: { employees: { id: employeeId } },
    include: { roles: true, employees: { include: { department: true, position: true } } }
  })
  const profile = user?.profile && typeof user.profile === 'object' ? user.profile as Record<string, unknown> : {}
  if (!user?.is_active || user.employees?.status !== 'ACTIVE') {
    throw AppError.unauthorized('Không thể xác thực khuôn mặt. Vui lòng thử lại hoặc đăng nhập bằng mật khẩu.')
  }
  await assertFaceSession(['face'], user.employees.id, user.roles.role_name)
  const safe = safeUser(user)
  return { user: safe, accessToken: tokenFor(safe, Number(profile.token_version || 1), 'face') }
}

export async function passwordSession(userId: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { roles: true, employees: { include: { department: true, position: true } } }
  })
  if (!user?.is_active || !(await bcrypt.compare(password, user.passwordHash))
    || (user.employees && ['INACTIVE', 'TERMINATED'].includes(user.employees.status))) {
    throw AppError.unauthorized('Mật khẩu không đúng hoặc tài khoản không còn hoạt động.')
  }
  const profile = user.profile && typeof user.profile === 'object' ? user.profile as Record<string, unknown> : {}
  const safe = safeUser(user)
  return { user: safe, accessToken: tokenFor(safe, Number(profile.token_version || 1)) }
}

export async function login(input: z.infer<typeof loginSchema>) {
  const identifier = (input.identifier ?? input.email ?? '').trim()

  if (!identifier) {
    throw new AppError(400, 'Username, email or employee ID is required')
  }

  // Tìm user theo username HOẶC thông qua employee (email, employee_code)
  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { username: { equals: identifier, mode: 'insensitive' } },
        {
          employees: {
            OR: [
              { email: { equals: identifier, mode: 'insensitive' } },
              { employee_code: { equals: identifier, mode: 'insensitive' } },
            ],
          },
        },
      ],
    },
    include: {
      roles: true,
      employees: {
        include: {
          department: true,
          position: true,
        },
      },
    },
  })

  const passwordMatches = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH)
  if (!user || !passwordMatches) {
    throw new AppError(401, 'Invalid username/email or password')
  }

  if (!user.is_active) {
    throw new AppError(403, 'Tài khoản người dùng đã bị vô hiệu hóa, không thể đăng nhập vào hệ thống!')
  }

  if (user.employees) {
    if (user.employees.status === 'TERMINATED') {
      throw new AppError(403, 'Tài khoản nhân viên ĐÃ NGHỈ VIỆC (TERMINATED), không thể đăng nhập vào hệ thống!')
    }
    if (user.employees.status === 'INACTIVE') {
      throw new AppError(403, 'Tài khoản nhân viên đang ở trạng thái TẠM NGƯNG (INACTIVE), không thể đăng nhập vào hệ thống!')
    }
  }

  const profileData = (user.profile && typeof user.profile === 'object') ? (user.profile as Record<string, unknown>) : {}
  const currentTv = typeof profileData.token_version === 'number' ? profileData.token_version : 1

  // Nâng cấp trong suốt (transparent rehash) tài khoản cũ dùng bcrypt cost < 12 lên cost 12.
  // Dùng compare-and-swap theo passwordHash cũ để không bao giờ ghi đè mật khẩu vừa đổi/reset đồng thời.
  try {
    if (bcrypt.getRounds(user.passwordHash) < 12) {
      const upgradedHash = await bcrypt.hash(input.password, 12)
      await prisma.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash: upgradedHash },
      })
    }
  } catch {
    // Không chặn đăng nhập nếu nâng cấp hash nền thất bại
  }

  const safe = safeUser(user)
  return { user: safe, accessToken: tokenFor(safe, currentTv, 'pwd') }
}

export async function logout(userId: string) {
  await prisma.$transaction(async (tx) => {
    if (typeof (tx as any).$executeRaw === 'function') {
      await (tx as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'user-auth:' + userId}))`
    }
    const existing = await tx.user.findUnique({
      where: { id: userId },
      select: { profile: true },
    })
    if (!existing) return
    const profile = existing.profile && typeof existing.profile === 'object' && !Array.isArray(existing.profile)
      ? (existing.profile as Record<string, unknown>)
      : {}
    const nextVersion = typeof profile.token_version === 'number' ? profile.token_version + 1 : 2
    await tx.user.update({
      where: { id: userId },
      data: {
        profile: {
          ...profile,
          token_version: nextVersion,
        } as Prisma.InputJsonValue,
        updated_at: new Date(),
      },
    })
  })
}

export async function me(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: true,
      employees: {
        include: {
          department: true,
        },
      },
    },
  })
  if (!user) {
    throw new AppError(404, 'User not found')
  }
  return safeUser(user)
}

export async function register(input: z.infer<typeof registerSchema>, actorUserId?: string) {
  const existingUser = await prisma.user.findFirst({ where: { username: input.username } })
  if (existingUser) throw new AppError(409, 'Username already registered')

  const existingEmployee = await findEmployeeByEmail(input.email)
  if (existingEmployee) throw new AppError(409, 'Email already registered')

  // 1. Validate role with constants & database
  if (!Object.values(USER_ROLES).includes(input.role as typeof USER_ROLES[keyof typeof USER_ROLES])) {
    throw new AppError(400, `Vai trò '${input.role}' không hợp lệ. Cho phép: ${Object.values(USER_ROLES).join(', ')}`)
  }
  const roleRecord = await prisma.roles.findFirst({ where: { role_name: { equals: input.role, mode: 'insensitive' } } })
  if (!roleRecord) throw new AppError(400, `Vai trò '${input.role}' không tồn tại trong hệ thống`)

  // 2. Resolve departmentId
  const rawDeptId = input.departmentId ?? input.department_id
  let deptId: number | null = null
  if (rawDeptId !== undefined && rawDeptId !== null && rawDeptId !== '') {
    const dept = await findDepartmentByIdOrCode(rawDeptId)
    if (!dept) {
      throw new AppError(400, `Chức vụ / Phòng ban '${rawDeptId}' không tồn tại trong hệ thống`)
    }
    deptId = dept.id
  }

  // 3. Resolve positionId if input.position provided
  let posId: number | null = null
  if (input.position) {
    const foundPos = await findPositionByName(input.position)
    if (foundPos) {
      posId = foundPos.id
      if (!deptId) deptId = foundPos.departmentId
    }
  }

  // 4. Generate collision-free unique employee_code
  const finalCode = await generateUniqueEmployeeCode()

  return prisma.$transaction(async (tx) => {
    const employee = await createEmployee({
      employee_code: finalCode,
      full_name: input.name,
      email: input.email,
      positionId: posId,
      departmentId: deptId,
    }, tx)

    const user = await tx.user.create({
      data: {
        username: input.username,
        passwordHash: await bcrypt.hash(input.password, 12),
        role_id: roleRecord.id,
        employees: { connect: { id: employee.id } },
      },
      include: {
        roles: true,
        employees: {
          include: {
            department: true,
            position: true,
          },
        },
      },
    })

    // 4. Ghi audit log khi đăng ký tài khoản thành công
    await logAction({
      userId: actorUserId ?? user.id,
      action: 'REGISTER_USER',
      target_table: 'users',
      record_id: user.id,
      new_values: {
        username: user.username,
        role: roleRecord.role_name,
        employee_id: employee.id,
        employee_code: employee.employee_code,
        email: employee.email,
        department_id: deptId,
      },
    })

    const safe = safeUser(user)
    return { user: safe, accessToken: tokenFor(safe) }
  })
}

/**
 * Public Module API: Tìm User theo username (hỗ trợ transaction)
 */
export async function findAuthUserByUsername(username: string, tx?: Prisma.TransactionClient) {
  const client = tx ?? prisma
  return client.user.findFirst({ where: { username } })
}

/**
 * Public Module API: Tìm User theo ID (hỗ trợ transaction)
 */
export async function findAuthUserById(
  userId: string,
  options: { includeRoles: true },
  tx?: Prisma.TransactionClient
): Promise<(Prisma.UserGetPayload<{ include: { roles: true } }>) | null>
export async function findAuthUserById(
  userId: string,
  options?: { includeRoles?: boolean },
  tx?: Prisma.TransactionClient
): Promise<(Prisma.UserGetPayload<{ include: { roles?: boolean } }>) | null>
export async function findAuthUserById(
  userId: string,
  options?: { includeRoles?: boolean },
  tx?: Prisma.TransactionClient
) {
  const client = tx ?? prisma
  if (options?.includeRoles) {
    return client.user.findUnique({
      where: { id: userId },
      include: { roles: true },
    })
  }
  return client.user.findUnique({ where: { id: userId } })
}

/**
 * Public Module API: Tạo User mới (dành cho module employees khi tạo nhân viên)
 */
export async function createAuthUser(
  data: {
    username: string
    passwordHash: string
    role_id: number
    is_active?: boolean
  },
  tx?: Prisma.TransactionClient
) {
  const client = tx ?? prisma
  return client.user.create({ data })
}

/**
 * Public Module API: Cập nhật thông tin User (hỗ trợ transaction)
 */
export async function updateAuthUser(
  userId: string,
  data: Prisma.UserUpdateInput,
  tx?: Prisma.TransactionClient
) {
  const run = async (t: Prisma.TransactionClient) => {
    if (typeof (t as any).$executeRaw === 'function') {
      await (t as any).$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'user-auth:' + userId}))`
    }
    if (data.passwordHash) {
      const existing = await t.user.findUnique({ where: { id: userId }, select: { profile: true } })
      const p = (existing?.profile && typeof existing.profile === 'object') ? (existing.profile as Record<string, unknown>) : {}
      const tv = (typeof p.token_version === 'number' ? p.token_version : 1) + 1
      data.profile = {
        ...p,
        token_version: tv,
        password_changed_at: new Date().toISOString(),
      } as Prisma.InputJsonValue
    }
    return t.user.update({
      where: { id: userId },
      data,
    })
  }
  if (tx) return run(tx)
  return prisma.$transaction(run)
}

export type ActiveSessionClaims = {
  id: string
  role?: string
  username?: string
  tv?: number
  iat?: number
  exp?: number
  amr?: string[]
  [key: string]: unknown
}

export type ActiveSessionFailureReason =
  | 'INVALID_OR_EXPIRED_TOKEN'
  | 'INVALID_TOKEN_PAYLOAD'
  | 'USER_LOOKUP_FAILED'
  | 'ACCOUNT_UNAVAILABLE'
  | 'EMPLOYEE_INACTIVE'
  | 'FACE_SESSION_REVOKED'
  | 'TOKEN_REVOKED'
  | 'PASSWORD_CHANGED'

export type ActiveAuthUser = Omit<ReturnType<typeof safeUser>, 'avatar'> & {
  amr?: string[]
}

export type ActiveSessionSocketScope = {
  userId: string
  role: string
  employeeId?: string
  departmentId?: number | null
}

export type ActiveSessionResult =
  | {
    ok: true
    claims: ActiveSessionClaims
    authUser: ActiveAuthUser
    socketScope: ActiveSessionSocketScope
  }
  | {
    ok: false
    reason: ActiveSessionFailureReason
  }

/**
 * Đánh giá toàn bộ chính sách phiên (active, nhân viên, phiên khuôn mặt, token_version, password_changed_at)
 * cho MỘT token cụ thể dựa trên principal đã đọc từ DB.
 * Dùng chung cho cả HTTP (resolveActiveSession) và Socket.IO batch refresh (resolveActiveSessionsBatch).
 */
export function evaluateActiveSession(
  decoded: Partial<ActiveSessionClaims>,
  user: AuthScopeUser | null,
  hasFaceTemplate: boolean,
): ActiveSessionResult {
  if (!decoded?.id) {
    return { ok: false, reason: 'INVALID_TOKEN_PAYLOAD' }
  }

  if (!user || !user.is_active) {
    return { ok: false, reason: 'ACCOUNT_UNAVAILABLE' }
  }

  if (user.employees && (user.employees.status === 'TERMINATED' || user.employees.status === 'INACTIVE')) {
    return { ok: false, reason: 'EMPLOYEE_INACTIVE' }
  }

  const profile = (user.profile && typeof user.profile === 'object') ? (user.profile as Record<string, unknown>) : {}
  const currentTv = typeof profile.token_version === 'number' ? profile.token_version : 1
  const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 1

  const isFaceSession = Array.isArray(decoded.amr) && decoded.amr.includes('face')
  if (!faceSessionAllowed(decoded.amr, user.roles.role_name, env.FACE_LOGIN_ENABLED)) {
    return { ok: false, reason: 'FACE_SESSION_REVOKED' }
  }
  if (isFaceSession && (!user.employees?.id || user.employees.status !== 'ACTIVE' || !hasFaceTemplate)) {
    return { ok: false, reason: 'FACE_SESSION_REVOKED' }
  }

  if (tokenTv < currentTv) {
    return { ok: false, reason: 'TOKEN_REVOKED' }
  }

  if (profile.password_changed_at && decoded.iat) {
    const pwdTime = new Date(profile.password_changed_at as string).getTime()
    // 1000ms grace window for clock skew between iat (seconds) and Date ISO
    if (decoded.iat * 1000 < pwdTime - 1000) {
      return { ok: false, reason: 'PASSWORD_CHANGED' }
    }
  }

  const safe = safeUser(user)
  const { avatar: _avatar, ...authUser } = safe
  return {
    ok: true,
    claims: decoded as ActiveSessionClaims,
    authUser: { ...authUser, amr: decoded.amr },
    socketScope: {
      userId: user.id,
      role: safe.role,
      employeeId: user.employees?.id,
      departmentId: user.employees?.departmentId ?? null,
    },
  }
}

/**
 * Public Module API: Nguồn xác thực phiên dùng chung giữa HTTP middleware và Socket.IO.
 * Xác minh chữ ký/hạn JWT, đọc principal hiện hành theo claims đã xác thực và kiểm tra
 * toàn bộ chính sách thu hồi (active, nhân viên, phiên khuôn mặt, token_version, password_changed_at).
 */
export async function resolveActiveSession(token: string): Promise<ActiveSessionResult> {
  let decoded: Partial<ActiveSessionClaims>
  try {
    decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as Partial<ActiveSessionClaims>
  } catch {
    return { ok: false, reason: 'INVALID_OR_EXPIRED_TOKEN' }
  }

  if (!decoded?.id) {
    return { ok: false, reason: 'INVALID_TOKEN_PAYLOAD' }
  }

  let user: AuthScopeUser | null
  try {
    user = await readAuthUser(decoded.id)
  } catch {
    return { ok: false, reason: 'USER_LOOKUP_FAILED' }
  }

  let hasFaceTemplate = true
  const isFaceSession = Array.isArray(decoded.amr) && decoded.amr.includes('face')
  if (
    isFaceSession &&
    user?.is_active &&
    user.employees?.id &&
    user.employees.status === 'ACTIVE' &&
    faceSessionAllowed(decoded.amr, user.roles.role_name, env.FACE_LOGIN_ENABLED)
  ) {
    hasFaceTemplate = await authBiometrics().hasFaceLoginTemplate(user.employees.id)
  }

  return evaluateActiveSession(decoded, user, hasFaceTemplate)
}

/**
 * Public Module API: Batch dữ liệu DB dùng chung (readAuthUsers + batch face template khi cần),
 * nhưng xác minh chữ ký/hạn JWT và toàn bộ chính sách phiên ĐỘC LẬP cho từng token.
 */
export async function resolveActiveSessionsBatch(
  tokens: readonly (string | undefined)[],
): Promise<ActiveSessionResult[]> {
  if (tokens.length === 0) return []

  const results = new Array<ActiveSessionResult | null>(tokens.length).fill(null)
  const verified: Array<{ index: number; decoded: Partial<ActiveSessionClaims>; userId: string }> = []

  // Step 1: Verify JWT signature & expiration individually per token
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) {
      results[i] = { ok: false, reason: 'INVALID_TOKEN_PAYLOAD' }
      continue
    }
    try {
      const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as Partial<ActiveSessionClaims>
      if (!decoded?.id) {
        results[i] = { ok: false, reason: 'INVALID_TOKEN_PAYLOAD' }
      } else {
        verified.push({ index: i, decoded, userId: decoded.id })
      }
    } catch {
      results[i] = { ok: false, reason: 'INVALID_OR_EXPIRED_TOKEN' }
    }
  }

  if (verified.length === 0) {
    return results as ActiveSessionResult[]
  }

  // Step 2: Single batched DB read for all unique userIds (transient DB errors propagate so gateways abort emitting stale scopes without dropping live sockets)
  const usersById = await readAuthUsers(verified.map(item => item.userId))

  // Step 3: Optional single batched DB read for active face templates ONLY if any socket carries amr: ['face']
  const faceEmployeeIds: string[] = []
  for (const item of verified) {
    const user = usersById.get(item.userId) ?? null
    const isFaceSession = Array.isArray(item.decoded.amr) && item.decoded.amr.includes('face')
    if (
      isFaceSession &&
      user?.is_active &&
      user.employees?.id &&
      user.employees.status === 'ACTIVE' &&
      faceSessionAllowed(item.decoded.amr, user.roles.role_name, env.FACE_LOGIN_ENABLED)
    ) {
      faceEmployeeIds.push(user.employees.id)
    }
  }

  const activeFaceEmployeeIds = faceEmployeeIds.length > 0
    ? await authBiometrics().findActiveFaceLoginTemplateEmployeeIds(faceEmployeeIds)
    : new Set<string>()

  // Step 4: Evaluate full session policies independently for EVERY token
  for (const item of verified) {
    const user = usersById.get(item.userId) ?? null
    const empId = user?.employees?.id
    const hasFaceTemplate = empId ? activeFaceEmployeeIds.has(empId) : false
    results[item.index] = evaluateActiveSession(item.decoded, user, hasFaceTemplate)
  }

  return results as ActiveSessionResult[]
}

function httpSessionError(reason: ActiveSessionFailureReason): AppError {
  switch (reason) {
    case 'INVALID_OR_EXPIRED_TOKEN':
      return new AppError(401, 'Invalid or expired token')
    case 'INVALID_TOKEN_PAYLOAD':
      return new AppError(401, 'Invalid token payload')
    case 'USER_LOOKUP_FAILED':
      return new AppError(401, 'Invalid user ID in token')
    case 'ACCOUNT_UNAVAILABLE':
      return new AppError(401, 'Tài khoản người dùng đã bị khóa hoặc không tồn tại')
    case 'EMPLOYEE_INACTIVE':
      return new AppError(401, 'Tài khoản nhân viên không còn hoạt động')
    case 'FACE_SESSION_REVOKED':
      return AppError.unauthorized('Phiên đăng nhập khuôn mặt đã hết hiệu lực. Vui lòng đăng nhập bằng mật khẩu.')
    case 'TOKEN_REVOKED':
      return new AppError(401, 'Phiên đăng nhập đã hết hạn hoặc mật khẩu đã thay đổi. Vui lòng đăng nhập lại.')
    case 'PASSWORD_CHANGED':
      return new AppError(401, 'Mật khẩu đã thay đổi. Vui lòng đăng nhập lại.')
  }
}

/**
 * Public Module API: Xác thực token và lấy thông tin phiên đang hoạt động từ CSDL
 */
export async function verifyAndLoadActiveUser(token: string) {
  const session = await resolveActiveSession(token)
  if (!session.ok) {
    throw httpSessionError(session.reason)
  }
  return session.authUser
}

/**
 * Public Module API: Lấy Role mặc định cho nhân viên mới (EMPLOYEE)
 */
export async function getDefaultRole(tx?: Prisma.TransactionClient) {
  const client = tx ?? prisma
  return client.roles.findFirst({
    where: { role_name: { equals: 'EMPLOYEE', mode: 'insensitive' } },
  })
}

/**
 * Public Module API: Xóa tài khoản User (hỗ trợ transaction)
 */
export async function deleteAuthUser(userId: string, tx?: Prisma.TransactionClient) {
  const client = tx ?? prisma
  return client.user.delete({
    where: { id: userId },
  })
}

/**
 * Public Module API: Lấy ID của các Admin đang hoạt động (hỗ trợ transaction)
 */
export async function findActiveAdminUserIds(tx?: Prisma.TransactionClient): Promise<string[]> {
  const client = tx ?? prisma
  const admins = await client.user.findMany({
    where: { is_active: true, roles: { role_name: 'ADMIN' } },
    select: { id: true },
  })
  return admins.map((a: { id: string }) => a.id)
}

/**
 * Public Module API: Lấy ID của các Admin và Manager đang hoạt động (hỗ trợ transaction)
 */
export async function findActiveManagerAndAdminUserIds(tx?: Prisma.TransactionClient): Promise<string[]> {
  const client = tx ?? prisma
  const users = await client.user.findMany({
    where: { is_active: true, roles: { role_name: { in: ['ADMIN', 'MANAGER'] } } },
    select: { id: true },
  })
  return users.map((u: { id: string }) => u.id)
}

export async function findActiveManagerUserIdsByDepartment(
  departmentId: number,
  excludeEmployeeId?: string,
  tx?: Prisma.TransactionClient
): Promise<string[]> {
  const client = tx ?? prisma
  const managers = await client.user.findMany({
    where: {
      is_active: true,
      roles: { role_name: 'MANAGER' },
      employees: {
        departmentId,
        status: 'ACTIVE',
        ...(excludeEmployeeId ? { id: { not: excludeEmployeeId } } : {}),
      },
    },
    select: { id: true },
  })
  return managers.map(m => m.id)
}

export type ActiveAlertRecipient = {
  id: string
  role: string
  departmentId?: number | null
  status?: string | null
}

/**
 * Public Module API: Lấy danh sách người nhận cảnh báo hệ thống (Admin & Manager)
 */
export async function findActiveAlertRecipients(tx?: Prisma.TransactionClient): Promise<ActiveAlertRecipient[]> {
  const client = tx ?? prisma
  const users = await client.user.findMany({
    where: { is_active: true, roles: { role_name: { in: ['ADMIN', 'MANAGER'] } } },
    select: {
      id: true,
      roles: { select: { role_name: true } },
      employees: { select: { departmentId: true, status: true } },
    },
  })
  return users.map(u => ({
    id: u.id,
    role: u.roles.role_name,
    departmentId: u.employees?.departmentId ?? null,
    status: u.employees?.status ?? null,
  }))
}

