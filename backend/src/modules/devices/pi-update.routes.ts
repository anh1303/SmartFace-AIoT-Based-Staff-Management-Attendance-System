import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { AppError } from '../../common/AppError.js'
import { authenticate } from '../../middlewares/auth.middleware.js'
import { authorize } from '../../middlewares/rbac.middleware.js'
import { asyncHandler } from '../../middlewares/asyncHandler.js'
import { authenticateFingerprintDevice } from '../biometrics/fingerprint.public.js'
import { getPiBundle, getPiRelease, listPiReleases, piVersion } from './pi-release.js'

export const piUpdateAdmin = Router()
export const piUpdateDevice = Router({ mergeParams: true })
piUpdateAdmin.use(authenticate, authorize('ADMIN'))
piUpdateDevice.use(asyncHandler(authenticateFingerprintDevice))

const active = ['QUEUED', 'DOWNLOADING', 'READY', 'INSTALLING']
const available = ['QUEUED', 'DOWNLOADING', 'READY']
const version = z.union([piVersion, z.literal('initial')])
const jobId = z.string().uuid()
const name = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const maxBytes = 64 * 1024 * 1024
type Job = { id: string; version: string; status: string; rollback: boolean; scheduled_at: Date | null; expires_at: Date }
type State = { current_version: string; previous_version: string | null; last_seen: Date }

async function expire(device: string) {
  await prisma.$executeRaw`UPDATE pi_update_jobs SET status = 'EXPIRED'
    WHERE device_name = ${device} AND status = ANY(${available}::text[])
    AND (expires_at <= now() OR (scheduled_at IS NULL AND NOT EXISTS
      (SELECT 1 FROM pi_update_devices WHERE device_name = ${device} AND last_seen > now() - interval '30 seconds')))`
}
piUpdateAdmin.get('/:id', asyncHandler(async (req, res) => {
  const id = name.parse(req.params.id)
  await expire(id)
  const [state] = await prisma.$queryRaw<State[]>`SELECT * FROM pi_update_devices WHERE device_name = ${id}`
  const jobs = await prisma.$queryRaw`SELECT id, version, rollback, scheduled_at, expires_at, status, bytes, total, message, created_at
    FROM pi_update_jobs WHERE device_name = ${id} ORDER BY created_at DESC LIMIT 10`
  res.json({ success: true, data: { state, online: !!state && Date.now() - +state.last_seen < 30000, jobs, releases: listPiReleases() } })
}))

piUpdateAdmin.post('/:id', asyncHandler(async (req, res) => {
  const id = name.parse(req.params.id)
  const input = z.object({
    version: piVersion.optional(), rollback: z.boolean().default(false), scheduledAt: z.string().datetime().optional(),
  }).parse(req.body)
  if (input.rollback && input.scheduledAt) throw AppError.badRequest('Quay lui chỉ thực hiện ngay')
  const scheduled = input.scheduledAt ? new Date(input.scheduledAt) : null
  if (scheduled && +scheduled <= Date.now()) throw AppError.badRequest('Giờ hẹn phải ở tương lai')
  await expire(id)
  const [state] = await prisma.$queryRaw<State[]>`SELECT * FROM pi_update_devices WHERE device_name = ${id}`
  if (!state || (!scheduled && Date.now() - +state.last_seen >= 30000)) throw AppError.conflict('Pi chưa thiết lập cập nhật hoặc đang offline')
  const target = input.rollback ? state.previous_version : input.version
  const release = target && !input.rollback ? getPiRelease(target) : null
  if (!target || (!input.rollback && !release) || target === state.current_version) throw AppError.badRequest('Phiên bản đích không khả dụng')
  const job = randomUUID()
  const expires = scheduled ? new Date(+scheduled + 300000) : new Date(Date.now() + 15 * 60000)
  const inserted = await prisma.$executeRaw`INSERT INTO pi_update_jobs
    (id,device_name,actor_id,version,rollback,scheduled_at,expires_at,total) VALUES
    (${job}::uuid,${id},${req.user!.id}::uuid,${target},${input.rollback},${scheduled},${expires},${release?.manifest.bytes ?? 0})
    ON CONFLICT DO NOTHING`
  if (!inserted) throw AppError.conflict('Pi đã có tác vụ cập nhật')
  res.status(201).json({ success: true, data: { id: job } })
}))

