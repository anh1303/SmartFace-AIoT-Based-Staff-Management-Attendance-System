import { describe, it, expect } from 'vitest';
import { validateEnvInput } from '../../../config/env.js';

const baseValidEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
  JWT_SECRET: 'a'.repeat(32),
  MQTT_DEVICE_SECRET: 'b'.repeat(32),
  BIOMETRIC_ENCRYPTION_KEY: 'c'.repeat(32),
};

describe('assistant env validation', () => {
  it('succeeds without GEMINI_API_KEY and sets safe v1.1 assistant defaults', () => {
    const res = validateEnvInput(baseValidEnv);
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.GEMINI_API_KEY).toBe('');
    expect(res.data.ASSISTANT_ENABLED).toBe(true);
    expect(res.data.ASSISTANT_MODEL).toBe('gemini-3.5-flash-lite');
    expect(res.data.ASSISTANT_MAX_OUTPUT_TOKENS).toBe(900);
    expect(res.data.ASSISTANT_MAX_TOOL_ROUNDS).toBe(3);
    expect(res.data.ASSISTANT_CALL_TIMEOUT_MS).toBe(12000);
    expect(res.data.ASSISTANT_TIMEOUT_MS).toBe(25000);
    expect(res.data.ASSISTANT_RATE_LIMIT_PER_MIN).toBe(15);
    expect(res.data.ASSISTANT_RATE_LIMIT_PER_DAY).toBe(100);
    expect(res.data.ASSISTANT_GLOBAL_RATE_LIMIT_PER_MIN).toBe(60);
  });

  it('rejects out-of-range ASSISTANT_MAX_OUTPUT_TOKENS or inverted call/turn timeouts', () => {
    expect(
      validateEnvInput({ ...baseValidEnv, ASSISTANT_MAX_OUTPUT_TOKENS: '5000' }).success,
    ).toBe(false);
    expect(
      validateEnvInput({
        ...baseValidEnv,
        ASSISTANT_CALL_TIMEOUT_MS: '30000',
        ASSISTANT_TIMEOUT_MS: '10000',
      }).success,
    ).toBe(false);
  });
});

describe('assistant configuration boundaries', () => {
  it('allows disabling the assistant without a Gemini key', () => {
    expect(validateEnvInput({ ...baseValidEnv, ASSISTANT_ENABLED: 'false' })).toMatchObject({
      success: true,
      data: { ASSISTANT_ENABLED: false, GEMINI_API_KEY: '', ASSISTANT_MAX_TOOL_ROUNDS: 3 },
    });
  });

  const numericSettings = [
    'ASSISTANT_RATE_LIMIT_PER_MIN',
    'ASSISTANT_RATE_LIMIT_PER_DAY',
    'ASSISTANT_GLOBAL_RATE_LIMIT_PER_MIN',
    'ASSISTANT_MAX_TOOL_ROUNDS',
    'ASSISTANT_TIMEOUT_MS',
  ];

  it.each(numericSettings.flatMap((key) => ['-1', '0', 'abc'].map((value) => [key, value])))(
    'rejects %s=%s',
    (key, value) => {
      expect(validateEnvInput({ ...baseValidEnv, [key]: value }).success).toBe(false);
    },
  );
});
