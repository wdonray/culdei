import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  introGateFailures,
  rankCandidates,
  shingleOverlap,
  type CandidateEvidence,
} from "../shared/launch-set";
import { PLACE_INTROS } from "../shared/place-intros";
import { FEATURED_PLACE_SLUGS, findGatedPlace, isIndexable } from "~/data/site";

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), path), "utf8")) as T;
}

interface LaunchPlaces {
  places: Array<{
    id: string;
    state: string;
    censusRegion: string;
    metroClass: string;
    status: string;
    launchReady: boolean;
  }>;
}
interface Snapshot {
  backtest: {
    results: Array<{
      placeId: string;
      relativeMoeBps: number;
      backtestSignedErrorBps: number;
    }>;
  };
  multiCounty: {
    places: Array<{
      placeId: string;
      currentParts: Array<{ shareBps: number }>;
    }>;
  };
}
interface Assumptions {
  candidates: {
    places: Array<{
      placeId: string;
      taxRelativeMoeBps: number;
      taxPassesGate: boolean;
      insuranceMedianBinRelativeMoeBps: number;
      insurancePassesGate: boolean;
    }>;
  };
}
interface Proposal {
  status: string;
  proposedCount: number;
  reserveCount: number;
  diversity: {
    regionCounts: Record<string, number>;
    stateCount: number;
    metroCounts: Record<string, number>;
  };
  ranking: Array<{
    rank: number;
    placeId: string;
    evidencePenaltyBps: number;
    disposition: string;
    dispositionReason: string;
  }>;
  serpObservation: { sample: Array<{ placeId: string; query: string }> };
  uniqueIntroGate: {
    exemplars: Array<{ placeId: string; text: string; wordCount: number }>;
  };
}

const launch = readJson<LaunchPlaces>("data/launch-places.json");
const snapshot = readJson<Snapshot>("data/launch-evidence-snapshot.json");
const assumptions = readJson<Assumptions>("data/assumptions-evidence.json");
const proposal = readJson<Proposal>("data/launch-set-proposal.json");

function evidence(): CandidateEvidence[] {
  const backtest = new Map(
    snapshot.backtest.results.map((r) => [r.placeId, r]),
  );
  const multi = new Map(snapshot.multiCounty.places.map((p) => [p.placeId, p]));
  const assumed = new Map(
    assumptions.candidates.places.map((p) => [p.placeId, p]),
  );
  return launch.places
    .filter((p) => p.status !== "tool-only")
    .map((p) => {
      const b = backtest.get(p.id)!;
      const a = assumed.get(p.id)!;
      const parts = multi.get(p.id)?.currentParts;
      return {
        placeId: p.id,
        state: p.state,
        censusRegion: p.censusRegion,
        metroClass: p.metroClass,
        relativeMoeBps: b.relativeMoeBps,
        backtestAbsErrorBps: Math.abs(b.backtestSignedErrorBps),
        taxRelativeMoeBps: a.taxRelativeMoeBps,
        taxPassesGate: a.taxPassesGate,
        insuranceMedianBinRelativeMoeBps: a.insuranceMedianBinRelativeMoeBps,
        insurancePassesGate: a.insurancePassesGate,
        largestCountyShareBps: parts
          ? Math.max(...parts.map((part) => part.shareBps))
          : 10_000,
        countyCount: parts?.length ?? 1,
      };
    });
}

