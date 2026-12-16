import { Redis } from 'ioredis'
import { createAdapter } from '@socket.io/redis-adapter'
import type { Store, Options, IncrementResponse } from 'express-rate-limit'
import { env } from './env.js'
import { logger } from '../common/logger.js'

const redisLogger = logger.child('Redis')

let sharedClient: Redis | null = null
let subClient: Redis | null = null

export function isRedisConfigured(): boolean {
  return env.REDIS_URL.trim().length > 0
}

/**
 * Returns the shared Redis client when REDIS_URL is configured, or null in single-node mode.
 */
export function getRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null
  if (!sharedClient) {
    sharedClient = new Redis(env.REDIS_URL.trim(), {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    })
    sharedClient.on('error', (err) => {
      redisLogger.warn('Redis client error:', err.message)
    })
  }
  return sharedClient
}

/**
 * Creates a Socket.IO Redis adapter using dedicated pub/sub connections when REDIS_URL is configured.
 */
export async function createSocketIoRedisAdapter() {
  const pub = getRedisClient()
  if (!pub) return null
  if (pub.status === 'wait') {
    await pub.connect()
  }
  if (!subClient) {
    subClient = pub.duplicate()
    subClient.on('error', (err) => {
      redisLogger.warn('Redis sub client error:', err.message)
    })
    if (subClient.status === 'wait') {
      await subClient.connect()
    }
  }
  return createAdapter(pub, subClient)
}

/**
 * Atomically claims a replay key across replicas using Redis SET NX PX.
 * Returns:
 * - 'claimed' if newly claimed in Redis
 * - 'duplicate' if already seen in Redis
 * - 'unavailable' if Redis is not configured or transiently unreachable (caller falls back to local cache)
 */
export async function claimReplayKeyInRedis(
  key: string,
  ttlMs: number,
  clientOverride?: Pick<Redis, 'set'> | null
): Promise<'claimed' | 'duplicate' | 'unavailable'> {
  const client = clientOverride !== undefined ? clientOverride : getRedisClient()
  if (!client) return 'unavailable'
  const boundedTtl = Math.max(1000, Math.ceil(ttlMs))
  try {
    const result = await client.set(key, '1', 'PX', boundedTtl, 'NX')
    return result === 'OK' ? 'claimed' : 'duplicate'
  } catch (err: any) {
    redisLogger.warn('Redis replay claim failed, falling back to local cache:', err?.message || err)
    return 'unavailable'
  }
}

const RATE_LIMIT_INCR_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return { current, pttl }
`

/**
 * Creates an express-rate-limit Store backed by Redis (atomic Lua INCR + PEXPIRE).
 * Returns undefined when REDIS_URL is not configured so express-rate-limit keeps its built-in MemoryStore.
 */
export function createRedisRateLimitStore(
  prefix: string,
  clientOverride?: Pick<Redis, 'eval' | 'decr' | 'del'> | null
): Store | undefined {
  const client = clientOverride !== undefined ? clientOverride : getRedisClient()
  if (!client) return undefined

  let windowMs = 60_000

  return {
    init(options: Options) {
      windowMs = options.windowMs
    },
    async increment(key: string): Promise<IncrementResponse> {
      const redisKey = `${prefix}${key}`
      try {
        const res = (await client.eval(RATE_LIMIT_INCR_LUA, 1, redisKey, String(windowMs))) as [number, number]
        const totalHits = Number(res[0]) || 1
        const pttl = Number(res[1]) > 0 ? Number(res[1]) : windowMs
        return {
          totalHits,
          resetTime: new Date(Date.now() + pttl),
        }
      } catch (err: any) {
        redisLogger.warn('Redis rate-limit increment failed (fail-open):', err?.message || err)
        return {
          totalHits: 1,
          resetTime: new Date(Date.now() + windowMs),
        }
      }
    },
    async decrement(key: string): Promise<void> {
      try {
        await client.decr(`${prefix}${key}`)
      } catch {
        // Ignore transient decrement errors
      }
    },
    async resetKey(key: string): Promise<void> {
      try {
        await client.del(`${prefix}${key}`)
      } catch {
        // Ignore transient reset errors
      }
    },
  }
}

export async function pingRedis(): Promise<boolean> {
  const client = getRedisClient()
  if (!client) return true
  if (client.status === 'wait') {
    await client.connect()
  }
  const res = await client.ping()
  return res === 'PONG'
}

export async function closeRedisClients(): Promise<void> {
  const clients = [subClient, sharedClient].filter((c): c is Redis => c !== null)
  subClient = null
  sharedClient = null
  await Promise.allSettled(clients.map((c) => c.quit()))
}
