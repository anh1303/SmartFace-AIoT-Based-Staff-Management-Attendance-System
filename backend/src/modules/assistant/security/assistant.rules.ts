import type { AssistantToolExecutionResult } from '../assistant.types.js';

const SENSITIVE_PATTERNS: RegExp[] = [
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?![A-Za-z0-9_-])/,
  /-----BEGIN [A-Z ]+KEY-----/,
  /\bAIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/,
  /\bBearer[ \t]+[A-Za-z0-9._~+/=-]+/i,
  /(?:GEMINI_API_KEY|JWT_SECRET|BIOMETRIC_ENCRYPTION_KEY|MQTT_DEVICE_SECRET|FACE_AUTH_INTERNAL_KEY|TB_WEBHOOK_SECRET|passwordHash)\s*[:=]\s*\S+/i,
];

export function containsSensitiveSecretInput(text: string): boolean {
  return SENSITIVE_PATTERNS.some(pattern => pattern.test(text));
}

export function forbiddenOutcome(): AssistantToolExecutionResult {
  return {
    isError: true,
    payload: { error: 'FORBIDDEN', message: 'Bạn không có quyền sử dụng công cụ tra cứu này.' },
    citations: [],
  };
}

export function invalidArgsOutcome(message: string): AssistantToolExecutionResult {
  return { isError: true, payload: { error: 'INVALID_ARGUMENTS', message }, citations: [] };
}
