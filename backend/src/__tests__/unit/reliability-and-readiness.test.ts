import { beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { prisma } from '../../config/database.js'
import { app } from '../../app.js'
import * as departmentService from '../../modules/employees/departments/department.service.js'
import * as positionService from '../../modules/employees/positions/position.service.js'
import * as attendanceService from '../../modules/attendance/attendance.service.js'
import * as auditLogs from '../../modules/audit-logs/public.js'

describe('Backend reliability, readiness, transactions, and pagination caps', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('GET /ready returns 200 when database responds and 503 without leaking DSN on failure', async () => {
    const queryRawSpy = vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ '?column?': 1 }] as never)
    const okRes = await request(app).get('/ready')
    expect(okRes.status).toBe(200)
    expect(okRes.body.success).toBe(true)
    expect(okRes.body.data.status).toBe('ready')
    expect(queryRawSpy).toHaveBeenCalledTimes(1)

    queryRawSpy.mockRejectedValueOnce(new Error('postgresql://secret_user:secret_pass@neon.tech/prod refused'))
    const failRes = await request(app).get('/ready')
    expect(failRes.status).toBe(503)
    expect(failRes.body.code).toBe('NOT_READY')
    expect(JSON.stringify(failRes.body)).not.toContain('secret_pass')
    expect(JSON.stringify(failRes.body)).not.toContain('postgresql://')
  })

  it('deleteDepartment executes unlinking and deletion atomically inside prisma.$transaction', async () => {
    const txMock = {
      department: {
        findUnique: vi.fn().mockResolvedValue({
          id: 5,
          name: 'QA',
          department_code: 'DEPT_QA',
          employees: [{ id: 'emp-1' }],
          positions: [{ id: 10 }],
        }),
        findFirst: vi.fn().mockResolvedValue({ id: 1 }),
        delete: vi.fn().mockResolvedValue({ id: 5 }),
      },
      employee: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      position: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn(),
      },
    }

    const txSpy = vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) => fn(txMock))
    vi.spyOn(auditLogs, 'logAction').mockResolvedValue(undefined as never)

    const result = await departmentService.deleteDepartment(5, 'admin-1')
    expect(result).toEqual({ success: true })
    expect(txSpy).toHaveBeenCalledTimes(1)
    expect(txMock.employee.updateMany).toHaveBeenCalledWith({
      where: { departmentId: 5 },
      data: { departmentId: null },
    })
    expect(txMock.position.updateMany).toHaveBeenCalledWith({
      where: { departmentId: 5 },
      data: { departmentId: 1 },
    })
    expect(txMock.department.delete).toHaveBeenCalledWith({ where: { id: 5 } })
  })

  it('deletePosition executes unlinking and deletion atomically inside prisma.$transaction', async () => {
    const txMock = {
      position: {
        findUnique: vi.fn().mockResolvedValue({
          id: 10,
          name: 'Tester',
          position_code: 'POS_QA',
          employees: [{ id: 'emp-1' }],
        }),
        delete: vi.fn().mockResolvedValue({ id: 10 }),
      },
      employee: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    }

    const txSpy = vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) => fn(txMock))
    vi.spyOn(auditLogs, 'logAction').mockResolvedValue(undefined as never)

    const result = await positionService.deletePosition(10, 'admin-1')
    expect(result).toEqual({ success: true })
    expect(txSpy).toHaveBeenCalledTimes(1)
    expect(txMock.employee.updateMany).toHaveBeenCalledWith({
      where: { positionId: 10 },
      data: { positionId: null },
    })
    expect(txMock.position.delete).toHaveBeenCalledWith({ where: { id: 10 } })
  })

  it('attendance list ignores unbounded limit=all and caps take at 200 (or 5000 for fetchAllPages)', async () => {
    const findManySpy = vi.spyOn(prisma.attendance_logs, 'findMany').mockResolvedValue([] as never)

    await attendanceService.list({ limit: 'all', all: 'true' }, { id: 'admin-1', role: 'ADMIN' })
    expect(findManySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        take: 50,
      })
    )

    await attendanceService.list({ limit: '99999' }, { id: 'admin-1', role: 'ADMIN' })
    expect(findManySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        take: 200,
      })
    )

    await attendanceService.list({ fetchAllPages: 'true', limit: '99999' }, { id: 'admin-1', role: 'ADMIN' })
    expect(findManySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        take: 5000,
      })
    )
  })
})
