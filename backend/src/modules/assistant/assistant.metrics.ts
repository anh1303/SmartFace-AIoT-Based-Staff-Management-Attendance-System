import { logger } from '../../common/logger.js';

const metricsLogger = logger.child('AssistantMetrics');
const WINDOW = 500;
const REPORT_EVERY = 20;

export type AssistantTurnPath = 'local' | 'cache' | 'llm' | 'llm-policy' | 'llm-prefetch';

interface AssistantTurnSample {
  path: AssistantTurnPath;
  totalMs: number;
  routingMs: number;
  apiMs: number[];
  toolMs: number;
  ttftMs: number | null;
  rounds: number;
  availableTools: number;
  selectedTools: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheHit: boolean;
  statusCode: number;
}

const samples = new Map<AssistantTurnPath, number[]>();
let sinceReport = 0;

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function recordAssistantTurn(sample: AssistantTurnSample): void {
  const bucket = samples.get(sample.path) ?? [];
  bucket.push(sample.totalMs);
  if (bucket.length > WINDOW) bucket.shift();
  samples.set(sample.path, bucket);

  metricsLogger.info('assistant_turn_timing', {
    path: sample.path,
    totalMs: sample.totalMs,
    routingMs: sample.routingMs,
    apiMs: sample.apiMs,
    toolMs: sample.toolMs,
    ttftMs: sample.ttftMs,
    rounds: sample.rounds,
    availableTools: sample.availableTools,
    selectedTools: sample.selectedTools,
    inputTokens: sample.inputTokens,
    outputTokens: sample.outputTokens,
    cachedInputTokens: sample.cachedInputTokens,
    cacheHit: sample.cacheHit,
    statusCode: sample.statusCode,
  });

  if (++sinceReport >= REPORT_EVERY) {
    sinceReport = 0;
    metricsLogger.info('assistant_latency_percentiles', getAssistantLatencySnapshot());
  }
}

function getAssistantLatencySnapshot(): Record<string, { sampleCount: number; p50: number; p95: number }> {
  return Object.fromEntries([...samples].map(([path, values]) => [
    path, { sampleCount: values.length, p50: percentile(values, 50), p95: percentile(values, 95) },
  ]));
}
