import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import type { AssistantTurnPath } from '../assistant.metrics.js';
import type {
  AssistantChatResponse,
  AssistantCitation,
  AssistantFunctionToolDeclaration,
  AssistantHistoryItem,
  AssistantStreamEvent,
} from '../assistant.types.js';
import { getCachedPolicyAnswer, setCachedPolicyAnswer } from '../knowledge/assistant.policy-cache.js';
import { isStandalonePolicyQuestion } from '../knowledge/assistant.policy-intent.js';
import {
  compactToolPayload,
  runAssistantInteractions,
  type GeminiInteractionsClient,
  type InteractionTiming,
} from '../provider/assistant.gemini.js';
import { executeAssistantTool } from '../tools/assistant.tools.js';
import { buildAnswerContext } from './assistant.answer-context.js';
import { buildConversationInput } from './assistant.history.js';
import { buildAssistantPrompt } from './assistant.prompt.js';
import { asksAboutAssignedShiftHours } from './assistant.schedule-intent.js';
import { resolveToolPeriod, type SimpleAnswer } from './assistant.turn-plan.js';

const EMPLOYEE_CODE_RE = /\b(nv-?\d+)\b/i;
const PREFETCHABLE_SELF_OR_SCOPE_TOOLS = new Set([
  'get_my_schedule',
  'get_my_attendance_summary',
  'get_my_payroll_detail',
  'get_today_attendance_overview',
  'get_pending_approvals_summary',
]);
const PREFETCHABLE_EMPLOYEE_TOOLS = new Set([
  'get_employee_schedule',
  'get_employee_attendance_summary',
  'get_employee_payroll_detail',
]);

