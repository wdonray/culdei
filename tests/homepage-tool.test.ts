import { describe, expect, it } from "vitest";
import {
  budgetError,
  cashError,
  exactPlaceMatches,
  formatMoneyEntry,
  locationErrorMessage,
  normalizePlaceInput,
  parseSavedInputs,
  resolvePlaceMatches,
  roundCoordinate,
  type PlaceOption,
} from "~/composables/homepageTool";
import { parseMoneyInput } from "~/composables/format";
import {
  isValidCoordinates,
  nearestPlace,
} from "../server/utils/nearest-place";
import {
  PLACES,
  SAMPLE_PLACE_CENTERS,
  toSummary,
} from "../server/utils/places";

const springfields: PlaceOption[] = [
  { id: "springfield-il", name: "Springfield", state: "IL", zip: "62701" },
  { id: "springfield-mo", name: "Springfield", state: "MO", zip: "65806" },
  { id: "hamburg-nj", name: "Hamburg", state: "NJ", zip: "07419" },
];

describe("homepage money validation (#133)", () => {
  it("distinguishes empty, malformed, too small, and over the API bound", () => {
    expect(budgetError("")).toBe("Enter a monthly budget.");
    expect(budgetError("3.5k")).toBe("Use numbers only, like 3,500.");
    expect(budgetError("-500")).toBe("Use numbers only, like 3,500.");
    expect(budgetError("99")).toBe("Enter at least $100 per month.");
    expect(budgetError("50,000")).toBe("");
    // Over the shared contract bound: field error, not a failed API call.
    expect(budgetError("50,001")).toBe("At most $50,000 a month.");
    expect(budgetError("999999999")).toBe("At most $50,000 a month.");
  });

  it("cash allows zero and caps at the contract bound", () => {
    expect(cashError("")).toBe("Enter cash available.");
    expect(cashError("abc")).toBe("Use numbers only, like 50,000.");
    expect(cashError("0")).toBe("");
    expect(cashError("1,000,000")).toBe("");
    expect(cashError("1,000,001")).toBe("At most $1,000,000.");
  });

  it("pasted money formats on blur; unparseable text is left alone", () => {
    expect(formatMoneyEntry("$3,500.00")).toBe("3,500");
    expect(formatMoneyEntry("3500.5")).toBe("3,500.50");
    expect(formatMoneyEntry(" 50000 ")).toBe("50,000");
    expect(formatMoneyEntry("3.5k")).toBe("3.5k");
    expect(parseMoneyInput("3500.")).toBe(350_000);
  });
});

describe("place matching and disambiguation (#133)", () => {
  it("normalizes ZIP+4 and stray spacing", () => {
    expect(normalizePlaceInput(" 07419-1234 ")).toBe("07419");
    expect(normalizePlaceInput("Hamburg,   NJ")).toBe("Hamburg, NJ");
    expect(exactPlaceMatches("07419-1234", springfields)).toHaveLength(1);
    expect(exactPlaceMatches("hamburg, nj", springfields)).toHaveLength(1);
  });

  it("ambiguous bare names need a choice; qualified names resolve", () => {
    const ambiguous = resolvePlaceMatches("Springfield", springfields);
    expect(ambiguous.kind).toBe("ambiguous");
    if (ambiguous.kind === "ambiguous") {
      expect(ambiguous.matches.map((place) => place.state)).toEqual([
        "IL",
        "MO",
      ]);
    }
    expect(resolvePlaceMatches("Springfield, MO", springfields)).toEqual({
      kind: "resolved",
      place: springfields[1],
    });
    expect(resolvePlaceMatches("62701", springfields).kind).toBe("resolved");
  });

  it("partial or unknown text never silently resolves", () => {
    expect(resolvePlaceMatches("Spring", springfields).kind).toBe("uncovered");
    expect(resolvePlaceMatches("Nowhere, ZZ", springfields).kind).toBe(
      "uncovered",
    );
    expect(resolvePlaceMatches("", springfields).kind).toBe("uncovered");
  });
});

describe("saved inputs (#133)", () => {
  it("restores only place and money, ignoring smuggled fields", () => {
    const raw = JSON.stringify({
      place: "Hamburg, NJ",
      budget: "3,500",
      cash: "50,000",
      lat: 41.15,
      lng: -74.58,
    });
    expect(parseSavedInputs(raw)).toEqual({
      place: "Hamburg, NJ",
      budget: "3,500",
      cash: "50,000",
    });
  });

  it("discards corrupt, mistyped, oversized, and out-of-bounds data", () => {
    expect(parseSavedInputs(null)).toBeNull();
    expect(parseSavedInputs("{not json")).toBeNull();
    expect(parseSavedInputs('"Hamburg"')).toBeNull();
    expect(
      parseSavedInputs(
        JSON.stringify({ place: "Hamburg, NJ", budget: 3500, cash: "1" }),
      ),
    ).toBeNull();
    expect(
      parseSavedInputs(
        JSON.stringify({
          place: "x".repeat(81),
          budget: "3,500",
          cash: "50,000",
        }),
      ),
    ).toBeNull();
    expect(
      parseSavedInputs(
        JSON.stringify({ place: "Hamburg, NJ", budget: "60,000", cash: "1" }),
      ),
    ).toBeNull();
    expect(
      parseSavedInputs(
        JSON.stringify({ place: " ", budget: "3,500", cash: "50,000" }),
      ),
    ).toBeNull();
  });
});

describe("location helpers (#133)", () => {
  it("rounds coordinates to about 1 km", () => {
    expect(roundCoordinate(41.152345)).toBe(41.15);
    expect(roundCoordinate(-74.577777)).toBe(-74.58);
  });

  it("maps denial, timeout, and unavailable to plain sentences", () => {
    expect(locationErrorMessage(1)).toContain("Location is off");
    expect(locationErrorMessage(3)).toContain("timed out");
    expect(locationErrorMessage(2)).toContain("unavailable");
  });

  it("validates coordinate payloads strictly", () => {
    expect(isValidCoordinates({ lat: 41.15, lng: -74.58 })).toBe(true);
    expect(isValidCoordinates({ lat: 91, lng: 0 })).toBe(false);
    expect(isValidCoordinates({ lat: "41", lng: 0 })).toBe(false);
    expect(isValidCoordinates({ lat: 41, lng: -74, budget: 3500 })).toBe(false);
    expect(isValidCoordinates(null)).toBe(false);
  });

  it("finds the nearest sample center and refuses faraway guesses", () => {
    const centers = PLACES.map((place) => ({
      id: place.id,
      name: place.name,
      state: place.state,
      zip: place.zip,
      lat: SAMPLE_PLACE_CENTERS[place.id]!.lat,
      lon: SAMPLE_PLACE_CENTERS[place.id]!.lon,
    }));
    expect(nearestPlace(41.16, -74.57, centers)?.id).toBe("hamburg-nj");
    // Phoenix is covered in real data, far from every sample center.
    expect(nearestPlace(33.45, -112.07, centers)).toBeNull();
    expect(nearestPlace(41.16, -74.57, [])).toBeNull();
  });

  it("place summaries never carry town-center coordinates", () => {
    for (const place of PLACES) {
      const summary = toSummary(place) as Record<string, unknown>;
      expect(summary.lat).toBeUndefined();
      expect(summary.lon).toBeUndefined();
    }
  });
});
