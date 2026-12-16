import { z } from 'zod'
import 'dotenv/config'

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('3000').transform(Number),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().optional().default(''),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  MQTT_URL: z.string().min(1, 'MQTT_URL is required').default('mqtt://localhost:1883'),
  MQTT_USERNAME: z.string().optional().default(''),
  MQTT_PASSWORD: z.string().optional().default(''),
  MQTT_DEVICE_SECRET: z.string().min(32, 'MQTT_DEVICE_SECRET must be at least 32 characters'),
  ENABLE_MQTT: z.string().optional().default('false'),
  BIOMETRIC_ENCRYPTION_KEY: z.string().min(32, 'BIOMETRIC_ENCRYPTION_KEY must be at least 32 characters'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  FACE_AUTH_URL: z.string().default('http://localhost:5000'),
  FACE_AUTH_TIMEOUT_MS: z.string().default('30000').transform(Number),
  FACE_AUTH_MODEL_VERSION: z.string().default('buffalo_s'),
  FACE_AUTH_INTERNAL_KEY: z.string().default(''),
  FACE_LOGIN_ENABLED: z.enum(['true', 'false']).default('false').transform(value => value === 'true'),
  REMOTE_RECOGNITION_ENABLED: z.enum(['true', 'false']).optional().default('false').transform(value => value === 'true'),
  EDGE_RECOGNITION_KEYS: z.string().optional().default('{}'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).optional(),
  LOG_FORMAT: z.enum(['pretty', 'json']).default('pretty'),

  // Background worker & cron intervals (defaults allow Neon compute to scale to zero when idle)
  ENABLE_ATTENDANCE_CRON: z.enum(['true', 'false']).optional().default('true').transform(value => value === 'true'),
  OPERATION_RECOVERY_INTERVAL_MS: z.coerce.number().int().min(1000).max(86_400_000).default(900_000),
  ATTENDANCE_ALERTS_INTERVAL_MS: z.coerce.number().int().min(60_000).max(3_600_000).default(900_000),

  // ThingsBoard IoT Gateway Configuration (cấu hình qua .env, không để default nhạy cảm)
  TB_BASE_URL: z.string().optional().default(''),
  TB_HOST: z.string().optional().default(''),
  TB_PROTOCOL: z.enum(['http', 'https']).optional().default('http'),
  TB_HTTP_PORT: z.string().optional().default('8080'),
  TB_DEVICE_TOKEN: z.string().optional().default(''),
  TB_DEVICE_UUID: z.string().optional().default(''),
  TB_USERNAME: z.string().optional().default(''),
  TB_PASSWORD: z.string().optional().default(''),
  TB_WEBHOOK_SECRET: z.string().optional().default(''),
  FACE_MATCH_THRESHOLD: z.string().optional().default('0.45').transform(Number),
  ATTENDANCE_MIN_EVENT_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(1800).default(600),

  // SMTP / Email Configuration for automated notifications
  SMTP_HOST: z.string().optional().default('smtp.gmail.com'),
  SMTP_PORT: z.string().optional().default('587').transform((val) => Number(val) || 587),
  SMTP_SECURE: z.string().optional().default('false').transform((val) => val === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default('"SmartFace AIoT" <no-reply@smartface.aiot>'),
  RESEND_API_KEY: z.string().optional().default(''),
  RESEND_FROM: z.string().optional().default(''),
  GAS_EMAIL_URL: z.string().optional().default(''),
  GAS_EMAIL_SECRET: z.string().optional().default(''),
  CLIENT_URL: z.string().optional().default(''),

  // SmartFace AI Assistant (Level 2 Read-Only)
  GEMINI_API_KEY: z.string().optional().default(''),
  ASSISTANT_ENABLED: z.enum(['true', 'false']).optional().default('true').transform((v) => v === 'true'),
  ASSISTANT_MODEL: z.string().min(1).optional().default('gemini-3.5-flash-lite'),
  ASSISTANT_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(128).max(2048).default(900),
  ASSISTANT_MAX_TOOL_ROUNDS: z.coerce.number().int().min(1).max(3).default(3),
  ASSISTANT_CALL_TIMEOUT_MS: z.coerce.number().int().min(3000).max(30000).default(12000),
  ASSISTANT_TIMEOUT_MS: z.coerce.number().int().min(5000).max(60000).default(25000),
  ASSISTANT_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).max(120).default(15),
  ASSISTANT_RATE_LIMIT_PER_DAY: z.coerce.number().int().min(5).max(2000).default(100),
  ASSISTANT_GLOBAL_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(5).max(1000).default(60),
}).superRefine((data, ctx) => {
  const hasThingsBoard = data.TB_HOST.trim() !== '' || data.TB_BASE_URL.trim() !== ''
  if (data.NODE_ENV === 'production' && hasThingsBoard && data.TB_WEBHOOK_SECRET.length < 24) {
    ctx.addIssue({
      code: 'custom',
      path: ['TB_WEBHOOK_SECRET'],
      message: 'TB_WEBHOOK_SECRET must be at least 24 characters when ThingsBoard (TB_HOST or TB_BASE_URL) is configured in production',
    })
  }
  if (data.ASSISTANT_CALL_TIMEOUT_MS > data.ASSISTANT_TIMEOUT_MS) {
    ctx.addIssue({
      code: 'custom',
      path: ['ASSISTANT_CALL_TIMEOUT_MS'],
      message: 'ASSISTANT_CALL_TIMEOUT_MS must be <= ASSISTANT_TIMEOUT_MS',
    })
  }
})

export function validateEnvInput(input: Record<string, unknown>) {
  return envSchema.safeParse(input)
}

const parsed = validateEnvInput(process.env)

if (!parsed.success) {
  console.error('❌ Invalid environment variables:')
  console.error(z.flattenError(parsed.error).fieldErrors)
  process.exit(1)
}

export const env = parsed.data
