import { z } from 'zod'
import { EMPLOYEE_STATUS } from '../../common/constants.js'

const MAX_AVATAR_DATA_BYTES = 256 * 1024

function isSafeAvatarValue(value: string): boolean {
  if (value === '') return true
  if (value.startsWith('/')) {
    return /^\/images\/[A-Za-z0-9._/-]+$/.test(value) && !value.includes('..') && value.length <= 512
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value)
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && value.length <= 2048
    } catch {
      return false
    }
  }
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match || match[2].length % 4 !== 0) return false
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > MAX_AVATAR_DATA_BYTES) return false
  if (match[1] === 'png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  if (match[1] === 'jpeg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  return bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
}

const safeAvatarSchema = z
  .string()
  .max(360000, 'Ảnh đại diện vượt quá kích thước cho phép')
  .refine(isSafeAvatarValue, 'Ảnh đại diện phải là PNG/JPEG/WebP base64 (tối đa 256KB) hoặc URL http(s) hợp lệ')
  .optional()
  .nullable()

export const createEmployeeSchema = z.object({
  employee_code: z.string().optional(),
  employee_id: z.string().optional(),
  full_name: z.string().min(1, 'Họ và tên không được để trống'),
  email: z.string().email('Email không hợp lệ').optional().or(z.literal('')).nullable(),
  position: z.union([z.string(), z.number()]).optional().nullable(),
  positionId: z.number().int().positive().nullable().optional(),
  position_id: z.number().int().positive().nullable().optional(),
  phone: z.string().optional().nullable(),
  departmentId: z.number().int().positive().nullable().optional(),
  department_id: z.number().int().positive().nullable().optional(),
  department: z.string().optional().nullable(),
  status: z.enum([EMPLOYEE_STATUS.ACTIVE, EMPLOYEE_STATUS.INACTIVE, EMPLOYEE_STATUS.TERMINATED]).optional(),
  hourly_rate: z.number().nonnegative().max(999999999999, 'Lương giờ tối đa 999 tỷ').optional(),
  avatar: safeAvatarSchema,
  avatar_url: safeAvatarSchema,
  fingerprint_enrolled: z.never().optional(),
})

export const updateEmployeeSchema = createEmployeeSchema.partial().extend({
  expectedVersion: z.string().datetime().optional(),
  fingerprint_enrolled: z.never().optional(),
})

export type CreateEmployeeDto = z.infer<typeof createEmployeeSchema>
export type UpdateEmployeeDto = z.infer<typeof updateEmployeeSchema>
