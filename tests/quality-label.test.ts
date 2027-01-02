import { describe, expect, it } from "vitest";
import { qualityLabel, qualityLabelForRange } from "../shared/quality-label";

describe("quality label band", () => {
  it("uses the ratified 15% wider-range band", () => {
    expect(qualityLabel(875)).toBe("Modeled estimate."); // Hamburg
    expect(qualityLabel(1500)).toBe("Modeled estimate.");
    expect(qualityLabel(1501)).toBe("Wider estimate range than other places.");
  });

  it("derives the label from a stored survey range", () => {
    expect(qualityLabelForRange(33_615_300, 30_673_900, 36_556_600)).toBe(
      "Modeled estimate.",
    );
    expect(qualityLabelForRange(10_000_000, 8_000_000, 12_000_000)).toBe(
      "Wider estimate range than other places.",
    );
    expect(qualityLabelForRange(10_000_000, null, null)).toBe(
      "Modeled estimate.",
    );
  });
});
