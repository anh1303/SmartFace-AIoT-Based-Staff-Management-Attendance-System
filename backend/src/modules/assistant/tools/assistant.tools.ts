import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { searchCompanyPolicy } from '../knowledge/policy.retriever.js';
import { executeScopedTool } from './assistant.scoped-tools.js';
import { executePersonalTool } from './assistant.personal-tools.js';
import { executeManagementTool } from './assistant.management-tools.js';
import { searchPolicyArgsSchema } from './assistant.tool-schemas.js';
import { invalidArgsOutcome } from '../security/assistant.rules.js';
import type { AssistantCitation, AssistantToolExecutionResult } from '../assistant.types.js';

export { getAllowedToolsForRole } from './assistant.tool-catalog.js';

export async function executeAssistantTool(
  toolName: string,
  rawArgs: unknown,
  actor: AuthUser,
): Promise<AssistantToolExecutionResult> {
  const argsObj = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};
  if (toolName === 'search_company_policy') {
    const parsed = searchPolicyArgsSchema.safeParse(argsObj);
    if (!parsed.success) {
      return invalidArgsOutcome(parsed.error.issues[0]?.message || 'Tham số tra cứu chính sách không hợp lệ.');
    }
    const result = searchCompanyPolicy(parsed.data.query, parsed.data.limit ?? 3);
    const citations: AssistantCitation[] = result.matches.map((m) => ({
      id: `policy:${m.id}`,
      kind: 'policy',
      label: `Điều ${m.articleNumber} · ${m.title}`,
      targetPath: m.targetPath,
      version: result.version,
    }));
    return {
      isError: false,
      payload: {
        policyVersion: result.version,
        updated: result.updated,
        timezone: result.timezone,
        matchCount: result.matches.length,
        matches: result.matches.map((m) => ({
          articleNumber: m.articleNumber,
          id: m.id,
          title: m.title,
          excerpt: m.excerpt,
        })),
      },
      citations,
    };
  }

  const result = await executeScopedTool(toolName, argsObj, actor)
    ?? await executePersonalTool(toolName, argsObj, actor)
    ?? await executeManagementTool(toolName, argsObj, actor);
  if (result) return result;

  return {
    isError: true,
    payload: {
      error: 'UNKNOWN_TOOL',
      message: `Công cụ '${toolName}' không tồn tại.`,
    },
    citations: [],
  };
}
