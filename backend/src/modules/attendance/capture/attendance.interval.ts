import type { Prisma } from '@prisma/client'
import { prisma } from '../../../config/database.js'
import { env } from '../../../config/env.js'

export const defaultAttendanceInterval = () => env.ATTENDANCE_MIN_EVENT_INTERVAL_SECONDS ?? 600

export async function readAttendanceInterval(db: Pick<Prisma.TransactionClient, '$queryRaw'> = prisma) {
  const [setting] = await db.$queryRaw<{ seconds: number }[]>`SELECT seconds FROM attendance_interval_setting WHERE id = 1`
  return setting?.seconds ?? defaultAttendanceInterval()
}

/** One interval per employee, shared by CHECK_IN and CHECK_OUT. */
export function attendanceIntervalRemaining(createdAt: Date | string | null | undefined, now = Date.now(), seconds = defaultAttendanceInterval()) {
  const acceptedAt = createdAt ? +new Date(createdAt) : NaN
  return Number.isFinite(acceptedAt) ? Math.max(0, Math.ceil((acceptedAt + seconds * 1000 - now) / 1000)) : 0
}

export const attendanceIntervalMessage = (seconds: number) => `Lượt điểm danh gần đây đã được ghi nhận. Bỏ qua lượt quét lặp; vui lòng chờ ${seconds}s trước lần điểm danh tiếp theo.`
