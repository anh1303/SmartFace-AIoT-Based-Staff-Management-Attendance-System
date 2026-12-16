import { z } from 'zod'

const passwordUtf8Max = (maxBytes = 72) => (v: string) => Buffer.byteLength(v, 'utf8') <= maxBytes

export const loginSchema = z
  .object({
    email: z.string().email().optional(),
    identifier: z.string().min(1).optional(),
    password: z.string().min(6).max(72).refine(passwordUtf8Max(72), 'Mật khẩu tối đa 72 byte'),
  })
  .refine((v) => v.email || v.identifier, { message: 'email or identifier is required' })

export const registerSchema = z.object({
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/),
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8).max(72).refine(passwordUtf8Max(72), 'Mật khẩu tối đa 72 byte'),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']).default('EMPLOYEE'),
  departmentId: z.union([z.number().int().positive(), z.string()]).optional().nullable(),
  department_id: z.union([z.number().int().positive(), z.string()]).optional().nullable(),
  position: z.string().min(2).default('Employee'),
})
