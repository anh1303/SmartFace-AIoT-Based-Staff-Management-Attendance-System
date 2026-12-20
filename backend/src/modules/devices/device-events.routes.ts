import { createHash, randomUUID } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { authenticate } from '../../middlewares/auth.middleware.js'
import { authorize } from '../../middlewares/rbac.middleware.js'
import { asyncHandler } from '../../middlewares/asyncHandler.js'
import { AppError } from '../../common/AppError.js'
import { authenticateFingerprintDevice } from '../biometrics/fingerprint.public.js'
import { get, triggerDeviceAction } from './device.service.js'
import { expireEventPhotos, fetchEventPhoto, storeEventPhoto } from './device-event-photo.js'

export const deviceEventRouter = Router({ mergeParams: true })
const eventId = z.string().regex(/^[a-zA-Z0-9_-]{8,120}$/)
const gateId = z.string().uuid()

deviceEventRouter.post('/capture/:event', asyncHandler(authenticateFingerprintDevice), asyncHandler(async (req, res) => {
  const event = eventId.parse(req.params.event)
  const device = String(req.params.id)
  const input = z.object({
    kind: z.enum(['attendance', 'gate']),
    jpeg: z.string().max(1400000).nullable(),
  }).parse(req.body)
  const key = input.kind === 'gate' ? `gate:${gateId.parse(event)}` : createHash('sha256').update(`${device}:${event}`).digest('hex')
  const [record] = input.kind === 'gate'
    ? await prisma.$queryRaw<{ at: Date }[]>`SELECT created_at AS at FROM gate_open_events WHERE id = ${event}::uuid
        AND device_name = ${device} AND status IN ('ACCEPTED', 'COMPLETE', 'UNCONFIRMED')`
    : await prisma.$queryRaw<{ at: Date }[]>`SELECT created_at AS at FROM attendance_logs
        WHERE event_key = ${key} AND status = 'VALID'`
  if (!record) throw AppError.notFound('Không tìm thấy sự kiện đã xác nhận')
  const status = await storeEventPhoto(key, record.at, input.jpeg)
  res.json({ success: true, data: { status } })
}))

deviceEventRouter.post('/gate/:event/status', asyncHandler(authenticateFingerprintDevice), asyncHandler(async (req, res) => {
  const id = gateId.parse(req.params.event)
  const status = z.enum(['ACCEPTED', 'COMPLETE', 'FAILED']).parse(req.body.status)
  const device = String(req.params.id)
  await prisma.$executeRaw`UPDATE gate_open_events SET status = ${status} WHERE id = ${id}::uuid AND device_name = ${device}
    AND (status IN ('REQUESTED','UNCONFIRMED') OR (status = 'ACCEPTED' AND ${status} <> 'ACCEPTED'))`
  res.json({ success: true })
}))

export const eventHistoryRouter = Router()
eventHistoryRouter.use(authenticate, authorize('ADMIN'))

eventHistoryRouter.post('/gate/:id', asyncHandler(async (req, res) => {
  const device = await get(gateId.parse(req.params.id))
  if (!device || device.status !== 'ONLINE') throw AppError.conflict('Thiết bị đang ngoại tuyến')
  const id = randomUUID()
  await prisma.$executeRaw`INSERT INTO gate_open_events (id, device_name, actor_id, actor_name)
    VALUES (${id}::uuid, ${device.name}, ${req.user!.id}::uuid, ${req.user!.username})`
  try {
    const result = await triggerDeviceAction(device.name, 'openGateOnce', { id, expires_at: Date.now() + 10000 })
    const status = result.success ? 'ACCEPTED' : 'FAILED'
    await prisma.$executeRaw`UPDATE gate_open_events SET status = ${status} WHERE id = ${id}::uuid AND status = 'REQUESTED'`
    res.json({ success: true, data: { id, status, ...(result.success ? {} : { message: result.message }) } })
  } catch {
    await prisma.$executeRaw`UPDATE gate_open_events SET status = 'UNCONFIRMED' WHERE id = ${id}::uuid AND status = 'REQUESTED'`
    res.json({ success: true, data: { id, status: 'UNCONFIRMED' } })
  }
}))

eventHistoryRouter.get('/gate/:id', asyncHandler(async (req, res) => {
  const id = gateId.parse(req.params.id)
  const [row] = await prisma.$queryRaw<{ status: string }[]>`SELECT status FROM gate_open_events WHERE id = ${id}::uuid`
  if (!row) throw AppError.notFound('Không tìm thấy lệnh mở cổng')
  res.json({ success: true, data: row })
}))

eventHistoryRouter.get('/', asyncHandler(async (req, res) => {
  const { kind, device, from, to, page } = z.object({
    kind: z.enum(['all', 'attendance', 'gate']).default('all'),
    device: z.string().max(100).default(''),
    from: z.string().datetime().default('1970-01-01T00:00:00.000Z'),
    to: z.string().datetime().default('9999-12-31T00:00:00.000Z'),
    page: z.coerce.number().int().min(1).max(10000).default(1),
  }).parse(req.query)
  const data = await prisma.$queryRaw`WITH events AS (
    SELECT a.id::text AS id, 'attendance'::text AS kind, a.event_key AS photo_key, a.event_time AS at,
      replace(coalesce(a.device_info, ''), 'device:', '') AS device, e.full_name AS actor,
      a.status, a.method, a.type AS action
    FROM attendance_logs a JOIN employees e ON e.id = a.employee_id
    WHERE ${kind} <> 'gate' AND a.event_time >= ${from}::timestamptz AND a.event_time < ${to}::timestamptz
    UNION ALL
    SELECT g.id::text, 'gate', 'gate:' || g.id::text, g.created_at, g.device_name, g.actor_name,
      g.status, 'WEB', 'OPEN_GATE'
    FROM gate_open_events g
    WHERE ${kind} <> 'attendance' AND g.created_at >= ${from}::timestamptz AND g.created_at < ${to}::timestamptz
  )
  SELECT events.*, CASE WHEN p.expires_at <= now() THEN 'EXPIRED' ELSE coalesce(p.status,'MISSING') END AS photo_status
  FROM events LEFT JOIN device_event_photos p ON p.event_key = events.photo_key
  WHERE (${device} = '' OR events.device = ${device})
  ORDER BY at DESC, kind, id DESC LIMIT 25 OFFSET ${(page - 1) * 25}`
  res.json({ success: true, data })
}))

eventHistoryRouter.get('/photo/:key', asyncHandler(async (req, res) => {
  const key = z.string().regex(/^(?:[a-f0-9]{64}|gate:[a-f0-9-]{36})$/).parse(req.params.key)
  const photo = await fetchEventPhoto(key)
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' }).send(photo)
}))

export function startEventPhotoCleanup() {
  const run = () => void expireEventPhotos().catch(error => console.error('[event-photo] cleanup:', error?.code || error?.name))
  const timer = setInterval(run, 60 * 60 * 1000)
  timer.unref()
  run()
}
