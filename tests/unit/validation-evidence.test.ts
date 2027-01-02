import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  summarizeValidation,
  type ValidationObservation,
} from "../../server/utils/validation";

const evidence = JSON.parse(
  readFileSync("data/validation-evidence.json", "utf8"),
);

describe("first deed validation dataset (#131)", () => {
  it("aggregates only, n>=30, summaries recompute from observations", () => {
    const all: ValidationObservation[] = [
      ...evidence.connecticut,
      ...evidence.allegheny,
    ];
    expect(all.length).toBeGreaterThan(40);
    for (const obs of all) {
      expect(obs.transactionCount).toBeGreaterThanOrEqual(30);
      expect(Object.keys(obs).sort()).toEqual([
        "geographyId",
        "heldOutMedianCents",
        "modelledCents",
        "relativeMoeBps",
        "transactionCount",
        "tuningSet",
      ]);
    }
    expect(summarizeValidation(all, "deed")).toEqual(
      evidence.summary.combinedPrimary,
    );
  });

  it("HMDA track and claim boundary are recorded, no accuracy claim", () => {
    expect(evidence.hmdaCountyTrack.status).toBe("done");
    expect(evidence.summary.hmdaCounty.count).toBeGreaterThan(2000);
    expect(evidence.claimBoundary).toContain("No national");
  });
});
