import { randomInt } from 'node:crypto'

/**
 * Sinh mật khẩu ngẫu nhiên an toàn mật mã (CSPRNG) với độ dài mặc định 8 ký tự.
 * Đảm bảo chứa chữ hoa, chữ thường, chữ số và ký tự đặc biệt.
 */
export function generateRandomPassword(length = 8): string {
  const safeLength = Math.max(8, length)
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnpqrstuvwxyz'
  const digits = '23456789'
  const special = '@#$%&*!?'
  const all = upper + lower + digits + special

  const chars: string[] = [
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    digits[randomInt(digits.length)],
    special[randomInt(special.length)],
  ]

  for (let i = chars.length; i < safeLength; i++) {
    chars.push(all[randomInt(all.length)])
  }

  // Fisher-Yates shuffle bằng CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }

  return chars.join('')
}
