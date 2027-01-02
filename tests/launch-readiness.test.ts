import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sitemapPaths } from "~/data/site";

const checklist = readFileSync("docs/launch-readiness.md", "utf8");
const launchPlaces = JSON.parse(
  readFileSync("data/launch-places.json", "utf8"),
) as { places: Array<{ launchReady: boolean }> };

describe("launch readiness checklist (#142)", () => {
  it("states not launch-ready and names every required area", () => {
    expect(checklist).toContain("**Not launch-ready.**");
    for (const area of [
      "Data freeze for launch",
      "Held-out sale-price validation",
      "Any-ZIP coverage",
      "Per-place unique intros",
      "Per-place SERP review",
      "Realtor.com link",
      "Corrections intake open",
      "Domain culdei.com connected",
      "DynamoDB provisioned",
      "Budget and cost alerts",
    ]) {
      expect(checklist).toContain(area);
    }
  });

  it("keeps every place unlaunched while blockers remain", () => {
    expect(launchPlaces.places.every((place) => !place.launchReady)).toBe(true);
    expect(sitemapPaths().some((path) => path.startsWith("/places"))).toBe(
      false,
    );
    expect(checklist).toContain("Public launch requires");
  });
});