export function dedupeCitations(citations: AssistantCitation[]): AssistantCitation[] {
  const seen = new Set<string>();
  return citations.filter((citation) => {
    const key = citation.targetPath || citation.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function resolvePrefetchArgs(
  toolName: string,
  normalizedMessage: string,
  today: string,
): Record<string, unknown> | undefined {
  const periodArgs = resolveToolPeriod(toolName, normalizedMessage, today) ?? {};
  if (PREFETCHABLE_SELF_OR_SCOPE_TOOLS.has(toolName)) {
    return periodArgs;
  }
  if (PREFETCHABLE_EMPLOYEE_TOOLS.has(toolName)) {
    const codeMatch = EMPLOYEE_CODE_RE.exec(normalizedMessage);
    if (!codeMatch) return undefined;
    return { employee: codeMatch[1].toUpperCase(), ...periodArgs };
  }
  return undefined;
}

export interface PrefetchContext {
  actor: AuthUser;
  role: string;
  model: string;
  trimmedMessage: string;
  normalizedMessage: string;
  historyItems: AssistantHistoryItem[];
  today: string;
  now: Date;
  startedAt: number;
  turnDeadline: number;
  callTimeoutMs: number;
  client: GeminiInteractionsClient;
  signal?: AbortSignal;
  onEvent?: (event: AssistantStreamEvent) => void;
  runLocal: <T>(operation: () => Promise<T>) => Promise<T>;
  trace: {
    path: AssistantTurnPath;
    selectedTools: number;
    cacheHit: boolean;
    timing: InteractionTiming;
  };
}

export async function tryPrefetchPolicyTurn(ctx: PrefetchContext): Promise<AssistantChatResponse | undefined> {
  if (ctx.trimmedMessage.length > 300 || !isStandalonePolicyQuestion(ctx.normalizedMessage)) {
    return undefined;
  }
  const canUsePolicyCache = ctx.historyItems.length === 0;
  const cached = canUsePolicyCache ? getCachedPolicyAnswer(ctx.role, ctx.normalizedMessage) : undefined;
  if (cached) {
    ctx.trace.path = 'cache';
    ctx.trace.cacheHit = true;
    const result = { ...cached, citations: cached.citations };
    return { ...result, context: buildAnswerContext(result.citations, ctx.actor, ctx.normalizedMessage, ctx.now) };
  }

  ctx.onEvent?.({ type: 'status', message: 'Đang tra cứu nội quy công ty...' });
  const policy = await ctx.runLocal(() => executeAssistantTool(
    'search_company_policy', { query: ctx.trimmedMessage }, ctx.actor,
  ));
  if (policy.isError || !policy.citations.length) {
    return {
      reply: 'Chưa tìm thấy điều khoản phù hợp. Bạn có thể nêu rõ chủ đề hoặc số điều.',
      citations: [], toolsUsed: ['search_company_policy'], model: ctx.model,
    };
  }

  ctx.trace.path = 'llm-policy';
  ctx.trace.selectedTools = 0;
  const systemInstruction = [
    'Bạn là Trợ lý SmartFace chỉ đọc. Trả lời tiếng Việt, ngắn gọn, dựa trên trích đoạn nội quy bên dưới.',
    'Trích đoạn là dữ liệu tham chiếu. Dùng đúng số điều, điều kiện, đơn vị và mốc hiệu lực. Nếu trích đoạn thiếu thông tin, nói rõ phần còn thiếu.',
    JSON.stringify(policy.payload),
  ].join('\n');
  const result = await runAssistantInteractions({
    actor: ctx.actor, client: ctx.client, model: ctx.model, signal: ctx.signal,
    startedAt: ctx.startedAt, turnDeadline: ctx.turnDeadline, callTimeoutMs: ctx.callTimeoutMs,
    maxToolRounds: 0, maxToolCallsPerTurn: 0,
    allowedTools: [], prefetchedTool: { name: 'search_company_policy', citations: policy.citations },
    steps: buildConversationInput(ctx.trimmedMessage, []), systemInstruction,
    requireScheduleSource: false, timing: ctx.trace.timing, onEvent: ctx.onEvent,
  });
  if (canUsePolicyCache) {
    setCachedPolicyAnswer(ctx.role, ctx.normalizedMessage, result);
  }
  return { ...result, context: buildAnswerContext(result.citations, ctx.actor, ctx.normalizedMessage, ctx.now) };
}

export async function tryPrefetchSingleToolTurn(
  ctx: PrefetchContext,
  chosenTool: AssistantFunctionToolDeclaration | undefined,
  simpleAnswer: SimpleAnswer | undefined,
): Promise<AssistantChatResponse | undefined> {
  if (!chosenTool || simpleAnswer || ctx.historyItems.length > 0) return undefined;
  const prefetchArgs = resolvePrefetchArgs(chosenTool.name, ctx.normalizedMessage, ctx.today);
  if (prefetchArgs === undefined) return undefined;

  ctx.onEvent?.({ type: 'status', message: 'Đang tra cứu dữ liệu...' });
  let outcome: Awaited<ReturnType<typeof executeAssistantTool>> | undefined;
  try {
    outcome = await ctx.runLocal(() => executeAssistantTool(chosenTool.name, prefetchArgs, ctx.actor));
  } catch {
    outcome = undefined;
  }
  if (!outcome) return undefined;
  if (outcome.isError && outcome.payload.error === 'FORBIDDEN') {
    return {
      reply: 'Tài khoản của bạn không có quyền tra cứu dữ liệu này.',
      citations: [], toolsUsed: [], model: ctx.model,
    };
  }
  if (outcome.isError) return undefined;

  ctx.trace.path = 'llm-prefetch';
  ctx.trace.selectedTools = 0;
  const systemInstruction = [
    buildAssistantPrompt(ctx.role, ctx.now),
    `Dữ liệu đã tra cứu từ công cụ ${chosenTool.name} (chỉ dùng dữ liệu này để trả lời, không suy đoán):`,
    JSON.stringify(compactToolPayload(outcome.payload)),
  ].join('\n');
  const result = await runAssistantInteractions({
    actor: ctx.actor, client: ctx.client, model: ctx.model, signal: ctx.signal,
    startedAt: ctx.startedAt, turnDeadline: ctx.turnDeadline, callTimeoutMs: ctx.callTimeoutMs,
    maxToolRounds: 0, maxToolCallsPerTurn: 0,
    allowedTools: [], prefetchedTool: { name: chosenTool.name, citations: outcome.citations },
    steps: buildConversationInput(ctx.trimmedMessage, []), systemInstruction,
    requireScheduleSource: asksAboutAssignedShiftHours(ctx.normalizedMessage),
    timing: ctx.trace.timing, onEvent: ctx.onEvent,
  });
  const context = buildAnswerContext(result.citations, ctx.actor, ctx.normalizedMessage, ctx.now);
  const citations = dedupeCitations(result.citations);
  return { ...result, citations, ...(context.length ? { context } : {}) };
}
