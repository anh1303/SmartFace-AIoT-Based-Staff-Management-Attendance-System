import { describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { app } from '../../app.js'
import { claimReplayKeyInRedis, createRedisRateLimitStore } from '../../config/redis.js'
import {
  clearMqttReplayCache,
  createMqttDeviceSignature,
  verifyMqttDeviceSignatureAsync,
} from '../../modules/devices/integrations/device.mqtt.handler.js'

describe('Mức 3: Redis multi-replica primitives and RUM telemetry endpoint', () => {
  it('claimReplayKeyInRedis claims once via SET NX PX and rejects duplicate keys across replicas', async () => {
    const store = new Map<string, string>()
    const fakeRedis = {
      set: vi.fn(async (key: string, val: string, _px: string, _ttl: number, _nx: string) => {
        if (store.has(key)) return null
        store.set(key, val)
        return 'OK'
      }),
    }

    expect(await claimReplayKeyInRedis('mqtt:replay:test', 60_000, fakeRedis as any)).toBe('claimed')
    expect(await claimReplayKeyInRedis('mqtt:replay:test', 60_000, fakeRedis as any)).toBe('duplicate')
    expect(fakeRedis.set).toHaveBeenCalledTimes(2)
  })

  it('verifyMqttDeviceSignatureAsync enforces cross-replica replay protection via Redis', async () => {
    clearMqttReplayCache()
    const now = Date.now()
    const sig = createMqttDeviceSignature('PI_01', 'ONLINE', now)
    const seen = new Set<string>()
    const fakeRedis = {
      set: vi.fn(async (key: string) => {
        if (seen.has(key)) return null
        seen.add(key)
        return 'OK'
      }),
    }

    const first = await verifyMqttDeviceSignatureAsync('PI_01', 'ONLINE', now, sig, {
      trackReplay: true,
      redisClient: fakeRedis as any,
    })
    const replayOnSecondReplica = await verifyMqttDeviceSignatureAsync('PI_01', 'ONLINE', now, sig, {
      trackReplay: true,
      redisClient: fakeRedis as any,
    })

    expect(first).toBe(true)
    expect(replayOnSecondReplica).toBe(false)
  })

  it('createRedisRateLimitStore increments via atomic Lua script and fails open on Redis error', async () => {
    const evalMock = vi
      .fn()
      .mockResolvedValueOnce([5, 45_000])
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
    const store = createRedisRateLimitStore('rl:test:', {
      eval: evalMock,
      decr: vi.fn(),
      del: vi.fn(),
    } as any)

    expect(store).toBeDefined()
    store!.init?.({ windowMs: 60_000 } as any)

    const hit = await store!.increment('1.2.3.4')
    expect(hit.totalHits).toBe(5)
    expect(hit.resetTime).toBeInstanceOf(Date)

    const failOpen = await store!.increment('1.2.3.4')
    expect(failOpen.totalHits).toBe(1)
  })

  it('POST /api/telemetry/web-vitals accepts valid Web Vitals payload and rejects invalid/extra fields', async () => {
    const okRes = await request(app).post('/api/telemetry/web-vitals').send({
      name: 'LCP',
      value: 1850.5,
      rating: 'good',
      path: '/login',
      navigationType: 'navigate',
    })
    expect(okRes.status).toBe(204)

    const badRes = await request(app).post('/api/telemetry/web-vitals').send({
      name: 'LCP',
      value: 1850,
      rating: 'good',
      path: '/login?token=secret',
      extraPii: 'should-reject',
    })
    expect(badRes.status).toBe(422)
  })
})
