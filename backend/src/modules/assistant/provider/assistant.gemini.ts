import { ApiError as GeminiApiError, GoogleGenAI } from '@google/genai';
import { AppError } from '../../../common/AppError.js';
import { env } from '../../../config/env.js';
import { logger } from '../../../common/logger.js';
import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { executeAssistantTool } from '../tools/assistant.tools.js';
import { renderSimpleAnswer, simpleAnswerArguments, type SimpleAnswer } from '../conversation/assistant.turn-plan.js';
import type {
  AssistantChatResponse,
  AssistantCitation,
  AssistantFunctionToolDeclaration,
  AssistantStreamEvent,
  AssistantTokenUsage,
} from '../assistant.types.js';

const assistantLogger = logger.child('Assistant');

interface GeminiInteractionUsage {
  total_input_tokens?: number;
  total_output_tokens?: number;
  total_thought_tokens?: number;
  total_tool_use_tokens?: number;
  total_tokens?: number;
  total_cached_tokens?: number;
}

interface GeminiInteractionResponse {
  id?: string;
  status?: string;
  steps?: Array<Record<string, unknown>>;
  output_text?: string;
  usage?: GeminiInteractionUsage;
}

export interface GeminiInteractionsClient {
  interactions: {
    create: (
      params: Record<string, unknown>,
      options?: { timeout_ms?: number; signal?: AbortSignal },
    ) => Promise<GeminiInteractionResponse | AsyncIterable<Record<string, unknown>>>;
  };
}

let cachedDefaultClient: { apiKey: string; client: GeminiInteractionsClient } | null = null;

export function getDefaultGeminiClient(apiKey: string): GeminiInteractionsClient {
  if (cachedDefaultClient && cachedDefaultClient.apiKey === apiKey) {
    return cachedDefaultClient.client;
  }
  const sdkClient = new GoogleGenAI({ apiKey }) as unknown as GeminiInteractionsClient;
  cachedDefaultClient = { apiKey, client: sdkClient };
  return sdkClient;
}

export async function runWithinDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  parentSignal?.addEventListener('abort', abort, { once: true });
  try {
    if (parentSignal?.aborted) abort();
    controller.signal.throwIfAborted();
    const interrupted = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
    });
    return await Promise.race([interrupted, Promise.resolve().then(() => {
      controller.signal.throwIfAborted();
      return operation(controller.signal);
    })]);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', abort);
  }
}

function extractReplyFromInteraction(interaction: {
  output_text?: string;
  steps?: Array<Record<string, unknown>>;
}): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim().length > 0) {
    return interaction.output_text.trim();
  }
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const textParts: string[] = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (
          item &&
          typeof item === 'object' &&
          (item as Record<string, unknown>).type === 'text' &&
          typeof (item as Record<string, unknown>).text === 'string'
        ) {
          textParts.push((item as { text: string }).text);
        }
      }
    }
  }
  return textParts.join('\n').trim();
}

export function mapProviderError(
  err: unknown,
  opts: {
    clientAborted: boolean;
    turnDeadline: number;
  },
): AppError {
  if (err instanceof AppError) return err;
  if (opts.clientAborted) {
    return new AppError(499, 'Yêu cầu đã bị hủy bởi người dùng.', undefined, 'ASSISTANT_ABORTED');
  }
  const errObj = err as { name?: string; status?: number; statusCode?: number; message?: string } | null;
  const errName = errObj?.name || '';
  if (
    Date.now() >= opts.turnDeadline ||
    errName === 'AbortError' ||
    errName === 'TimeoutError' ||
    errName === 'ContinuationInterruptedError'
  ) {
    return new AppError(
      504,
      'Trợ lý AI phản hồi quá thời gian cho phép. Vui lòng thử lại.',
      undefined,
      'ASSISTANT_TIMEOUT',
    );
  }
  const status = errObj?.status ?? errObj?.statusCode;
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : '';
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(rawMessage)) {
    return new AppError(
      429,
      'Hệ thống AI đang tạm hết hạn mức xử lý. Vui lòng thử lại sau ít phút.',
      undefined,
      'ASSISTANT_PROVIDER_RATE_LIMIT',
    );
  }
  return new AppError(
    503,
    'Dịch vụ Trợ lý AI tạm thời gián đoạn. Vui lòng thử lại sau.',
    undefined,
    'ASSISTANT_PROVIDER_ERROR',
  );
}


