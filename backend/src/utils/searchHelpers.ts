import { prisma } from "../lib/prisma";

// Common Hindi / regional transliterated commercial & industrial search aliases
// so multilingual queries resolve naturally even when the Python translator is offline.
const MULTILINGUAL_GLOSSARY: Record<string, string> = {
  kapda: "fabric",
  vastra: "textile",
  paani: "water",
  pani: "water",
  jal: "water",
  taar: "wire",
  bijli: "electrical",
  masala: "spice",
  dawai: "pharma",
  aushadhi: "ayurvedic",
  kheti: "agriculture",
  krishi: "agriculture",
  loh: "steel",
  loha: "steel",
  dibba: "packaging",
  thaila: "bag",
  botal: "bottle",
  tel: "oil",
  doodh: "dairy",
  aata: "flour",
  chawal: "rice",
  gehun: "wheat",
  lakdi: "wood",
  eent: "brick",
  patthar: "stone",
  kagaz: "paper",
  chamda: "leather",
  saur: "solar",
  urja: "energy",
  pankha: "fan",
  batti: "led light",
};

export function expandMultilingualQuery(raw: string): {
  original: string;
  normalized: string;
  translatedTerms: string[];
} {
  const original = raw.trim();
  const tokens = original
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const translatedTerms: string[] = [];
  const mapped = tokens.map((tok) => {
    const clean = tok.replace(/[^a-z0-9]/g, "");
    if (clean && MULTILINGUAL_GLOSSARY[clean]) {
      translatedTerms.push(MULTILINGUAL_GLOSSARY[clean]);
      return MULTILINGUAL_GLOSSARY[clean];
    }
    return tok;
  });
  return {
    original,
    normalized: mapped.join(" "),
    translatedTerms,
  };
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

/**
 * Finds the closest matching product/category token for typo correction when
 * exact substring queries yield zero or few hits.
 */
export async function findFuzzySuggestion(query: string): Promise<{
  suggestedQuery: string | null;
  detectedCategory: { id: string; name: string; slug: string } | null;
}> {
  const clean = query.trim().toLowerCase();
  if (clean.length < 3) return { suggestedQuery: null, detectedCategory: null };

  const [categories, productTitles] = await Promise.all([
    prisma.category.findMany({ select: { id: true, name: true, slug: true }, take: 200 }),
    prisma.product.findMany({
      where: { status: "ACTIVE" },
      select: { name: true, brand: true },
      orderBy: { views: "desc" },
      take: 300,
    }),
  ]);

  let detectedCategory: { id: string; name: string; slug: string } | null = null;
  for (const cat of categories) {
    const catLower = cat.name.toLowerCase();
    if (clean.includes(catLower) || catLower.includes(clean)) {
      detectedCategory = cat;
      break;
    }
  }

  const vocab = new Set<string>();
  for (const cat of categories) {
    for (const word of cat.name.toLowerCase().split(/[^a-z0-9]+/)) {
      if (word.length >= 3) vocab.add(word);
    }
  }
  for (const p of productTitles) {
    for (const word of `${p.name} ${p.brand ?? ""}`.toLowerCase().split(/[^a-z0-9]+/)) {
      if (word.length >= 3) vocab.add(word);
    }
  }

  const queryWords = clean.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  let changed = false;
  const correctedWords = queryWords.map((qw) => {
    if (vocab.has(qw)) return qw;
    let bestWord = qw;
    let bestDist = Infinity;
    const maxDist = qw.length <= 4 ? 1 : 2;
    for (const candidate of vocab) {
      if (Math.abs(candidate.length - qw.length) > maxDist) continue;
      const dist = levenshtein(qw, candidate);
      if (dist <= maxDist && dist < bestDist) {
        bestDist = dist;
        bestWord = candidate;
      }
    }
    if (bestWord !== qw) changed = true;
    return bestWord;
  });

  if (!detectedCategory && changed) {
    const joined = correctedWords.join(" ");
    for (const cat of categories) {
      if (cat.name.toLowerCase().includes(joined) || joined.includes(cat.name.toLowerCase())) {
        detectedCategory = cat;
        break;
      }
    }
  }

  return {
    suggestedQuery: changed ? correctedWords.join(" ") : null,
    detectedCategory,
  };
}

export async function recordSearchHistory(params: {
  userId?: string;
  query: string;
  mode?: string;
  resultsCount: number;
}): Promise<void> {
  const q = params.query.trim();
  if (q.length < 2) return;
  await prisma.searchHistory
    .create({
      data: {
        userId: params.userId ?? null,
        query: q.slice(0, 200),
        mode: params.mode ?? null,
        resultsCount: params.resultsCount,
      },
    })
    .catch(() => undefined);
}