describe("launch-set proposal (#119)", () => {
  it("ranking is deterministic and matches the recorded proposal", () => {
    const first = rankCandidates(evidence());
    const second = rankCandidates([...evidence()].reverse());
    expect(second).toEqual(first);
    expect(first).toHaveLength(44);
    expect(
      first.map((r) => [
        r.rank,
        r.placeId,
        r.evidencePenaltyBps,
        r.disposition,
      ]),
    ).toEqual(
      proposal.ranking.map((r) => [
        r.rank,
        r.placeId,
        r.evidencePenaltyBps,
        r.disposition,
      ]),
    );
  });

  it("proposes 25-50 places with diversity caps and a reason for every reserve", () => {
    const ranked = rankCandidates(evidence());
    const proposed = ranked.filter((r) => r.disposition === "proposed");
    const reserve = ranked.filter((r) => r.disposition === "reserve");
    expect(proposed.length).toBe(proposal.proposedCount);
    expect(proposed.length).toBeGreaterThanOrEqual(25);
    expect(proposed.length).toBeLessThanOrEqual(50);
    expect(reserve.length).toBe(proposal.reserveCount);
    for (const r of reserve) expect(r.dispositionReason).toMatch(/cap/);
    const regions = new Map<string, number>();
    const states = new Map<string, number>();
    for (const r of proposed) {
      regions.set(r.censusRegion, (regions.get(r.censusRegion) ?? 0) + 1);
      states.set(r.state, (states.get(r.state) ?? 0) + 1);
    }
    expect(Object.fromEntries(regions)).toEqual(
      proposal.diversity.regionCounts,
    );
    expect(states.size).toBe(proposal.diversity.stateCount);
    expect(Math.max(...states.values())).toBeLessThanOrEqual(2);
    expect(regions.size).toBe(4);
  });

  it("changes no launch status: Hamburg tool-only, nobody launch-ready", () => {
    expect(proposal.status).toBe("proposal-only-not-launch-ready");
    for (const p of launch.places) expect(p.launchReady).toBe(false);
    expect(launch.places.find((p) => p.id === "hamburg-nj")?.status).toBe(
      "tool-only",
    );
    expect(proposal.ranking.map((r) => r.placeId)).not.toContain("hamburg-nj");
  });

  it("records a SERP sample of at least 12 candidates with queries", () => {
    expect(proposal.serpObservation.sample.length).toBeGreaterThanOrEqual(12);
    const candidateIds = new Set(proposal.ranking.map((r) => r.placeId));
    for (const s of proposal.serpObservation.sample) {
      expect(candidateIds.has(s.placeId)).toBe(true);
      expect(s.query.length).toBeGreaterThan(10);
    }
  });

  it("exemplar intros pass the unique-intro gate pairwise", () => {
    const exemplars = proposal.uniqueIntroGate.exemplars;
    expect(exemplars).toHaveLength(3);
    for (const e of exemplars) {
      expect(e.wordCount).toBe(e.text.split(/\s+/).length);
      const others = exemplars.filter((o) => o !== e).map((o) => o.text);
      expect(introGateFailures(e.text, others)).toEqual([]);
    }
  });

  it("all 31 launch intros pass the gate pairwise and stay fenced", () => {
    expect(Object.keys(PLACE_INTROS).sort()).toEqual(
      [...FEATURED_PLACE_SLUGS].sort(),
    );
    const texts = Object.values(PLACE_INTROS);
    for (const [slug, text] of Object.entries(PLACE_INTROS)) {
      const others = texts.filter((t) => t !== text);
      expect(introGateFailures(text, others), slug).toEqual([]);
      const place = findGatedPlace(slug);
      expect(place?.intro).toBe(text);
      expect(place?.gates.uniqueIntro).toBe(true);
      expect(place?.gates.serpReview).toBe(true);
      // Fence: intro plus SERP alone never index a page.
      expect(place?.launchReady).toBe(false);
      expect(place && isIndexable(place)).toBe(false);
    }
    expect(findGatedPlace("hamburg-nj")?.intro).toBe("");
  });

  it("intro gate rejects a name-swapped template and banned claims", () => {
    const [a, b] = proposal.uniqueIntroGate.exemplars;
    const swapped = a.text.replaceAll("Phoenix", "Allentown");
    expect(shingleOverlap(swapped, a.text)).toBeGreaterThan(0.2);
    expect(introGateFailures(swapped, [a.text]).length).toBeGreaterThan(0);
    expect(
      introGateFailures(`${b.text} A safe area with great schools.`, []),
    ).toContain("banned term: safe");
    expect(introGateFailures("Too short.", []).length).toBeGreaterThan(0);
  });
});