function isTransientProviderError(err: unknown): boolean {
  if (err instanceof AppError) return false;
  const errObj = err as { name?: string; status?: number; statusCode?: number; message?: string } | null;
  const errName = errObj?.name || '';
  if (errName === 'AbortError' || errName === 'TimeoutError' || errName === 'ContinuationInterruptedError') {
    return false;
  }
  const status = errObj?.status ?? errObj?.statusCode;
  if (status === 429 || status === 401 || status === 403 || status === 400 || status === 404) {
    return false;
  }
  if (status === 502 || status === 503) {
    return true;
  }
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : '';
  return /\b(?:503|UNAVAILABLE)\b/i.test(rawMessage);
}

async function waitRetryBackoff(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function compactToolPayload(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(compactToolPayload);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v) && v.length === 0) continue;
      out[k] = compactToolPayload(v);
    }
    return out;
  }
  return value;
}

export interface InteractionTiming {
  apiMs: number[];
  toolMs: number;
  ttftMs: number | null;
  rounds: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<Record<string, unknown>> {
  return Boolean(value && typeof value === 'object' && Symbol.asyncIterator in value);
}

async function consumeInteractionStream(
  stream: AsyncIterable<Record<string, unknown>>,
  opts: {
    canStreamText: boolean;
    onTextDelta?: (text: string) => void;
    signal?: AbortSignal;
  },
): Promise<GeminiInteractionResponse> {
  const stepMap = new Map<number, Record<string, unknown>>();
  const textChunks: string[] = [];
  let completed: GeminiInteractionResponse | undefined;
  let fallbackUsage: GeminiInteractionUsage | undefined;

  for await (const event of stream) {
    if (opts.signal?.aborted) {
      throw opts.signal.reason ?? Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    const eventType = typeof event?.event_type === 'string' ? event.event_type : '';
    if (eventType === 'step.start') {
      const idx = typeof event.index === 'number' ? event.index : stepMap.size;
      if (event.step && typeof event.step === 'object') {
        stepMap.set(idx, { ...(event.step as Record<string, unknown>) });
      }
      continue;
    }
    if (eventType === 'step.delta') {
      const idx = typeof event.index === 'number' ? event.index : 0;
      const delta = event.delta as Record<string, unknown> | undefined;
      const metadata = event.metadata as { total_usage?: GeminiInteractionUsage } | undefined;
      if (metadata?.total_usage) fallbackUsage = metadata.total_usage;

      if (delta?.type === 'text' && typeof delta.text === 'string' && delta.text.length > 0) {
        textChunks.push(delta.text);
        if (opts.canStreamText) {
          opts.onTextDelta?.(delta.text);
        }
        const existing = stepMap.get(idx);
        if (existing && existing.type === 'model_output') {
          const content = Array.isArray(existing.content) ? [...existing.content] : [];
          const last = content[content.length - 1] as Record<string, unknown> | undefined;
          if (last?.type === 'text' && typeof last.text === 'string') {
            content[content.length - 1] = { ...last, text: last.text + delta.text };
          } else {
            content.push({ type: 'text', text: delta.text });
          }
          stepMap.set(idx, { ...existing, content });
        }
      } else if (
        (delta?.type === 'arguments_delta' || delta?.type === 'arguments') &&
        typeof delta.arguments === 'string'
      ) {
        const existing = stepMap.get(idx);
        if (existing) {
          const prevRaw = typeof existing._rawArgs === 'string' ? existing._rawArgs : '';
          stepMap.set(idx, { ...existing, _rawArgs: prevRaw + delta.arguments });
        }
      } else if (delta?.type === 'thought_signature' && typeof delta.signature === 'string') {
        const existing = stepMap.get(idx);
        if (existing) {
          stepMap.set(idx, { ...existing, signature: delta.signature });
        }
      }
      continue;
    }
    if (eventType === 'step.stop') {
      const usage = (event.usage ?? event.step_usage) as GeminiInteractionUsage | undefined;
      if (usage) fallbackUsage = usage;
      const idx = typeof event.index === 'number' ? event.index : -1;
      const existing = stepMap.get(idx);
      if (existing && typeof existing._rawArgs === 'string') {
        try {
          const parsedArgs = JSON.parse(existing._rawArgs) as Record<string, unknown>;
          const { _rawArgs: _, ...rest } = existing;
          stepMap.set(idx, { ...rest, arguments: parsedArgs });
        } catch {
          // Keep existing arguments if partial JSON cannot be parsed; completed.steps takes precedence.
        }
      }
      continue;
    }
    if (eventType === 'interaction.completed' || eventType === 'interaction.complete') {
      const interaction = event.interaction as GeminiInteractionResponse | undefined;
      if (interaction && typeof interaction === 'object') {
        completed = interaction;
      }
      break;
    }
    if (eventType === 'error') {
      const errObj = event.error as { message?: string; code?: string; status?: number } | undefined;
      const streamErr = new Error(errObj?.message || 'Gemini interaction stream error') as Error & {
        status?: number;
        code?: string;
      };
      if (typeof errObj?.status === 'number') streamErr.status = errObj.status;
      if (typeof errObj?.code === 'string') streamErr.code = errObj.code;
      throw streamErr;
    }
  }

  const assembledSteps = [...stepMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, step]) => step);
  const steps = Array.isArray(completed?.steps) && completed.steps.length > 0
    ? completed.steps
    : assembledSteps;
  const outputText = completed?.output_text ?? (textChunks.length ? textChunks.join('') : undefined);

