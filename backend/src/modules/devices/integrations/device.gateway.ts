import type { Server } from 'socket.io'
import { eventBus } from '../../../common/event-bus.js'
import {
  socketAuthMiddleware,
  refreshNamespaceScopes,
  enqueueNamespaceTask,
} from '../../../sockets/socket.auth.js'

let io: Server | undefined

export const initializeDeviceGateway = (server: Server) => {
  io = server
  const nsp = server.of('/devices')
  nsp.use(socketAuthMiddleware)
  nsp.on('connection', (socket) => {
    const user = socket.data.user
    socket.emit('connected', {
      namespace: '/devices',
      user: user ? { id: user.id, role: user.role } : undefined,
    })
  })
}

/**
 * @internal INTERNAL USE ONLY - Do not call from controllers or services.
 * Services must publish domain events via eventBus instead.
 */
export const emitDeviceEvent = async (event: string, payload: unknown, _room?: string) => {
  if (!io) return
  const nsp = io.of('/devices')
  if (nsp.sockets.size === 0) return

  await enqueueNamespaceTask(nsp, async () => {
    if (nsp.sockets.size === 0) return
    try {
      await refreshNamespaceScopes(nsp.sockets.values())
      if (nsp.sockets.size === 0) return
      nsp.to('ADMIN').emit(event, payload)
    } catch (error) {
      console.error('[Device Gateway] Unable to authorize event recipients', error)
    }
  })
}

// Tự động lắng nghe Domain Events từ EventBus và broadcast tới Socket.IO clients
eventBus.subscribe('device:mode-updated', (data) => {
  emitDeviceEvent('mode-changed', { id: data.deviceId, mode: data.mode, confirmed: data.confirmed })
})

eventBus.subscribe('device:settings-updated', (data) => {
  emitDeviceEvent('settings-changed', data)
})

eventBus.subscribe('device:status-changed', (data) => {
  emitDeviceEvent('status', data.details || data)
})

eventBus.subscribe('device:created', (data) => {
  emitDeviceEvent('created', data)
})

eventBus.subscribe('device:updated', (data) => {
  emitDeviceEvent('updated', data)
})

eventBus.subscribe('device:deleted', (data) => {
  emitDeviceEvent('deleted', data)
})
