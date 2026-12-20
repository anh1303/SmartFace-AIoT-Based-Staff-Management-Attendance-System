import { createHash } from 'node:crypto'
import { prisma } from '../../config/database.js'
import { AppError } from '../../common/AppError.js'

function cloud() {
  const raw = process.env.CLOUDINARY_URL
  if (!raw) throw new Error('CLOUDINARY_URL is missing')
  const url = new URL(raw)
  if (url.protocol !== 'cloudinary:' || !/^[a-z0-9_-]+$/i.test(url.hostname) || !url.username || !url.password) {
    throw new Error('Invalid CLOUDINARY_URL')
  }
  const key = decodeURIComponent(url.username)
  const secret = decodeURIComponent(url.password)
  const base = `https://api.cloudinary.com/v1_1/${url.hostname}/image`
  return { key, secret, base }
}

function signed(values: Record<string, string>) {
  const { key, secret, base } = cloud()
  const params = new URLSearchParams(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)))
  const message = [...params].map(([k, v]) => `${k}=${v}`).join('&')
  params.set('signature', createHash('sha256').update(message + secret).digest('hex'))
  params.set('api_key', key)
  return { base, params }
}

export async function storeEventPhoto(key: string, at: Date, jpeg: string | null) {
  const bytes = jpeg ? Buffer.from(jpeg, 'base64') : null
  if (bytes && (bytes.length > 1024 * 1024 || bytes.length < 4
      || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)) {
    throw AppError.badRequest('Ảnh phải là JPEG tối đa 1 MB')
  }
  const expires = new Date(+at + 30 * 86400000)
  if (+expires <= Date.now()) return 'EXPIRED'
  const asset = 'smartface-events/' + key.replace(':', '-')
  const status = bytes ? 'PENDING' : 'MISSING'
  const changed = await prisma.$executeRaw`INSERT INTO device_event_photos (event_key,status,public_id,expires_at)
    VALUES (${key},${status},${bytes ? asset : null},${expires}) ON CONFLICT DO NOTHING`
  if (!changed || !bytes) return status

  let outcome = 'FAILED'
  try {
    const { base, params } = signed({
      public_id: asset, type: 'authenticated', overwrite: 'false', timestamp: String(Math.floor(Date.now() / 1000)),
    })
    const payload = new FormData()
    for (const [k, v] of params) payload.set(k, v)
    payload.set('file', new Blob([Uint8Array.from(bytes)], { type: 'image/jpeg' }), 'event.jpg')
    const response = await fetch(base + '/upload', { method: 'POST', body: payload, signal: AbortSignal.timeout(12000) })
    if (response.ok) {
      const result = await response.json() as { public_id?: string; type?: string }
      if (result.public_id === asset && result.type === 'authenticated') outcome = 'READY'
    }
  } catch {
    console.warn('[event-photo] Upload failed')
  }
  await prisma.$executeRaw`UPDATE device_event_photos SET status = ${outcome} WHERE event_key = ${key}`
  return outcome
}

export async function fetchEventPhoto(key: string) {
  const [row] = await prisma.$queryRaw<{ public_id: string }[]>`SELECT public_id FROM device_event_photos
    WHERE event_key = ${key} AND status = 'READY' AND expires_at > now()`
  if (!row) throw AppError.notFound('Ảnh không còn khả dụng')
  const { base, params } = signed({
    public_id: row.public_id, type: 'authenticated', format: 'jpg',
    timestamp: String(Math.floor(Date.now() / 1000)), expires_at: String(Math.floor(Date.now() / 1000) + 60),
  })
  const response = await fetch(`${base}/download?${params}`, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new AppError(502, 'Không đọc được ảnh lưu trữ')
  return Buffer.from(await response.arrayBuffer())
}

export async function expireEventPhotos() {
  await prisma.$executeRaw`UPDATE device_event_photos SET status = 'FAILED'
    WHERE status = 'PENDING' AND created_at < now() - interval '5 minutes'`
  const rows = await prisma.$queryRaw<{ event_key: string; public_id: string | null }[]>`SELECT event_key, public_id
    FROM device_event_photos WHERE expires_at <= now() AND status <> 'EXPIRED' ORDER BY expires_at LIMIT 100`
  for (const row of rows) {
    if (row.public_id) {
      const { base, params } = signed({
        public_id: row.public_id, type: 'authenticated', invalidate: 'true', timestamp: String(Math.floor(Date.now() / 1000)),
      })
      const response = await fetch(base + '/destroy', { method: 'POST', body: params, signal: AbortSignal.timeout(10000) })
      if (!response.ok) continue
      const result = await response.json() as { result?: string }
      if (!['ok', 'not found'].includes(result.result || '')) continue
    }
    await prisma.$executeRaw`UPDATE device_event_photos SET status = 'EXPIRED', public_id = NULL WHERE event_key = ${row.event_key}`
  }
}
