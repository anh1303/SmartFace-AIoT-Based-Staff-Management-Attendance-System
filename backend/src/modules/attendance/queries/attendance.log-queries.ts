import { prisma } from '../../../config/database.js'
import { getEmployeeNearShifts } from '../../shifts/public.js'
import { canPairAttendance, MAX_PAIR_MS, vnDay } from '../attendance.policy.js'

export async function findAttendanceLogByEventKey(eventKey: string) {
  return prisma.attendance_logs.findUnique({ where: { event_key: eventKey } })
}

export async function findRecentValidAttendanceLog(employeeId: string, sinceDate: Date, untilDate: Date) {
  return prisma.attendance_logs.findFirst({
    where: { employee_id: employeeId, status: 'VALID', event_time: { gte: sinceDate, lte: untilDate } },
    orderBy: [{ event_time: 'desc' }, { id: 'desc' }],
  })
}

export async function resolveAutomaticAttendanceMode(employeeId: string, previous: { type: string; event_time: Date } | null, capturedAt: Date) {
  if (previous?.type !== 'CHECK_IN') return 'CHECK_IN'
  if (vnDay(previous.event_time) === vnDay(capturedAt)) return 'CHECK_OUT'
  const shifts = await getEmployeeNearShifts(employeeId, new Date(`${vnDay(capturedAt)}T00:00:00Z`), MAX_PAIR_MS)
  const schedule = shifts.map(shift => ({
    ...shift,
    start_time: shift.start_time ?? shift.work_shifts.start_time,
    end_time: shift.end_time ?? shift.work_shifts.end_time,
  }))
  return canPairAttendance(previous.event_time, capturedAt, schedule) ? 'CHECK_OUT' : 'CHECK_IN'
}
