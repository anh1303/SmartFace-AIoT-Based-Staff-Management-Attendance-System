import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import { app } from '../../app.js'
import * as authService from '../../modules/auth/auth.service.js'

vi.mock('../../modules/auth/auth.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../modules/auth/auth.service.js')>()
  return {
    ...actual,
    login: vi.fn(),
    logout: vi.fn(),
    me: vi.fn(),
    register: vi.fn(),
    verifyAndLoadActiveUser: vi.fn(),
  }
})

describe('Unit & Security Test: Auth Cookie Behavior (auth-cookie.test.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const mockUser = {
    id: 'usr-123',
    username: 'admin_test',
    role: 'ADMIN',
    role_name: 'ADMIN',
    is_manager: true,
    employee_id: 'NV-001',
    employeeId: 'NV-001',
    full_name: 'Admin Test',
    email: 'admin@test.com',
    position: 'Manager',
    positionId: 1,
    department: 'IT',
    departmentId: 1,
    department_id: 1,
    avatar: '',
  }

  const mockToken = 'mocked.jwt.access.token.string'

  describe('1. POST /api/auth/login - Token Leakage & Cookie Security', () => {
    it('Đăng nhập trả cookie HttpOnly và giữ token khỏi JSON body', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        user: mockUser,
        accessToken: mockToken,
      })

      const res = await request(app)
        .post('/api/auth/login')
        .send({ identifier: 'admin_test', password: 'Password123!' })

      expect(res.status).toBe(200)
      expect(res.body.success).toBe(true)

      // Kiểm tra Set-Cookie header có xuất hiện
      const rawCookies = res.headers['set-cookie']
      expect(rawCookies).toBeDefined()
      const cookies = Array.isArray(rawCookies) ? rawCookies : [String(rawCookies)]

      const tokenCookie = cookies.find((c) => c.startsWith('token='))
      expect(tokenCookie).toBeDefined()
      expect(tokenCookie).toContain(`token=${mockToken}`)

      // Kiểm tra thuộc tính bảo mật HttpOnly (chống XSS)
      expect(tokenCookie?.toLowerCase()).toContain('httponly')
      // Kiểm tra thuộc tính Path=/
      expect(tokenCookie?.toLowerCase()).toContain('path=/')

      expect(res.body.data.user).toBeDefined()
      expect(res.body.data.user.username).toBe('admin_test')

      expect(res.body.data.token).toBeUndefined()
      expect(res.body.data.accessToken).toBeUndefined()

      expect(JSON.stringify(res.body)).not.toContain(mockToken)
    })
  })

  describe('2. POST /api/auth/logout - Clear Cookie', () => {
    it('Đăng xuất thành công sẽ xóa sạch (clear) Cookie "token"', async () => {
      const res = await request(app).post('/api/auth/logout')

      expect(res.status).toBe(200)
      expect(res.body.success).toBe(true)
      expect(res.body.message).toMatch(/Logged out/i)

      const rawCookies = res.headers['set-cookie']
      expect(rawCookies).toBeDefined()
      const cookies = Array.isArray(rawCookies) ? rawCookies : [String(rawCookies)]

      const tokenCookie = cookies.find((c) => c.startsWith('token='))
      expect(tokenCookie).toBeDefined()

      // Express res.clearCookie('token') đặt giá trị rỗng hoặc ngày hết hạn trong quá khứ (Epoch / Max-Age=0)
      const isCleared =
        tokenCookie?.includes('token=;') ||
        tokenCookie?.includes('Expires=Thu, 01 Jan 1970') ||
        tokenCookie?.includes('Max-Age=0')

      expect(isCleared).toBe(true)
    })

    it('Đăng xuất khi đang đăng nhập phải gọi thu hồi token server-side và token cũ bị từ chối sau khi token_version tăng', async () => {
      vi.mocked(authService.verifyAndLoadActiveUser).mockResolvedValue({
        id: 'usr-123',
        role: 'ADMIN',
        employeeId: 'NV-001',
        amr: ['pwd'],
      } as any)
      vi.mocked(authService.logout).mockResolvedValue(undefined)

      const res = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', [`token=${mockToken}`])

      expect(res.status).toBe(200)
      expect(authService.logout).toHaveBeenCalledWith('usr-123')

      // Xác minh token cũ mang tv: 1 bị evaluateActiveSession từ chối khi DB đã nâng token_version lên 2
      const sessionEval = authService.evaluateActiveSession(
        { id: 'usr-123', tv: 1, amr: ['pwd'] },
        {
          id: 'usr-123',
          is_active: true,
          profile: { token_version: 2 },
          roles: { role_name: 'ADMIN' },
          employees: { id: 'emp-1', status: 'ACTIVE', departmentId: 1 },
        } as any,
        false,
      )
      expect(sessionEval).toEqual({ ok: false, reason: 'TOKEN_REVOKED' })
    })

    it('Nếu thu hồi phiên trong DB thất bại, giữ cookie và trả 503 để người dùng thử lại và thu hồi triệt để', async () => {
      vi.mocked(authService.verifyAndLoadActiveUser).mockResolvedValue({
        id: 'usr-123',
        role: 'ADMIN',
        employeeId: 'NV-001',
        amr: ['pwd'],
      } as any)
      vi.mocked(authService.logout).mockRejectedValue(new Error('DB connection lost'))

      const res = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', [`token=${mockToken}`])

      expect(res.status).toBe(503)
      expect(res.body.success).toBe(false)
      const rawCookies = res.headers['set-cookie']
      const cookies = rawCookies ? (Array.isArray(rawCookies) ? rawCookies : [String(rawCookies)]) : []
      expect(cookies.some((c) => c.startsWith('token=;'))).toBe(false)
    })
  })
})
