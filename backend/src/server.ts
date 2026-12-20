import { startPiReleaseSync } from './modules/devices/pi-release.js'
import { startEventPhotoCleanup } from './modules/devices/device-events.routes.js'
import { findBestFaceMatch } from './modules/biometrics/public.js'
import { initializeFingerprintGateway, executeEnrollment } from './modules/biometrics/index.js'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
// Server entry point
import { app } from './app.js'
import { env } from './config/env.js'
import { prisma } from './config/database.js'
import { createSocketIoRedisAdapter, closeRedisClients, isRedisConfigured } from './config/redis.js'
import { connectMqtt, disconnectMqtt } from './config/mqtt.js'
import { socketAuthMiddleware, refreshNamespaceScopes } from './sockets/socket.auth.js'
import {
  initializeAttendanceGateway,
  startAttendanceCron,
  stopAttendanceCron,
  flushBackgroundAggregations,
} from './modules/attendance/index.js'
import { initializeDeviceGateway, registerDeviceMqttHandlers } from './modules/devices/index.js'
import { logger } from './common/logger.js'
import {
  initializeOperationGateway,
  startOperationWorker,
  stopOperationWorker,
  registerOperationHandler,
  setOperationActorLookup,
} from './modules/operations/index.js'
import { executeShiftBatch } from './modules/shifts/index.js'
import { executeAccountEmail } from './modules/employees/index.js'
import { findEmployeesRoomMetadata } from './modules/employees/public.js'
import { findAuthUserById } from './modules/auth/public.js'

const serverLogger = logger.child('Server')
const shutdownLogger = logger.child('Shutdown')

export function registerServerBootstrap(socketServer: Server) {
  // Authenticate all socket connections before processing
  socketServer.use(socketAuthMiddleware)

  initializeAttendanceGateway(socketServer)
  initializeDeviceGateway(socketServer)
  initializeFingerprintGateway(socketServer)
  initializeOperationGateway(socketServer, findEmployeesRoomMetadata, {
    authenticate: socketAuthMiddleware,
    refreshNamespace: refreshNamespaceScopes,
  })
  setOperationActorLookup(id => findAuthUserById(id, { includeRoles: true }))
  registerOperationHandler('shifts.batch', executeShiftBatch)
  registerOperationHandler('biometric.enroll', executeEnrollment)
  registerOperationHandler('employee.email', executeAccountEmail)
}

const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: env.CORS_ORIGIN.split(',').map((x) => x.trim()),
    credentials: true,
  },
})

registerServerBootstrap(io)

export function startBackgroundServices(options?: {
  enableAttendanceCron?: boolean
  startOperationWorkerFn?: typeof startOperationWorker
  connectMqttFn?: typeof connectMqtt
  registerDeviceMqttHandlersFn?: typeof registerDeviceMqttHandlers
  startAttendanceCronFn?: typeof startAttendanceCron
}) {
  const enableAttendanceCron = options?.enableAttendanceCron ?? env.ENABLE_ATTENDANCE_CRON
  const runWorker = options?.startOperationWorkerFn ?? startOperationWorker
  const runMqtt = options?.connectMqttFn ?? connectMqtt
  const runDeviceHandlers = options?.registerDeviceMqttHandlersFn ?? registerDeviceMqttHandlers
  const runCron = options?.startAttendanceCronFn ?? startAttendanceCron

  runWorker()
  runMqtt()
  runDeviceHandlers()

  if (enableAttendanceCron) {
    runCron()
  } else {
    serverLogger.info('Attendance cron disabled (ENABLE_ATTENDANCE_CRON=false)')
  }
}

async function start() {
  // 11. Đảm bảo kết nối CSDL Prisma hoàn tất trước khi mở kết nối MQTT và nhận message
  await prisma.$connect()
  // Prime pgvector/query-engine setup before accepting the first physical scan.
  // A synthetic unit vector performs a read only; it never records attendance.
  const warmupStarted = performance.now()
  await findBestFaceMatch('[' + ['1', ...Array(511).fill('0')].join(',') + ']')
  serverLogger.info(`Face matcher ready (${Math.round(performance.now() - warmupStarted)} ms warmup)`)
  serverLogger.info('Database connected successfully')

  if (isRedisConfigured()) {
    const adapter = await createSocketIoRedisAdapter()
    if (adapter) {
      io.adapter(adapter)
      serverLogger.info('Socket.IO Redis adapter attached (multi-replica mode)')
    }
  }

  startBackgroundServices()
  startEventPhotoCleanup()
  startPiReleaseSync()

  httpServer.listen(env.PORT, () => serverLogger.info(`API listening on http://localhost:${env.PORT}`))
}

if (process.env.VITEST !== 'true' && process.env.SKIP_SERVER_AUTOSTART !== 'true') {
  start().catch((error) => {
    serverLogger.error('Failed to start server:', error)
    process.exit(1)
  })
}

let isShuttingDown = false

async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return
  isShuttingDown = true
  shutdownLogger.info(`Received ${signal}. Starting graceful shutdown...`)

  // 10s force-kill timeout to prevent hanging processes
  const FORCE_KILL_TIMEOUT_MS = 10000
  const forceKillTimer = setTimeout(() => {
    shutdownLogger.error(`Force kill timeout (${FORCE_KILL_TIMEOUT_MS}ms) reached. Forcing exit.`)
    process.exit(1)
  }, FORCE_KILL_TIMEOUT_MS)
  forceKillTimer.unref()

  try {
    await stopOperationWorker()
    // 1. Close Socket.IO server & disconnect connected clients
    await new Promise<void>((resolve) => {
      io.close((err) => {
        if (err) shutdownLogger.error('Socket.IO close error:', err)
        resolve()
      })
    })

    // 2. Disconnect MQTT client & Stop CronJobs cleanly
    stopAttendanceCron()
    await disconnectMqtt()

    // 3. Terminate idle keep-alive connections & close HTTP server
    if (typeof httpServer.closeIdleConnections === 'function') {
      httpServer.closeIdleConnections()
    }
    await new Promise<void>((resolve) => {
      httpServer.close((err) => {
        if (err) shutdownLogger.error('HTTP server close error:', err)
        resolve()
      })
    })

    // 4. Wait for any in-flight background attendance aggregations before closing DB
    await flushBackgroundAggregations()

    // 5. Disconnect Prisma database client & optional Redis clients
    await prisma.$disconnect()
    await closeRedisClients()

    shutdownLogger.info('Graceful shutdown completed cleanly.')
    clearTimeout(forceKillTimer)
    process.exit(0)
  } catch (error) {
    shutdownLogger.error('Error during graceful shutdown:', error)
    process.exit(1)
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => gracefulShutdown(signal))
}
