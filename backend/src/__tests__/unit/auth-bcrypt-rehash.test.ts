import { describe, it, expect, vi, beforeEach } from 'vitest'
import bcrypt from 'bcryptjs'

const mockFindFirst = vi.fn()
const mockUpdateMany = vi.fn()

vi.mock('../../config/database.js', () => ({
  prisma: {
    user: {
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
    },
  },
}))

import { login } from '../../modules/auth/auth.service.js'

describe('Auth login transparent bcrypt rehash CAS protection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('nâng cấp hash cost 10 lên cost 12 bằng updateMany có điều kiện passwordHash cũ (không ghi đè mật khẩu vừa đổi)', async () => {
    const legacyHash = await bcrypt.hash('OldPass123!', 10)
    mockFindFirst.mockResolvedValue({
      id: 'usr-legacy-1',
      username: 'legacy_user',
      passwordHash: legacyHash,
      is_active: true,
      profile: { token_version: 1 },
      roles: { role_name: 'EMPLOYEE' },
      employees: {
        id: 'emp-1',
        employee_code: 'NV-001',
        full_name: 'Legacy User',
        email: 'legacy@example.com',
        status: 'ACTIVE',
        department: { id: 1, name: 'IT' },
        position: { id: 1, name: 'Dev' },
      },
    })
    // Giả lập mật khẩu đã bị đổi đồng thời trước khi updateMany chạy -> count: 0 (không ghi đè)
    mockUpdateMany.mockResolvedValue({ count: 0 })

    const res = await login({ identifier: 'legacy_user', password: 'OldPass123!' })

    expect(res.user.id).toBe('usr-legacy-1')
    expect(mockUpdateMany).toHaveBeenCalledTimes(1)
    const callArg = mockUpdateMany.mock.calls[0][0] as {
      where: { id: string; passwordHash: string }
      data: { passwordHash: string }
    }
    expect(callArg.where).toEqual({ id: 'usr-legacy-1', passwordHash: legacyHash })
    expect(bcrypt.getRounds(callArg.data.passwordHash)).toBe(12)
    expect(await bcrypt.compare('OldPass123!', callArg.data.passwordHash)).toBe(true)
  })
})
