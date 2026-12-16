import { env } from '../../config/env.js';
import { AppError } from '../../common/AppError.js';
import { formatVNDateISO } from '../../common/utils.js';
import type { AuthUser } from '../../middlewares/auth.middleware.js';
import { buildConversationInput, containsSecretInTurn, recentHistory } from './conversation/assistant.history.js';
import { matchChitchatFastPath } from './conversation/assistant.chitchat.js';
import { buildAssistantPrompt } from './conversation/assistant.prompt.js';
import { planEmployeeList } from './conversation/assistant.list-intent.js';
import { asksAboutAssignedShift, asksAboutAssignedShiftHours, planShiftHours } from './conversation/assistant.schedule-intent.js';
import { readAssignedShiftTimes } from './tools/assistant.schedule-tools.js';
import { readAssistantList } from './tools/assistant.list-tools.js';
import { getDefaultGeminiClient, mapProviderError, runAssistantInteractions, runWithinDeadline, type GeminiInteractionsClient, type InteractionTiming } from './provider/assistant.gemini.js';
import { buildAnswerContext } from './conversation/assistant.answer-context.js';
import { retrieveWebsiteGuidance } from './knowledge/assistant.knowledge-retrieval.js';
import { parseDirectEmployeeLookup, readDirectEmployeeLookup } from './tools/assistant.private-lookup.js';
import { executeAssistantTool, getAllowedToolsForRole } from './tools/assistant.tools.js';
import { planAssistantTurn, resolveToolPeriod } from './conversation/assistant.turn-plan.js';
import { normalizeVietnamese } from './conversation/assistant.text.js';
import { recordAssistantTurn, type AssistantTurnPath } from './assistant.metrics.js';
import { dedupeCitations, tryPrefetchPolicyTurn, tryPrefetchSingleToolTurn } from './conversation/assistant.prefetch.js';
import { selectToolsForQuestion } from './tools/assistant.tool-select.js';
import type {
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantStreamEvent,
} from './assistant.types.js';

export type { GeminiInteractionsClient } from './provider/assistant.gemini.js';

const DEFAULT_MAX_TOOL_CALLS_PER_TURN = 5;
const BIOMETRIC_COUNT_QUESTION =
  /^(?:cho (?:toi|minh) biet )?(?:hien tai )?(?:co )?bao nhieu (?:nhan vien|nguoi)(?: da)? (?:cap nhat|dang ky|co) (?:du lieu )?(?:sinh trac(?: hoc)?|face id|khuon mat|van tay)[?!.]*$/;
const TODAY_SCHEDULED_COUNT_QUESTION =
  /^(?:cho (?:toi|minh) biet )?(?:(?:ngay )?hom nay )?(?:(?:co )?bao nhieu|tong so|so luong) (?:nhan vien|nguoi) (?:co ca(?: lam viec)?|(?:co lich|duoc) phan ca)(?: (?:ngay )?hom nay)?[?!.]*$/;
const EMPLOYEE_COUNT_QUESTION =
  /^(?:cho (?:toi|minh) biet )?(?:hien tai |bay gio |hom nay )?(?:(?:toan )?(?:cong ty|he thong) |phong(?: ban)? (?:cua )?(?:toi|minh) )?(?:(?:hien |dang )+)?(?:(?:co )?bao nhieu|tong so|so luong) (?:nhan vien|nhan su|nguoi)(?: (?:trong|cua|o) (?:cong ty|he thong|phong(?: ban)? (?:cua )?(?:toi|minh)))?(?: dang hoat dong)?(?: hien tai| hom nay)?[?!.]*$/;

type ChatDeps = {
  client?: GeminiInteractionsClient;
  signal?: AbortSignal;
  onEvent?: (event: AssistantStreamEvent) => void;
  maxToolRounds?: number;
  maxToolCallsPerTurn?: number;
  callTimeoutMs?: number;
  turnTimeoutMs?: number;
};
type TurnTrace = {
  path: AssistantTurnPath;
  routingMs: number;
  ttftMs: number | null;
  availableTools: number;
  selectedTools: number;
  cacheHit: boolean;
  statusCode: number;
  timing: InteractionTiming;
};

export async function chatWithAssistant(
  actor: AuthUser,
  input: AssistantChatRequest,
  deps?: ChatDeps,
): Promise<AssistantChatResponse> {
  const trace: TurnTrace = {
    path: 'local',
    routingMs: 0,
    ttftMs: null,
    availableTools: 0,
    selectedTools: 0,
    cacheHit: false,
    statusCode: 200,
    timing: { apiMs: [], toolMs: 0, ttftMs: null, rounds: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 },
  };
  const startedAt = Date.now();
  try {
    const response = await handleAssistantTurn(actor, input, deps, trace);
    if (deps?.onEvent && trace.timing.ttftMs === null && trace.ttftMs === null) {
      trace.ttftMs = Date.now() - startedAt;
    }
    return response;
  } catch (err) {
    trace.statusCode = err instanceof AppError ? err.statusCode : 500;
    throw err;
  } finally {
    recordAssistantTurn({
      path: trace.path,
      totalMs: Date.now() - startedAt,
      routingMs: trace.routingMs,
      apiMs: trace.timing.apiMs,
      toolMs: trace.timing.toolMs,
      ttftMs: trace.timing.ttftMs ?? trace.ttftMs,
      rounds: trace.timing.rounds,
      availableTools: trace.availableTools,
      selectedTools: trace.selectedTools,
      inputTokens: trace.timing.inputTokens,
      outputTokens: trace.timing.outputTokens,
      cachedInputTokens: trace.timing.cachedInputTokens,
      cacheHit: trace.cacheHit,
      statusCode: trace.statusCode,
    });
  }
}

