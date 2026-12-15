import { createHash } from 'node:crypto';
import { normalizeVietnamese } from '../conversation/assistant.text.js';
import rawPolicy from './company-policy.json' with { type: 'json' };

export const POLICY_CONTENT_VERSION = createHash('sha256')
  .update(JSON.stringify(rawPolicy))
  .digest('hex');

type PolicyBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'table'; rows: string[][] };

interface PolicySectionRaw {
  id: string;
  title: string;
  blocks: PolicyBlock[];
}

interface PolicyDocumentRaw {
  version: string;
  updated: string;
  timezone: string;
  sections: PolicySectionRaw[];
}

interface PolicyMatch {
  articleNumber: string; // '01'..'10'
  id: string;            // 'dieu-1'..'dieu-10'
  title: string;         // Clean title without leading '1. '
  targetPath: string;    // '/policies#dieu-1'..'/policies#dieu-10'
  excerpt: string;       // <= 2200 chars, block-prioritized with table headers preserved
  score: number;
}

interface PolicySearchResult {
  version: string;
  updated: string;
  timezone: string;
  matches: PolicyMatch[];
}

const MAX_EXCERPT_CHARS = 1400;
const MIN_SCORE = 3;

const STOPWORDS = new Set([
  'la', 'gi', 'the', 'nao', 'nhu', 'co', 'khong', 'duoc', 'bi', 'cua',
  'va', 'cho', 'toi', 'minh', 'hom', 'nay', 'sao', 'khi', 'neu', 'thi',
  'bao', 'nhieu', 'may', 'o', 'tai', 'voi', 'trong', 'tren', 'duoi',
  've', 'hay', 'roi',
]);

const SYNONYM_RULES: Array<{ pattern: RegExp; expansion: string; phrases: string[] }> = [
  {
    pattern: /\b(di\s+muon|muon)\b/g,
    expansion: 'di tre tre',
    phrases: ['di tre'],
  },
  {
    pattern: /\b(nua\s+ca|du\s+cong|nghi\s+nua\s+buoi)\b/g,
    expansion: '2/3 ca 1/2 cong thuong dieu kien 2/3',
    phrases: ['2/3 ca', 'dieu kien 2/3', 'cong thuong'],
  },
  {
    pattern: /\b(ot|overtime|lam\s+them)\b/g,
    expansion: 'tang ca lam them gio xet duyet tang ca',
    phrases: ['tang ca', 'lam them gio', 'xet duyet tang ca'],
  },
  {
    pattern: /\b(quen\s+quet|quen\s+cham\s+cong|thieu\s+luot|(?:quen|thieu)\s+check[\s-]*out)\b/g,
    expansion: 'thieu luot ra thieu luot vao can xac minh',
    phrases: ['thieu luot ra', 'thieu luot vao', 'xac minh'],
  },
  {
    pattern: /\b(ca\s+dem|ca\s+khuya)\b/g,
    expansion: 'ca qua dem qua dem',
    phrases: ['ca qua dem', 'qua dem'],
  },
  {
    pattern: /\b(tru\s+luong|bi\s+phat|tien\s+phat)\b/g,
    expansion: 'khoan phat khau tru phat tre som phat vang',
    phrases: ['khoan phat', 'khau tru', 'phat tre som', 'phat vang'],
  },
];

function tokenizeNormalized(input: string): string[] {
  return input.match(/[a-z0-9]+(?:\/[0-9]+)?/g) ?? [];
}

function formatBlock(block: PolicyBlock): string {
  switch (block.type) {
    case 'heading':
      return `### ${block.text}`;
    case 'paragraph':
      return block.text;
    case 'list':
      return block.items.map((item) => `- ${item}`).join('\n');
    case 'table': {
      if (block.rows.length === 0) return '';
      const [header, ...body] = block.rows;
      const lines = [
        `| ${header.join(' | ')} |`,
        `| ${header.map(() => '---').join(' | ')} |`,
        ...body.map((row) => `| ${row.join(' | ')} |`),
      ];
      return lines.join('\n');
    }
  }
}

