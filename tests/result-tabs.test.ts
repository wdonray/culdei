import { describe, expect, it } from "vitest";
import { nextSection, sectionFromHash } from "~/composables/resultTabs";

describe("result tabs", () => {
  it("maps legacy section hashes to tabs", () => {
    expect(sectionFromHash("#breakdown")).toBe("breakdown");
    expect(sectionFromHash("#cash-needed")).toBe("cash-needed");
    expect(sectionFromHash("#places")).toBe("places");
    expect(sectionFromHash("#sources")).toBe("sources");
    expect(sectionFromHash("#verdict")).toBeNull();
    expect(sectionFromHash("")).toBeNull();
  });

  it("guides monthly to cash to nearby to context", () => {
    expect(nextSection("breakdown")?.id).toBe("cash-needed");
    expect(nextSection("cash-needed")?.id).toBe("places");
    expect(nextSection("places")?.id).toBe("sources");
    expect(nextSection("sources")).toBeNull();
  });
});
