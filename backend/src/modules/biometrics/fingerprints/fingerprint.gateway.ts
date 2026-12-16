import type { Server } from 'socket.io'
import { assertCanManageEmployee } from '../../employees/public.js'
import { eventBus } from '../../../common/event-bus.js'
import {
  socketAuthMiddleware,
  refreshNamespaceScopes,
  enqueueNamespaceTask,
} from '../../../sockets/socket.auth.js'

export function initializeFingerprintGateway(io: Server) {
  const nsp = io.of('/fingerprint')
  nsp.use(socketAuthMiddleware)
  nsp.on('connection', (socket) => {
    if (!['ADMIN', 'MANAGER'].includes(socket.data.user?.role?.toUpperCase())) {
      socket.disconnect(true)
    }
  })

  eventBus.subscribe('fingerprint:progress', async ({ owner_id, ...progress }: any) => {
    if (nsp.sockets.size === 0) return

    await enqueueNamespaceTask(nsp, async () => {
      if (nsp.sockets.size === 0) return
      try {
        await refreshNamespaceScopes(nsp.sockets.values())
      } catch (error) {
        console.error('[Fingerprint Gateway] Unable to authorize event recipients', error)
        return
      }

      const ownerSockets = [...nsp.sockets.values()].filter(
        (socket) =>
          socket.data.user?.id === owner_id &&
          ['ADMIN', 'MANAGER'].includes(socket.data.user?.role?.toUpperCase())
      )
      if (ownerSockets.length === 0) return

      try {
        await assertCanManageEmployee(ownerSockets[0].data.user, progress.employee_id)
      } catch {
        for (const socket of ownerSockets) {
          socket.disconnect(true)
        }
        return
      }

      for (const socket of ownerSockets) {
        socket.emit('progress', progress)
      }
    })
  })
}