async function handleAssistantTurn(
  actor: AuthUser,
  input: AssistantChatRequest,
  deps: ChatDeps | undefined,
  trace: TurnTrace,
): Promise<AssistantChatResponse> {
  const startedAt = Date.now();
  const now = new Date(startedAt);
  const model = env.ASSISTANT_MODEL;
  const trimmedMessage = input.message.trim();
  const normalizedMessage = normalizeVietnamese(trimmedMessage);
  const asksForBiometricCount = BIOMETRIC_COUNT_QUESTION.test(normalizedMessage);
  const asksForScheduledCount = normalizedMessage.includes('hom nay') &&
    TODAY_SCHEDULED_COUNT_QUESTION.test(normalizedMessage);
  const countMetric = asksForScheduledCount
    ? 'scheduled_count'
    : EMPLOYEE_COUNT_QUESTION.test(normalizedMessage) ? 'employee_count' : null;
  const role = actor.role.toUpperCase();
  const historyItems = recentHistory(input.history);
  const navigation = retrieveWebsiteGuidance(normalizedMessage, role, historyItems);
  const directLookup = parseDirectEmployeeLookup(trimmedMessage);
  const today = formatVNDateISO(now);
  const employeeList = planEmployeeList(normalizedMessage, historyItems, today);
  const shiftHours = planShiftHours(normalizedMessage, historyItems, today);
  const plan = planAssistantTurn(normalizedMessage, historyItems, today);
  const chitchat = matchChitchatFastPath(normalizedMessage, role, historyItems);
  const roleTools = getAllowedToolsForRole(role);
  const chosenTool = roleTools.find(tool => tool.name === plan.toolName);
  const unavailableForRole = Boolean((plan.toolName && !chosenTool) || (plan.requiresManager && role === 'EMPLOYEE'));
  trace.availableTools = roleTools.length;
  trace.routingMs = Date.now() - startedAt;

  if (!env.ASSISTANT_ENABLED || (!asksForBiometricCount && !countMetric && !navigation && !chitchat && !directLookup && !shiftHours && !employeeList && !unavailableForRole &&
    !deps?.client && !env.GEMINI_API_KEY.trim())) {
    throw new AppError(
      503,
      'Trợ lý AI hiện chưa được cấu hình hoặc đang tạm tắt.',
      undefined,
      'ASSISTANT_UNAVAILABLE',
    );
  }

  // Reject credentials locally before invoking Gemini.
  if (containsSecretInTurn(trimmedMessage, historyItems)) {
    return {
      reply: 'Câu hỏi chứa thông tin bảo mật. Hãy xóa token hoặc khóa bí mật rồi gửi lại.',
      citations: [],
      toolsUsed: [],
      model,
    };
  }

  if (navigation && !countMetric) {
    return { ...navigation, toolsUsed: [], model };
  }
  if (chitchat) {
    return { ...chitchat, model };
  }

  const turnTimeoutMs = deps?.turnTimeoutMs ?? env.ASSISTANT_TIMEOUT_MS;
  const runLocal = async <T>(operation: () => Promise<T>) => {
    const localStartedAt = Date.now();
    try {
      return await runWithinDeadline(operation, turnTimeoutMs, deps?.signal);
    } catch (err: unknown) {
      throw mapProviderError(err, {
        clientAborted: Boolean(deps?.signal?.aborted), turnDeadline: startedAt + turnTimeoutMs,
      });
    } finally {
      trace.timing.toolMs += Date.now() - localStartedAt;
    }
  };
  if (shiftHours) {
    const result = await runLocal(() => readAssignedShiftTimes(shiftHours, actor));
    return { ...result, context: buildAnswerContext(result.citations, actor, normalizedMessage, now), model };
  }
  if (employeeList) {
    if (typeof employeeList === 'string') return {
      reply: employeeList === 'page-limit' ? 'Hãy mở trang nguồn để xem các dòng tiếp theo.'
        : 'Bạn muốn xem chi tiết bảng lương, chấm công, lịch làm việc hay hồ sơ nhân viên?',
      citations: [], toolsUsed: [], model,
    };
    const result = await runLocal(() => readAssistantList(employeeList, actor));
    return { ...result, context: buildAnswerContext(result.citations, actor, normalizedMessage, now), model };
  }
  if (directLookup) {
    const result = await runLocal(() => readDirectEmployeeLookup(directLookup, actor, now));
    return {
      ...result, context: buildAnswerContext(result.citations, actor, normalizedMessage, now),
      ...(directLookup.kind !== 'profile' ? { excludeFromHistory: true } : {}),
      toolsUsed: [], model,
    };
  }
  if (asksForBiometricCount) {
    const tool = 'get_biometric_enrollment_summary';
    const outcome = await runLocal(() => executeAssistantTool(tool, {}, actor));
    if (outcome.isError) return {
      reply: 'Tài khoản của bạn không có quyền xem số liệu tổng hợp sinh trắc học.',
      citations: [], toolsUsed: [], model,
    };
    const { atLeastOneEnrolled, activeEmployees, fingerprintEnrolled, faceEnrolled } = outcome.payload;
    const mode = /\bvan tay\b/.test(normalizedMessage) ? 'vân tay'
      : /\b(?:face id|khuon mat)\b/.test(normalizedMessage) ? 'khuôn mặt' : 'ít nhất một phương thức sinh trắc học';
    const enrolled = mode === 'vân tay' ? fingerprintEnrolled : mode === 'khuôn mặt' ? faceEnrolled : atLeastOneEnrolled;
    return {
      reply: `Đã đăng ký ${mode}: **${enrolled}/${activeEmployees} nhân viên**.`,
      context: buildAnswerContext(outcome.citations, actor, normalizedMessage, now),
      citations: outcome.citations, toolsUsed: [tool], model,
    };
  }
  if (countMetric) {
    const outcome = await runLocal(
      () => executeAssistantTool('get_today_attendance_overview', { metrics: [countMetric] }, actor),
    );
    if (outcome.isError) {
      return {
        reply: 'Tài khoản của bạn không có quyền xem số liệu tổng hợp nhân viên.',
        citations: [],
        toolsUsed: [],
        model,
      };
    }
    const metrics = outcome.payload.metrics as Record<string, unknown> | undefined;
    const count = metrics?.[countMetric];
    const label = countMetric === 'scheduled_count'
      ? 'Tổng số nhân viên có lịch phân ca'
      : 'Tổng số nhân viên đang hoạt động';
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      throw new AppError(503, 'Chưa lấy được số nhân viên.', undefined, 'ASSISTANT_DATA_UNAVAILABLE');
    }
    return {
      reply: `${label}: **${count} nhân viên**.`,
      context: buildAnswerContext(outcome.citations, actor, normalizedMessage, now),
      citations: outcome.citations,
      toolsUsed: ['get_today_attendance_overview'],
      model,
    };
  }

  if (unavailableForRole) return {
    reply: 'Tài khoản của bạn không có quyền tra cứu dữ liệu này.',
    citations: [], toolsUsed: [], model,
  };

  const client = deps?.client ?? getDefaultGeminiClient(env.GEMINI_API_KEY.trim());
  const maxToolRounds = deps?.maxToolRounds ?? env.ASSISTANT_MAX_TOOL_ROUNDS;
  const maxToolCallsPerTurn = deps?.maxToolCallsPerTurn ?? DEFAULT_MAX_TOOL_CALLS_PER_TURN;
  const callTimeoutMs = deps?.callTimeoutMs ?? env.ASSISTANT_CALL_TIMEOUT_MS;
  const turnDeadline = Date.now() + turnTimeoutMs;

  const prefetchCtx = {
    actor, role, model, trimmedMessage, normalizedMessage, historyItems, today, now,
    startedAt, turnDeadline, callTimeoutMs, client, signal: deps?.signal,
    onEvent: deps?.onEvent, runLocal, trace,
  };
  const policyPrefetched = await tryPrefetchPolicyTurn(prefetchCtx);
  if (policyPrefetched) return policyPrefetched;

  const dataPrefetched = await tryPrefetchSingleToolTurn(prefetchCtx, chosenTool, plan.simpleAnswer);
  if (dataPrefetched) return dataPrefetched;

  const eligibleTools = (chosenTool ? [chosenTool] : selectToolsForQuestion(roleTools, normalizedMessage)).filter(tool =>
    tool.name !== 'search_company_policy' || !asksAboutAssignedShift(normalizedMessage),
  );
  trace.path = 'llm';
  trace.selectedTools = eligibleTools.length;
  const result = await runAssistantInteractions({
    actor, client, model, signal: deps?.signal, startedAt, turnDeadline, callTimeoutMs,
    maxToolRounds, maxToolCallsPerTurn, allowedTools: eligibleTools, preferredTool: chosenTool?.name,
    simpleAnswerPlan: plan.simpleAnswer,
    preferredToolPeriod: resolveToolPeriod(chosenTool?.name, normalizedMessage, today),
    steps: buildConversationInput(trimmedMessage, chosenTool ? plan.history : historyItems),
    systemInstruction: buildAssistantPrompt(role, now),
    requireScheduleSource: asksAboutAssignedShiftHours(normalizedMessage),
    timing: trace.timing,
    onEvent: deps?.onEvent,
  });
  const context = buildAnswerContext(result.citations, actor, normalizedMessage, now);
  const citations = dedupeCitations(result.citations);
  return { ...result, citations, ...(context.length ? { context } : {}) };
}
