import { describe, expect, it } from "vitest";
import { DEFAULT_REQUEST } from "#shared/contracts";
import { buildAnalyticsEvent } from "../shared/observability";
import {
  addComparePlace,
  comparePlaceMeta,
  comparePriceBasis,
  compareRequest,
  compareShareText,
  parseStoredComparePlaces,
  removeComparePlace,
  replaceComparePlace,
  serializeComparePlaces,
} from "../app/composables/compare";
import type { PlaceOption } from "../app/composables/homepageTool";
import { calculatePlace } from "../server/utils/calculation";
import { PLACES } from "../server/utils/places";

const hamburg: PlaceOption = {
  id: "hamburg-nj",
  name: "Hamburg",
  state: "NJ",
  zip: "07419",
};
const allentown: PlaceOption = {
  id: "allentown-pa",
  name: "Allentown",
  state: "PA",
  zip: "18101",
};
const sussex: PlaceOption = {
  id: "sussex-nj",
  name: "Sussex",
  state: "NJ",
  zip: "07461",
};
const bethlehem: PlaceOption = {
  id: "bethlehem-pa",
  name: "Bethlehem",
  state: "PA",
  zip: "18015",
};

describe("compare places order and limits (#143)", () => {
  it("preserves user order and never sorts by cost", () => {
    // Allentown is cheaper than Sussex; adding Sussex first must
    // keep Sussex first.
    let slots = addComparePlace([{ place: hamburg }], sussex)!;
    slots = addComparePlace(slots, allentown)!;
    expect(slots.map((slot) => slot.place.id)).toEqual([
      "hamburg-nj",
      "sussex-nj",
      "allentown-pa",
    ]);
  });

  it("caps at three places and rejects duplicates", () => {
    const full = [{ place: hamburg }, { place: sussex }, { place: allentown }];
    expect(addComparePlace(full, bethlehem)).toBeNull();
    expect(addComparePlace([{ place: hamburg }], hamburg)).toBeNull();
  });

  it("swaps in place and removes without reshuffling", () => {
    const slots = [{ place: hamburg }, { place: sussex }, { place: allentown }];
    expect(
      replaceComparePlace(slots, 1, bethlehem)!.map((s) => s.place.id),
    ).toEqual(["hamburg-nj", "bethlehem-pa", "allentown-pa"]);
    expect(replaceComparePlace(slots, 1, allentown)).toBeNull();
    expect(removeComparePlace(slots, 1).map((s) => s.place.id)).toEqual([
      "hamburg-nj",
      "allentown-pa",
    ]);
  });
});

describe("compare math equals single-place math (#143)", () => {
  it("added place uses identical inputs and matches its single result", () => {
    const origin = calculatePlace(PLACES[0]!, DEFAULT_REQUEST);
    const request = compareRequest(DEFAULT_REQUEST, "allentown-pa");
    const compared = calculatePlace(PLACES[1]!, request);
    const single = calculatePlace(PLACES[1]!, {
      ...DEFAULT_REQUEST,
      placeId: "allentown-pa",
    });
    expect(compared.owningMonthlyCents).toBe(single.owningMonthlyCents);
    expect(compared.lenderMonthlyCents).toBe(single.lenderMonthlyCents);
    expect(compared.minimumCashCents).toBe(single.minimumCashCents);
    expect(compared.verdictBand).toBe(single.verdictBand);
    // Nearby delta pinned in golden-integration: compare agrees.
    expect(compared.owningMonthlyCents - origin.owningMonthlyCents).toBe(
      -142_805,
    );
  });

  it("your-price stays origin-only; tier rides along with fallback", () => {
    const submitted = {
      ...DEFAULT_REQUEST,
      priceCents: 40_000_000,
      priceTier: "typical" as const,
    };
    expect(compareRequest(submitted, "allentown-pa").priceCents).toBeNull();
    const tiered = { ...DEFAULT_REQUEST, priceTier: "lower" as const };
    const request = compareRequest(tiered, "allentown-pa");
    expect(request.priceTier).toBe("lower");
    // Sample places have no tiers: server falls back and reports
    // typical, and the basis label says typical (seed v3 safe).
    const result = calculatePlace(PLACES[1]!, request);
    expect(result.priceTier).toBe("typical");
    expect(comparePriceBasis(result)).toContain("Typical modeled price");
  });

  it("labels sample and county/state bases per column", () => {
    const sample = calculatePlace(PLACES[0]!, DEFAULT_REQUEST);
    expect(comparePlaceMeta(sample)).toContain("Sample data");
    const county = {
      ...sample,
      dataMode: "real" as const,
      place: { ...sample.place, geography: "county" as const },
    };
    expect(comparePlaceMeta(county)).toBe("County estimate · Modeled estimate");
  });
});

describe("compare privacy (#143)", () => {
  it("share text excludes budget, cash, and your-price amounts", () => {
    const origin = calculatePlace(PLACES[0]!, {
      ...DEFAULT_REQUEST,
      priceCents: 41_234_500,
    });
    const added = calculatePlace(
      PLACES[1]!,
      compareRequest(DEFAULT_REQUEST, "allentown-pa"),
    );
    const text = compareShareText([origin, added]);
    expect(text).toContain("Hamburg, NJ");
    expect(text).toContain("Allentown, PA");
    expect(text).toContain("no ranking");
    expect(text).not.toContain("$3,500");
    expect(text).not.toContain("$50,000");
    expect(text).not.toContain("$412,345");
    expect(text.toLowerCase()).not.toContain("winner");
    expect(text.toLowerCase()).not.toContain("best");
    expect(text.toLowerCase()).not.toContain("cheapest");
  });

  it("stored compare list carries place ids and labels only", () => {
    const stored = serializeComparePlaces([allentown, sussex]);
    expect(stored).not.toContain("3500");
    expect(parseStoredComparePlaces(stored)).toEqual([allentown, sussex]);
    // Amounts smuggled into storage discard the whole list.
    expect(
      parseStoredComparePlaces(
        JSON.stringify([{ ...allentown, budget: "3500" }]),
      ),
    ).toEqual([]);
    expect(parseStoredComparePlaces("not json")).toEqual([]);
    expect(parseStoredComparePlaces(null)).toEqual([]);
  });

  it("analytics drops sentinel amounts and place names", () => {
    const built = buildAnalyticsEvent({
      event: "compare_action",
      props: {
        action: "add",
        count: "2",
        budget: "350000",
        place: "Hamburg",
      },
    });
    expect(built).toEqual({
      event: "compare_action",
      props: { action: "add", count: "2" },
    });
  });
});