interface IndexedBlock {
  index: number;
  text: string;
  normalized: string;
  tokenSet: Set<string>;
}

interface IndexedSection {
  articleNumber: string;
  id: string;
  title: string;
  targetPath: string;
  normalizedTitle: string;
  titleTokenSet: Set<string>;
  blocks: IndexedBlock[];
}

const policyDoc = rawPolicy as PolicyDocumentRaw;

const INDEXED_SECTIONS: IndexedSection[] = policyDoc.sections.map((section, idx) => {
  const articleNumber = String(idx + 1).padStart(2, '0');
  const cleanTitle = section.title.replace(/^\d+\.\s*/, '').trim();
  const normalizedTitle = normalizeVietnamese(cleanTitle);
  const titleTokenSet = new Set(tokenizeNormalized(normalizedTitle));

  const blocks: IndexedBlock[] = section.blocks.map((block, blockIdx) => {
    const text = formatBlock(block);
    const normalized = normalizeVietnamese(text);
    const tokenSet = new Set(tokenizeNormalized(normalized));
    return {
      index: blockIdx,
      text,
      normalized,
      tokenSet,
    };
  });

  return {
    articleNumber,
    id: section.id,
    title: cleanTitle,
    targetPath: `/policies#${section.id}`,
    normalizedTitle,
    titleTokenSet,
    blocks,
  };
});

const VALID_POLICY_PATHS = new Set(INDEXED_SECTIONS.map((section) => section.targetPath));

export function isValidPolicyTargetPath(targetPath: string): boolean {
  return VALID_POLICY_PATHS.has(targetPath);
}

function hasWordBoundaryPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(?:^|[^a-z0-9/])${escaped}(?:$|[^a-z0-9/])`);
  return regex.test(haystack);
}

function buildQuerySignals(baseNormalized: string): {
  meaningfulTokens: string[];
  phrases: string[];
} {
  const baseTokens = tokenizeNormalized(baseNormalized);
  const meaningfulBase = baseTokens.filter((t) => !STOPWORDS.has(t) && t.length >= 2);

  const extraExpansions: string[] = [];
  const phrases = new Set<string>();

  for (const rule of SYNONYM_RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(baseNormalized)) {
      extraExpansions.push(rule.expansion);
      for (const p of rule.phrases) {
        phrases.add(p);
      }
    }
  }

  // Extract adjacent 2-word meaningful bigrams from original query for exact phrase boosting
  for (let i = 0; i < baseTokens.length - 1; i++) {
    const a = baseTokens[i];
    const b = baseTokens[i + 1];
    if (!STOPWORDS.has(a) && !STOPWORDS.has(b)) {
      phrases.add(`${a} ${b}`);
    }
  }

  const expandedTokens = tokenizeNormalized(extraExpansions.join(' ')).filter(
    (t) => !STOPWORDS.has(t) && t.length >= 2,
  );

  const uniqueTokens = Array.from(new Set([...meaningfulBase, ...expandedTokens]));
  return {
    meaningfulTokens: uniqueTokens,
    phrases: Array.from(phrases),
  };
}

function scoreBlock(
  block: IndexedBlock,
  meaningfulTokens: string[],
  phrases: string[],
): number {
  let score = 0;
  for (const phrase of phrases) {
    if (hasWordBoundaryPhrase(block.normalized, phrase)) {
      score += 5;
    }
  }
  for (const token of meaningfulTokens) {
    if (block.tokenSet.has(token)) {
      score += 1.5;
    }
  }
  return score;
}

function buildSmartExcerpt(
  section: IndexedSection,
  meaningfulTokens: string[],
  phrases: string[],
): string {
  const scoredBlocks = section.blocks.map((block) => ({
    block,
    score: scoreBlock(block, meaningfulTokens, phrases),
  }));

  // Priority order:
  // 1. Lead block (index 0)
  // 2. Blocks with score > 0 (sorted by score desc, then original index asc)
  // 3. Remaining blocks in document order
  const selectedIndices = new Set<number>();
  let usedChars = 0;

  const trySelect = (idx: number) => {
    if (selectedIndices.has(idx)) return;
    const text = section.blocks[idx]?.text;
    if (!text) return;
    const sepLen = selectedIndices.size > 0 ? 2 : 0;
    if (usedChars + sepLen + text.length <= MAX_EXCERPT_CHARS) {
      selectedIndices.add(idx);
      usedChars += sepLen + text.length;
    }
  };

  // Always try lead block first
  if (section.blocks.length > 0) {
    trySelect(0);
  }

  // Next, include all matching blocks (highest score first) so late clauses like Điều 07 reconciliation are preserved
  const matching = scoredBlocks
    .filter((entry) => entry.score > 0 && entry.block.index !== 0)
    .sort((a, b) => b.score - a.score || a.block.index - b.block.index);

  for (const entry of matching) {
    trySelect(entry.block.index);
  }

  // Fill remaining space with non-matching blocks in natural order
  for (const entry of scoredBlocks) {
    if (!selectedIndices.has(entry.block.index)) {
      trySelect(entry.block.index);
    }
  }

  // Render selected blocks in original document order
  const ordered = Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .map((idx) => section.blocks[idx].text);

  let excerpt = ordered.join('\n\n');
  if (!excerpt && section.blocks.length > 0) {
    excerpt = section.blocks[0].text;
  }
  if (excerpt.length > MAX_EXCERPT_CHARS) {
    excerpt = `${excerpt.slice(0, MAX_EXCERPT_CHARS - 1).trimEnd()}…`;
  }
  return excerpt;
}

export function searchCompanyPolicy(query: string, limit = 3): PolicySearchResult {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit || 3)), 5);
  const normalizedQuery = normalizeVietnamese(query || '');
  const { meaningfulTokens, phrases } = buildQuerySignals(normalizedQuery);
  const articleNumbers = new Set(Array.from(normalizedQuery.matchAll(/\bdieu (\d+)\b/g), match => Number(match[1])));
  const matchesArticle = (section: IndexedSection) => articleNumbers.has(Number(section.articleNumber));
  const createMatch = (section: IndexedSection, score: number): PolicyMatch => ({
    articleNumber: section.articleNumber,
    id: section.id,
    title: section.title,
    targetPath: section.targetPath,
    excerpt: buildSmartExcerpt(section, meaningfulTokens, phrases),
    score,
  });
  const metadata = { version: policyDoc.version, updated: policyDoc.updated, timezone: policyDoc.timezone };

  if (articleNumbers.size) {
    return {
      ...metadata,
      matches: INDEXED_SECTIONS.filter(matchesArticle).slice(0, safeLimit).map(section => createMatch(section, MIN_SCORE)),
    };
  }
  if (meaningfulTokens.length === 0 && phrases.length === 0) return { ...metadata, matches: [] };

  const scored: PolicyMatch[] = [];

  for (const section of INDEXED_SECTIONS) {
    let score = 0;

    // Exact phrase hits
    for (const phrase of phrases) {
      if (hasWordBoundaryPhrase(section.normalizedTitle, phrase)) {
        score += 8;
      } else if (section.blocks.some((b) => hasWordBoundaryPhrase(b.normalized, phrase))) {
        score += 5;
      }
    }

    // Meaningful token hits (word-boundary via tokenSet)
    for (const token of meaningfulTokens) {
      if (section.titleTokenSet.has(token)) {
        score += 4;
      }
      let blockHits = 0;
      for (const b of section.blocks) {
        if (b.tokenSet.has(token)) {
          blockHits += 1;
        }
      }
      if (blockHits > 0) {
        // +1.5 for first block hit, +0.5 for additional hits, capped at +2.0 per unique token
        score += Math.min(2, 1.5 + (blockHits > 1 ? 0.5 : 0));
      }
    }

    if (score >= MIN_SCORE) scored.push(createMatch(section, score));
  }

  scored.sort((a, b) => b.score - a.score || a.articleNumber.localeCompare(b.articleNumber));

  return {
    ...metadata,
    matches: scored.slice(0, safeLimit),
  };
}
