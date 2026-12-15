import { z } from 'zod';
import { isValidIsoDate } from './conversation/assistant.time.js';

const listContextSchema = z.object({
  kind: z.enum(['payroll', 'attendance', 'schedule', 'employees']),
  from: z.string().refine(isValidIsoDate),
  to: z.string().refine(isValidIsoDate),
  page: z.number().int().min(1).max(500),
  self: z.boolean(),
  expanded: z.boolean().optional(),
  attendanceMetric: z.enum(['hours', 'late', 'early', 'punctuality']).optional(),
});

const historyItemSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), text: z.string().trim().min(1).max(500) }),
  z.object({ role: z.literal('assistant'), text: z.string().trim().min(1).max(2000), listContext: listContextSchema.optional() }),
]);

export const assistantChatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Câu hỏi không được để trống')
    .max(500, 'Câu hỏi tối đa 500 ký tự'),
  history: z.array(historyItemSchema).max(6).optional(),
});