piUpdateAdmin.patch('/:id/:job', asyncHandler(async (req, res) => {
  const id = name.parse(req.params.id)
  const job = jobId.parse(req.params.job)
  const { scheduledAt, cancel } = z.object({ scheduledAt: z.string().datetime().optional(), cancel: z.literal(true).optional() })
    .refine(v => !!v.scheduledAt !== !!v.cancel).parse(req.body)
  await expire(id)
  let changed: number
  if (cancel) {
    changed = await prisma.$executeRaw`UPDATE pi_update_jobs SET status = 'CANCELLED'
      WHERE id = ${job}::uuid AND device_name = ${id} AND status = ANY(${available}::text[])`
  } else {
    const date = new Date(scheduledAt!)
    if (+date <= Date.now()) throw AppError.badRequest('Giờ hẹn phải ở tương lai')
    changed = await prisma.$executeRaw`UPDATE pi_update_jobs SET scheduled_at = ${date}, expires_at = ${new Date(+date + 300000)}
      WHERE id = ${job}::uuid AND device_name = ${id} AND status = ANY(${available}::text[]) AND scheduled_at IS NOT NULL`
  }
  if (!changed) throw AppError.conflict('Tác vụ đã hết hạn hoặc đang cài')
  res.json({ success: true })
}))

piUpdateDevice.post('/poll', asyncHandler(async (req, res) => {
  const id = name.parse(req.params.id)
  const { current, previous } = z.object({ current: version, previous: version.nullable() }).parse(req.body)
  await expire(id)
  await prisma.$executeRaw`INSERT INTO pi_update_devices (device_name, current_version, previous_version)
    VALUES (${id},${current},${previous}) ON CONFLICT (device_name) DO UPDATE SET
    current_version = EXCLUDED.current_version, previous_version = EXCLUDED.previous_version, last_seen = now()`
  const [job] = await prisma.$queryRaw<Job[]>`SELECT id, version, status, rollback, scheduled_at, expires_at FROM pi_update_jobs
    WHERE device_name = ${id} AND status = ANY(${active}::text[]) LIMIT 1`
  const release = job && !job.rollback ? getPiRelease(job.version) : null
  res.json({ success: true, data: { job: job && (job.rollback || release) ? job : null,
    manifest: release?.manifest64, signature: release?.signature } })
}))

piUpdateDevice.get('/:job/bundle', asyncHandler(async (req, res) => {
  const id = name.parse(req.params.id)
  const job = jobId.parse(req.params.job)
  await expire(id)
  const [row] = await prisma.$queryRaw<Job[]>`SELECT * FROM pi_update_jobs WHERE id = ${job}::uuid
    AND device_name = ${id} AND expires_at > now() AND status = ANY(${available}::text[]) AND NOT rollback`
  const release = row && getPiRelease(row.version)
  if (!release) throw AppError.notFound('Gói không khả dụng')
  res.sendFile(resolve(await getPiBundle(release)), { cacheControl: false, acceptRanges: false, headers: { 'Cache-Control': 'no-store' } })
}))

piUpdateDevice.post('/:job/progress', asyncHandler(async (req, res) => {
  const id = name.parse(req.params.id)
  const job = jobId.parse(req.params.job)
  const input = z.object({
    status: z.enum(['DOWNLOADING', 'READY', 'INSTALLING', 'COMPLETE', 'FAILED', 'ROLLED_BACK']),
    bytes: z.number().int().min(0).max(maxBytes).default(0),
    message: z.string().max(250).nullable().default(null),
  }).parse(req.body)
  await expire(id)
  const changed = await prisma.$executeRaw`UPDATE pi_update_jobs
    SET status = ${input.status}, bytes = greatest(bytes, least(total, ${input.bytes})), message = ${input.message}
    WHERE id = ${job}::uuid AND device_name = ${id} AND (
      (${input.status} IN ('DOWNLOADING','READY','FAILED') AND status = ANY(${available}::text[]) AND expires_at > now())
      OR (${input.status} = 'INSTALLING' AND status = 'READY' AND expires_at > now()
        AND (scheduled_at IS NULL OR scheduled_at <= now()))
      OR (${input.status} IN ('COMPLETE','FAILED','ROLLED_BACK') AND status = 'INSTALLING')
      OR (${input.status} IN ('COMPLETE','FAILED','ROLLED_BACK') AND status = ${input.status})
    )`
  if (!changed) throw AppError.conflict('Tác vụ không còn ở giai đoạn này')
  await prisma.$executeRaw`UPDATE pi_update_devices SET last_seen = now() WHERE device_name = ${id}`
  res.json({ success: true })
}))
