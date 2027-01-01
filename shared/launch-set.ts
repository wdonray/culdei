// Launch-set proposal logic (#119). Internal evidence ranking only: the
// penalty orders candidates by how strong their non-displayed evidence is.
// It is never a place score, grade, or user-facing ranking, and selection
// here does not change launchReady or any gate in data/launch-places.json.

export interface CandidateEvidence {
  placeId: string;
  state: string;
  censusRegion: string;
  metroClass: string;
  relativeMoeBps: number;
  backtestAbsErrorBps: number;
  taxRelativeMoeBps: number;
  taxPassesGate: boolean;
  insuranceMedianBinRelativeMoeBps: number;
  insurancePassesGate: boolean;
  // Largest owner-occupied-unit share across place-county parts, bps.
  // 10000 for single-county places.
  largestCountyShareBps: number;
  countyCount: number;
}

export interface RankedCandidate extends CandidateEvidence {
  rank: number;
  evidencePenaltyBps: number;
  disposition: "proposed" | "reserve";
  dispositionReason: string;
}

// Penalty weights, in bps of modelled price. Relative MOE and backtest
// error count in full because both describe the displayed range directly.
// Tax and insurance MOEs count partially because they move one monthly
// line each. County-weight spread counts at one tenth: a place split
// across counties carries extra index-composition uncertainty even when
// the weighted method is ratified. A failed assumptions gate would add a
// flat 1000 bps fallback penalty; no candidate currently triggers it.
export function evidencePenaltyBps(c: CandidateEvidence): number {
  const fallback =
    (c.taxPassesGate ? 0 : 1000) + (c.insurancePassesGate ? 0 : 1000);
  return Math.round(
    c.relativeMoeBps +
      c.backtestAbsErrorBps +
      0.25 * c.taxRelativeMoeBps +
      0.1 * c.insuranceMedianBinRelativeMoeBps +
      (10_000 - c.largestCountyShareBps) / 10 +
      fallback,
  );
}

export const REGION_CAPS: Record<string, number> = {
  Northeast: 5,
  Midwest: 8,
  South: 11,
  West: 7,
};
export const STATE_CAP = 2;

// Greedy selection in evidence order under diversity caps. Caps are the
// cut line: a higher-ranked reserve is held only by its cap, and the
// reason is recorded per place so no exclusion is unexplained.
export function rankCandidates(
  candidates: CandidateEvidence[],
): RankedCandidate[] {
  const sorted = [...candidates].sort(
    (a, b) =>
      evidencePenaltyBps(a) - evidencePenaltyBps(b) ||
      a.placeId.localeCompare(b.placeId),
  );
  const regionCount = new Map<string, number>();
  const stateCount = new Map<string, number>();
  return sorted.map((c, i) => {
    const base = {
      ...c,
      rank: i + 1,
      evidencePenaltyBps: evidencePenaltyBps(c),
    };
    if ((stateCount.get(c.state) ?? 0) >= STATE_CAP) {
      return {
        ...base,
        disposition: "reserve" as const,
        dispositionReason: `State cap ${STATE_CAP}: ${c.state} already has ${STATE_CAP} proposed places with stronger evidence.`,
      };
    }
    if (
      (regionCount.get(c.censusRegion) ?? 0) >=
      (REGION_CAPS[c.censusRegion] ?? 0)
    ) {
      return {
        ...base,
        disposition: "reserve" as const,
        dispositionReason: `Region cap ${REGION_CAPS[c.censusRegion]} for ${c.censusRegion} reached by stronger-evidence places.`,
      };
    }
    stateCount.set(c.state, (stateCount.get(c.state) ?? 0) + 1);
    regionCount.set(c.censusRegion, (regionCount.get(c.censusRegion) ?? 0) + 1);
    return {
      ...base,
      disposition: "proposed" as const,
      dispositionReason: "Inside evidence cut line and diversity caps.",
    };
  });
}

// Unique-intro gate (#119). An intro passes only if it is measurably
// place-specific: 55-90 words, at least three numeric facts drawn from
// the evidence record, the data vintage named, no banned claim language,
// and low 5-word shingle overlap with every other intro in the set.
export const INTRO_MIN_WORDS = 55;
export const INTRO_MAX_WORDS = 90;
export const INTRO_MIN_NUMERIC_FACTS = 3;
export const INTRO_MAX_SHINGLE_OVERLAP = 0.2;

const BANNED_INTRO_TERMS = [
  "crime",
  "safe",
  "safety",
  "school",
  "demographic",
  "diversity score",
  "best place",
  "worst",
  "ranked",
  "ranking",
  "grade",
  "score",
  "up-and-coming",
  "gentrify",
  "family-friendly",
  "good neighborhood",
  "bad neighborhood",
];

export function introWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$%.,\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function shingles(text: string, size = 5): Set<string> {
  const words = introWords(text).map((w) => w.replace(/[.,]$/, ""));
  const out = new Set<string>();
  for (let i = 0; i + size <= words.length; i++) {
    out.add(words.slice(i, i + size).join(" "));
  }
  return out;
}

export function shingleOverlap(a: string, b: string): number {
  const sa = shingles(a);
  const sb = shingles(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const s of sa) if (sb.has(s)) shared++;
  return shared / (sa.size + sb.size - shared);
}

export function introGateFailures(text: string, others: string[]): string[] {
  const failures: string[] = [];
  const words = introWords(text);
  if (words.length < INTRO_MIN_WORDS || words.length > INTRO_MAX_WORDS) {
    failures.push(
      `word count ${words.length} outside ${INTRO_MIN_WORDS}-${INTRO_MAX_WORDS}`,
    );
  }
  const numericFacts = words.filter((w) => /\d/.test(w)).length;
  if (numericFacts < INTRO_MIN_NUMERIC_FACTS) {
    failures.push(
      `only ${numericFacts} numeric facts, need ${INTRO_MIN_NUMERIC_FACTS}`,
    );
  }
  if (!/20\d\d/.test(text)) failures.push("data vintage year not named");
  const lower = text.toLowerCase();
  for (const term of BANNED_INTRO_TERMS) {
    if (lower.includes(term)) failures.push(`banned term: ${term}`);
  }
  if (text.includes("—")) failures.push("em dash");
  for (const other of others) {
    const overlap = shingleOverlap(text, other);
    if (overlap > INTRO_MAX_SHINGLE_OVERLAP) {
      failures.push(
        `shingle overlap ${overlap.toFixed(2)} above ${INTRO_MAX_SHINGLE_OVERLAP}`,
      );
    }
  }
  return failures;
}