  return {
    id: completed?.id,
    status: completed?.status,
    steps,
    output_text: outputText,
    usage: completed?.usage ?? fallbackUsage,
  };
}

export async function runAssistantInteractions(options: {
  actor: AuthUser;
  client: GeminiInteractionsClient;
  model: string;
  signal?: AbortSignal;
  startedAt: number;
  turnDeadline: number;
  callTimeoutMs: number;
  maxToolRounds: number;
  maxToolCallsPerTurn: number;
  allowedTools: AssistantFunctionToolDeclaration[];
  prefetchedTool?: { name: string; citations: AssistantCitation[] };
  preferredTool?: string;
  preferredToolPeriod?: Record<string, string>;
  simpleAnswerPlan?: SimpleAnswer;
  steps: Array<Record<string, unknown>>;
  systemInstruction: string;
  requireScheduleSource: boolean;
  timing?: InteractionTiming;
  onEvent?: (event: AssistantStreamEvent) => void;
}): Promise<AssistantChatResponse> {
  const { actor, client, model, signal, startedAt, turnDeadline, callTimeoutMs, maxToolRounds,
    maxToolCallsPerTurn, allowedTools, preferredTool, preferredToolPeriod, simpleAnswerPlan, steps, systemInstruction,
    requireScheduleSource, prefetchedTool, timing, onEvent } = options;
  const allowedToolNames = new Set(allowedTools.map(tool => tool.name));

  const usage: AssistantTokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    toolUseTokens: 0,
    totalTokens: 0,
  };
  let hasUsage = false;
  let rounds = 0;
  let totalToolCalls = prefetchedTool ? 1 : 0;
  const toolsUsedSet = new Set(prefetchedTool ? [prefetchedTool.name] : []);
  const citationsMap = new Map<string, AssistantCitation>(
    prefetchedTool?.citations.map(citation => [citation.id, citation]),
  );
  const inputTokensByRound: number[] = [];

  let finalReply = '';

  for (let round = 0; round <= maxToolRounds; round++) {
    if (signal?.aborted) {
      throw new AppError(499, 'Yêu cầu đã bị hủy bởi người dùng.', undefined, 'ASSISTANT_ABORTED');
    }
    const remainingTurnMs = turnDeadline - Date.now();
    if (remainingTurnMs <= 0) {
      throw new AppError(
        504,
        'Trợ lý AI phản hồi quá thời gian cho phép. Vui lòng thử lại.',
        undefined,
        'ASSISTANT_TIMEOUT',
      );
    }

    const callBudgetMs = Math.max(1, Math.min(callTimeoutMs, remainingTurnMs));
    let interaction: GeminiInteractionResponse;
    const apiStartedAt = Date.now();
    const useStreaming = Boolean(onEvent);
    const canStreamText = useStreaming
      && !(round === 0 && preferredTool && simpleAnswerPlan)
      && (!requireScheduleSource || Array.from(citationsMap.values()).some(citation => citation.kind === 'schedule'));
    const executeModelCall = async (attemptBudgetMs: number, onDeltaFlag: () => void) =>
      runWithinDeadline(async (requestSignal) => {
        const raw = await client.interactions.create(
          {
            model,
            store: false,
            system_instruction: systemInstruction,
            input: [...steps],
            ...(allowedTools.length ? { tools: allowedTools } : {}),
            ...(useStreaming ? { stream: true } : {}),
            generation_config: {
              max_output_tokens: env.ASSISTANT_MAX_OUTPUT_TOKENS,
            },
          },
          {
            timeout_ms: attemptBudgetMs,
            signal: requestSignal,
          },
        );
        if (isAsyncIterable(raw)) {
          return consumeInteractionStream(raw, {
            canStreamText,
            signal: requestSignal,
            onTextDelta: (text) => {
              onDeltaFlag();
              if (timing && timing.ttftMs === null) {
                timing.ttftMs = Date.now() - startedAt;
              }
              onEvent?.({ type: 'delta', text });
            },
          });
        }
        return raw;
      }, attemptBudgetMs, signal);

    let emittedDeltaInRound = false;
    try {
      rounds += 1;
      interaction = await executeModelCall(callBudgetMs, () => {
        emittedDeltaInRound = true;
      });
    } catch (firstErr) {
      const canRetryTransient =
        !emittedDeltaInRound &&
        !signal?.aborted &&
        isTransientProviderError(firstErr) &&
        turnDeadline - Date.now() > 2500;

      if (canRetryTransient) {
        assistantLogger.warn('assistant_provider_transient_retry', {
          role: actor.role,
          model,
          rounds,
          status: (firstErr as { status?: number; statusCode?: number } | null)?.status
            ?? (firstErr as { statusCode?: number } | null)?.statusCode,
        });
        await waitRetryBackoff(350, signal);
        const retryBudgetMs = Math.max(1, Math.min(callTimeoutMs, turnDeadline - Date.now()));
        try {
          interaction = await executeModelCall(retryBudgetMs, () => {
            emittedDeltaInRound = true;
          });
        } catch (retryErr) {
          const mapped = mapProviderError(retryErr, {
            clientAborted: Boolean(signal?.aborted),
            turnDeadline,
          });
          assistantLogger.warn('assistant_provider_error', {
            role: actor.role,
            model,
            rounds,
            toolCalls: totalToolCalls,
            latencyMs: Date.now() - startedAt,
            statusCode: mapped.statusCode,
            code: mapped.code,
            retried: true,
            ...(retryErr instanceof GeminiApiError ? { providerStatus: retryErr.status } : {}),
          });
          throw mapped;
        }
      } else {
        const mapped = mapProviderError(firstErr, {
          clientAborted: Boolean(signal?.aborted),
          turnDeadline,
        });
        assistantLogger.warn('assistant_provider_error', {
          role: actor.role,
          model,
          rounds,
          toolCalls: totalToolCalls,
          latencyMs: Date.now() - startedAt,
          statusCode: mapped.statusCode,
          code: mapped.code,
          ...(firstErr instanceof GeminiApiError ? { providerStatus: firstErr.status } : {}),
        });
        throw mapped;
      }
    }

    timing?.apiMs.push(Date.now() - apiStartedAt);
    if (interaction.usage) {
      hasUsage = true;
      const roundInputTokens = Number(interaction.usage.total_input_tokens ?? 0);
      inputTokensByRound.push(roundInputTokens);
      usage.inputTokens += roundInputTokens;
      if (typeof interaction.usage.total_cached_tokens === 'number') {
        usage.cachedInputTokens = (usage.cachedInputTokens ?? 0) + interaction.usage.total_cached_tokens;
      }
      usage.outputTokens += Number(interaction.usage.total_output_tokens ?? 0);
      usage.thoughtTokens += Number(interaction.usage.total_thought_tokens ?? 0);
      usage.toolUseTokens += Number(interaction.usage.total_tool_use_tokens ?? 0);
      usage.totalTokens += Number(interaction.usage.total_tokens ?? 0);
    }

    const returnedSteps = Array.isArray(interaction.steps) ? interaction.steps : [];
    const functionCalls = returnedSteps.filter(
      (s): s is { type: 'function_call'; id: string; name: string; arguments: Record<string, unknown> } =>
        s?.type === 'function_call' && typeof s.id === 'string' && typeof s.name === 'string',
    );

    if (functionCalls.length === 0) {
      finalReply = round === 0 && preferredTool && simpleAnswerPlan
        ? 'Chưa tra cứu được số liệu cho câu hỏi này.'
        : extractReplyFromInteraction(interaction);
      break;
    }

    if (round >= maxToolRounds) {
      finalReply = 'Trợ lý chưa thể tổng hợp trong giới hạn tra cứu. Hãy thu hẹp câu hỏi.';
      break;
    }

    // Stateless continuations require the original steps, including signed thoughts.
    steps.push(...returnedSteps);
    const simpleAnswer = round === 0 && functionCalls.length === 1 && preferredTool === functionCalls[0].name
      ? simpleAnswerPlan
      : undefined;
    const templateArgs = simpleAnswer ? simpleAnswerArguments(simpleAnswer, functionCalls[0].arguments) : undefined;

    // Execute all function calls requested in this round, respecting total per-turn call cap
    const executionSlots = functionCalls.map((fc) => {
      if (totalToolCalls < maxToolCallsPerTurn) {
        totalToolCalls += 1;
        return { fc, allowed: true as const };
      }
      return { fc, allowed: false as const };
    });

    const remainingToolMs = turnDeadline - Date.now();
    if (remainingToolMs <= 0) {
      throw mapProviderError(undefined, { clientAborted: Boolean(signal?.aborted), turnDeadline });
    }
    onEvent?.({ type: 'status', message: 'Đang tra cứu dữ liệu...' });
    const toolStartedAt = Date.now();
    const outcomes = await runWithinDeadline(() => Promise.all(
      executionSlots.map(async (slot) => {
        if (!allowedToolNames.has(slot.fc.name)) {
          return {
            fc: slot.fc,
            isError: true,
            payload: { error: 'FORBIDDEN', message: 'Công cụ này không được cấp cho lượt hỏi.' },
            citations: [] as AssistantCitation[],
          };
        }
        if (!slot.allowed) {
          return {
            fc: slot.fc,
            isError: true,
            payload: {
              error: 'TOOL_BUDGET_EXCEEDED',
              message: 'Đã đạt giới hạn số lần gọi công cụ tối đa trong một lượt hỏi.',
            },
            citations: [] as AssistantCitation[],
          };
        }
        try {
          const args = templateArgs ?? (preferredToolPeriod && slot.fc.name === preferredTool
            ? { ...slot.fc.arguments, ...preferredToolPeriod }
            : slot.fc.arguments);
          const outcome = await executeAssistantTool(slot.fc.name, args, actor);
          if (!outcome.isError) toolsUsedSet.add(slot.fc.name);
          return { fc: slot.fc, ...outcome };
        } catch {
          return {
            fc: slot.fc,
            isError: true,
            payload: {
              error: 'TOOL_EXECUTION_FAILED',
              message: 'Không thể truy xuất dữ liệu từ công cụ lúc này.',
            },
            citations: [] as AssistantCitation[],
          };
        }
      }),
    ), remainingToolMs, signal).catch((err: unknown) => {
      throw mapProviderError(err, { clientAborted: Boolean(signal?.aborted), turnDeadline });
    });
    if (timing) timing.toolMs += Date.now() - toolStartedAt;

    if (simpleAnswer && templateArgs && !outcomes[0].isError && outcomes[0].citations.length > 0) {
      const templatedReply = renderSimpleAnswer(simpleAnswer, outcomes[0].payload);
      if (templatedReply) {
        finalReply = templatedReply;
        for (const citation of outcomes[0].citations) citationsMap.set(citation.id, citation);
        break;
      }
    }

    for (const outcome of outcomes) {
      for (const citation of outcome.citations) {
        if (!citationsMap.has(citation.id)) {
          citationsMap.set(citation.id, citation);
        }
      }
      steps.push({
        type: 'function_result',
        call_id: outcome.fc.id,
        name: outcome.fc.name,
        ...(outcome.isError ? { is_error: true } : {}),
        result: [{ type: 'text', text: JSON.stringify(compactToolPayload(outcome.payload)) }],
      });
    }
  }

  if (!finalReply) {
    finalReply = 'Trợ lý chưa thể tổng hợp câu trả lời. Hãy thử hỏi cụ thể hơn.';
  }

  let citations = Array.from(citationsMap.values());
  if (requireScheduleSource && !citations.some(citation => citation.kind === 'schedule')) {
    finalReply = 'Chưa lấy được lịch phân ca cho câu hỏi này. Bạn có thể ghi rõ loại ca, ngày và người cần xem.';
    citations = [];
  }
  const toolsUsed = [...toolsUsedSet];
  const response: AssistantChatResponse = {
    reply: finalReply,
    citations,
    toolsUsed,
    model,
    ...(hasUsage ? { usage } : {}),
  };

  if (timing) {
    timing.rounds = rounds;
    timing.inputTokens = usage.inputTokens;
    timing.outputTokens = usage.outputTokens;
    timing.cachedInputTokens = usage.cachedInputTokens ?? 0;
    if (onEvent && timing.ttftMs === null) {
      timing.ttftMs = Date.now() - startedAt;
    }
  }

  // Telemetry-only log (P0-02): strictly no user message, assistant reply, or HR payload
  assistantLogger.info('assistant_chat_completed', {
    role: actor.role,
    model,
    rounds,
    toolCalls: totalToolCalls,
    toolsUsed,
    latencyMs: Date.now() - startedAt,
    ...(hasUsage ? { usage, inputTokensByRound } : {}),
    statusCode: 200,
  });

  return response;
}
