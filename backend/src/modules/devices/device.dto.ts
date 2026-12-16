import { z } from 'zod'
import { DEVICE_STATUS } from '../../common/constants.js'

export const createDeviceSchema = z.object({
  name: z.string().min(2),
  location: z.string().min(2),
  ip: z.union([z.ipv4(), z.ipv6()]).nullable().optional(),
  status: z.enum([DEVICE_STATUS.ONLINE, DEVICE_STATUS.OFFLINE, DEVICE_STATUS.MAINTENANCE]).optional(),
})

export const updateDeviceSchema = createDeviceSchema.partial()

export const updateDeviceSettingsSchema = z
  .object({
    volume: z.number().min(0).max(100).optional(),
    isMuted: z.boolean().optional(),
    showFps: z.boolean().optional(),
    streamEnabled: z.boolean().optional(),
    maxFaces: z.number().int().min(1).max(10).optional(),
    wifi: z
      .object({
        connected: z.boolean().optional(),
        ssid: z.string().max(128).optional(),
        signalStrength: z.number().min(0).max(100).optional(),
        ip: z.string().max(64).optional(),
      })
      .strict()
      .optional(),
    bluetooth: z
      .object({
        connected: z.boolean().optional(),
        deviceName: z.string().max(128).optional(),
        status: z.enum(['connected', 'disconnected']).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export const bluetoothConnectSchema = z
  .object({
    name: z.string().trim().min(1).max(128),
    address: z.string().trim().regex(/^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/, 'Địa chỉ MAC Bluetooth không hợp lệ'),
  })
  .strict()

export const bluetoothDisconnectSchema = z
  .object({
    address: z
      .string()
      .trim()
      .refine(
        (v) => v === '' || /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/.test(v),
        'Địa chỉ MAC Bluetooth không hợp lệ'
      )
      .optional(),
  })
  .strict()

export type CreateDeviceDto = z.infer<typeof createDeviceSchema>
export type UpdateDeviceDto = z.infer<typeof updateDeviceSchema>

