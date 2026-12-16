import crypto from 'crypto'
import { getMqttClient } from '../../../config/mqtt.js'
import { claimReplayKeyInRedis } from '../../../config/redis.js'
import { env } from '../../../config/env.js'
import { eventBus } from '../../../common/event-bus.js'
import * as deviceService from '../device.service.js'
import { logger } from '../../../common/logger.js'

const mqttSecLogger = logger.child('MQTT:Security')
const mqttHandlerLogger = logger.child('MQTT:Handler')

const MAX_TIME_DRIFT_MS = 5 * 60 * 1000
const MAX_REPLAY_CACHE_ENTRIES = 10_000
const seenMqttMessages = new Map<string, number>()

function pruneReplayCache(now: number) {
  for (const [key, expiresAt] of seenMqttMessages) {
    if (expiresAt <= now) {
      seenMqttMessages.delete(key)
    }
  }
  while (seenMqttMessages.size >= MAX_REPLAY_CACHE_ENTRIES) {
    const oldestKey = seenMqttMessages.keys().next().value
    if (oldestKey === undefined) break
    seenMqttMessages.delete(oldestKey)
  }
}

export function clearMqttReplayCache() {
  seenMqttMessages.clear()
}

export function createMqttDeviceSignature(deviceId: string, employeeId: string, timestamp: number): string {
  const message = `${deviceId}:${employeeId}:${timestamp}`
  return crypto.createHmac('sha256', env.MQTT_DEVICE_SECRET).update(message).digest('hex')
}

export function verifyMqttDeviceSignature(
  deviceId: string,
  employeeId: string,
  timestamp: number,
  signature: string,
  options?: { trackReplay?: boolean },
): boolean {
  if (!timestamp || !signature) return false

  // Chống Replay Attack: Thời gian gửi tin nhắn không được quá 5 phút (300.000 ms)
  const now = Date.now()
  const numericTimestamp = Number(timestamp)
  if (!Number.isFinite(numericTimestamp) || Math.abs(now - numericTimestamp) > MAX_TIME_DRIFT_MS) {
    mqttSecLogger.warn(`Phát hiện Replay Attack hoặc lệch thời gian từ thiết bị ${deviceId}: ${now - numericTimestamp}ms`)
    return false
  }

  const expectedSignature = createMqttDeviceSignature(deviceId, employeeId, numericTimestamp)

  let valid: boolean
  try {
    const actualBuf = Buffer.from(signature, 'hex')
    const expectedBuf = Buffer.from(expectedSignature, 'hex')
    valid = actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf)
  } catch {
    return false
  }
  if (!valid) return false

  if (options?.trackReplay) {
    pruneReplayCache(now)
    const replayKey = `${deviceId}:${employeeId}:${numericTimestamp}:${signature.toLowerCase()}`
    if (seenMqttMessages.has(replayKey)) {
      mqttSecLogger.warn(`Phát hiện bản tin MQTT bị replay từ thiết bị ${deviceId}`)
      return false
    }
    seenMqttMessages.set(replayKey, Math.max(now, numericTimestamp) + MAX_TIME_DRIFT_MS)
  }

  return true
}

/**
 * Multi-replica safe MQTT verifier: uses atomic Redis SET NX PX when REDIS_URL is configured,
 * and falls back to the in-process replay cache with full future-skew TTL coverage.
 */
export async function verifyMqttDeviceSignatureAsync(
  deviceId: string,
  employeeId: string,
  timestamp: number,
  signature: string,
  options?: { trackReplay?: boolean; redisClient?: Parameters<typeof claimReplayKeyInRedis>[2] },
): Promise<boolean> {
  const validSignature = verifyMqttDeviceSignature(deviceId, employeeId, timestamp, signature, {
    trackReplay: false,
  })
  if (!validSignature) return false
  if (!options?.trackReplay) return true

  const now = Date.now()
  const numericTimestamp = Number(timestamp)
  const expiresAt = Math.max(now, numericTimestamp) + MAX_TIME_DRIFT_MS
  const ttlMs = Math.max(1000, expiresAt - now)
  const replayKey = `mqtt:replay:${deviceId}:${employeeId}:${numericTimestamp}:${signature.toLowerCase()}`

  const redisClaim = await claimReplayKeyInRedis(replayKey, ttlMs, options.redisClient)
  if (redisClaim === 'duplicate') {
    mqttSecLogger.warn(`Phát hiện bản tin MQTT bị replay (Redis) từ thiết bị ${deviceId}`)
    return false
  }
  if (redisClaim === 'claimed') {
    return true
  }

  // Fallback to local process replay cache when Redis is not configured or unavailable
  pruneReplayCache(now)
  const localKey = `${deviceId}:${employeeId}:${numericTimestamp}:${signature.toLowerCase()}`
  if (seenMqttMessages.has(localKey)) {
    mqttSecLogger.warn(`Phát hiện bản tin MQTT bị replay từ thiết bị ${deviceId}`)
    return false
  }
  seenMqttMessages.set(localKey, expiresAt)
  return true
}

let isRegistered = false

export function registerDeviceMqttHandlers() {
  const client = getMqttClient()
  if (!client) return

  if (isRegistered) return
  isRegistered = true

  // Xóa bớt listener cũ (nếu có) để chống duplicate event handler
  client.removeAllListeners('message')

  // Lắng nghe trạng thái thiết bị
  client.subscribe('attendance/devices/+/status')

  client.on('message', async (topic, buffer) => {
    try {
      const payload = JSON.parse(buffer.toString())
      const parts = topic.split('/')
      const deviceId = parts[2]
      const event = parts[3]

      if (event === 'status') {
        if (payload.status !== 'ONLINE' && payload.status !== 'OFFLINE' && payload.status !== 'MAINTENANCE') {
          mqttSecLogger.warn(`Rejected MQTT status message with invalid status for device ${deviceId}`)
          return
        }
        const status: 'ONLINE' | 'OFFLINE' | 'MAINTENANCE' = payload.status
        // Chữ ký bắt buộc ràng buộc trực tiếp vào giá trị status ghi vào DB + chặn replay đa replica (Redis/local)
        const isValid = await verifyMqttDeviceSignatureAsync(
          deviceId,
          status,
          Number(payload.timestamp),
          String(payload.signature ?? ''),
          { trackReplay: true },
        )
        if (!isValid) {
          mqttSecLogger.warn(`Rejected unsigned, invalid, or replayed MQTT status message for device ${deviceId}`)
          return
        }
        // Cập nhật trạng thái thiết bị (database)
        const device = await deviceService.updateStatus(deviceId, status)
        if (device) eventBus.publish('device:status-changed', { deviceId, status, details: device })
      }

    } catch (error) {
      mqttHandlerLogger.error('MQTT message rejected:', error)
    }
  })
}
