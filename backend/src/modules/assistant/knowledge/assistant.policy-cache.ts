import type { AssistantChatResponse } from '../assistant.types.js';
import { isValidPolicyTargetPath, POLICY_CONTENT_VERSION } from './policy.retriever.js';

type CachedPolicyAnswer = Pick<AssistantChatResponse, 'reply' | 'citations' | 'toolsUsed' | 'model'>;

interface PolicyCacheOptions {
  policyVersion?: string;
  tenantId?: string;
  now?: number;
}

const TTL_MS = 30 * 60_000;
const MAX_ENTRIES = 200;
const DEFAULT_TENANT = 'default';
const cache = new Map<string, { expiresAt: number; value: CachedPolicyAnswer }>();

const keyOf = (tenantId: string, role: string, policyVersion: string, normalizedQuestion: string) =>
  `${tenantId}|${role}|${policyVersion}|${normalizedQuestion}`;

function isCacheablePolicyAnswer(value: CachedPolicyAnswer): boolean {
  if (!value.reply.trim() || value.citations.length === 0) return false;
  if (value.toolsUsed.some((tool) => tool !== 'search_company_policy')) return false;
  return value.citations.every(
    (citation) => citation.kind === 'policy' && isValidPolicyTargetPath(citation.targetPath),
  );
}

export function getCachedPolicyAnswer(
  role: string,
  normalizedQuestion: string,
  opts?: PolicyCacheOptions,
): CachedPolicyAnswer | undefined {
  const now = opts?.now ?? Date.now();
  const key = keyOf(
    opts?.tenantId ?? DEFAULT_TENANT,
    role,
    opts?.policyVersion ?? POLICY_CONTENT_VERSION,
    normalizedQuestion,
  );
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= now) {
    cache.delete(key);
    return undefined;
  }
  // Refresh recency so the Map behaves as an LRU.
  cache.delete(key);
  cache.set(key, hit);
  return structuredClone(hit.value);
}

export function setCachedPolicyAnswer(
  role: string,
  normalizedQuestion: string,
  value: CachedPolicyAnswer,
  opts?: PolicyCacheOptions,
): boolean {
  if (!isCacheablePolicyAnswer(value)) return false;
  const now = opts?.now ?? Date.now();
  const key = keyOf(
    opts?.tenantId ?? DEFAULT_TENANT,
    role,
    opts?.policyVersion ?? POLICY_CONTENT_VERSION,
    normalizedQuestion,
  );
  cache.set(key, {
    expiresAt: now + TTL_MS,
    value: structuredClone({
      reply: value.reply,
      citations: value.citations,
      toolsUsed: value.toolsUsed,
      model: value.model,
    }),
  });
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  return true;
}

export function clearPolicyAnswerCache(): void {
  cache.clear();
}
