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

describe("overnight final sweep hardening", () => {
  const headers = readFileSync("customHttp.yml", "utf8");

  it("keeps noindex and security headers on every route", () => {
    expect(headers).toContain('value: "noindex, nofollow"');
    expect(headers).toContain("X-Content-Type-Options");
    expect(headers).toContain("Referrer-Policy");
    expect(headers).toContain("X-Frame-Options");
    expect(headers).toContain("Strict-Transport-Security");
    // Location button needs geolocation for this origin only.
    expect(headers).toContain("geolocation=(self)");
    expect(headers).toContain("camera=()");
    // CSP is report-only with no report endpoint: no analytics or
    // error transport is enabled by collecting violations.
    expect(headers).toContain("Content-Security-Policy-Report-Only");
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).not.toContain("report-uri");
    expect(headers).not.toContain('"Content-Security-Policy"');
  });

  it("names exact remaining Donray decisions and holds launch", () => {
    for (const decision of [
      "Launch and indexation",
      "Held-out validation standard",
      "Data freeze acceptance",
      "Spacemail payment method",
      "Realtor notice itself is done",
      "Analytics / error reporting",
    ]) {
      expect(checklist).toContain(decision);
    }
    expect(checklist).toContain("Domain culdei.com connected");
    expect(checklist).toContain("domain\nconnected is not a launch");
  });

  it("gate registry records intro and SERP passed for exactly 31", () => {
    const places = (
      launchPlaces as unknown as {
        places: Array<{
          status: string;
          launchReady: boolean;
          gates: Record<string, string>;
        }>;
      }
    ).places;
    const proposed = places.filter((p) => p.status === "proposed-launch");
    expect(proposed).toHaveLength(31);
    for (const place of proposed) {
      expect(place.gates.uniqueIntro).toBe("passed");
      expect(place.gates.serpReview).toBe("passed");
      expect(place.launchReady).toBe(false);
    }
    expect(places.filter((p) => p.status === "reserve")).toHaveLength(13);
  });
});

describe("launch gate sign-off evidence (Jan 1, 2027 overnight)", () => {
  it("signs nearby, source/date, legalCopy for the 31, holds dataQuality", async () => {
    const { FEATURED_PLACE_SLUGS, GATED_PLACES } = await import("~/data/site");
    const places = (
      launchPlaces as unknown as {
        places: Array<{
          id: string;
          status: string;
          gates: Record<string, string>;
        }>;
      }
    ).places;
    const proposed = places.filter((p) => p.status === "proposed-launch");
    expect(proposed.map((p) => p.id).sort()).toEqual(
      [...FEATURED_PLACE_SLUGS].sort(),
    );
    for (const place of proposed) {
      expect(place.gates.nearbyCoverage).toBe("passed");
      expect(place.gates.sourceAndDate).toBe("passed");
      // Validation standard still pending; legalCopy signed
      // Jan 2, 2027 after mailbox activation.
      expect(place.gates.dataQuality).toBe("pending");
      expect(place.gates.legalCopy).toBe("passed");
      const gated = GATED_PLACES.find((g) => g.slug === place.id)!;
      expect(gated.gates.nearbyCoverage).toBe(true);
      expect(gated.gates.sourceAndDate).toBe(true);
      expect(gated.gates.dataQuality).toBe(false);
      expect(gated.gates.legalCopy).toBe(true);
      expect(gated.launchReady).toBe(false);
      expect(gated.status).toBe("tool-only");
    }
  });

  it("per-place nearby rows clear $50 inside the pinned radius", () => {
    const nearby = JSON.parse(
      readFileSync("data/nearby-evidence.json", "utf8"),
    ) as {
      origins: Array<{
        placeId: string;
        disposition: string;
        nearbyRadiusMiles: number;
        exhausted: boolean;
        nearby: Array<{
          monthlyDeltaCents: number;
          distanceTenthsMile: number;
        }>;
      }>;
    };
    const proposed = nearby.origins.filter((o) => o.disposition === "proposed");
    expect(proposed).toHaveLength(31);
    for (const origin of proposed) {
      expect(origin.exhausted).toBe(false);
      expect(origin.nearby.length).toBeGreaterThanOrEqual(3);
      for (const row of origin.nearby) {
        expect(row.monthlyDeltaCents).toBeLessThanOrEqual(-5000);
        expect(row.distanceTenthsMile).toBeLessThanOrEqual(
          origin.nearbyRadiusMiles * 10,
        );
      }
    }
  });

  it("source/date manifest names snapshot, vintages, and rollback", () => {
    const pack = readFileSync("docs/evidence/launch-gate-signoff.md", "utf8");
    for (const fact of [
      "evidence-2027-01-01-v3",
      "evidence-2027-01-01-v2",
      "ACS 2020-2024",
      "FHFA annual",
      "pointer change reopens",
      "not a launch freeze",
    ]) {
      expect(pack).toContain(fact);
    }
  });
});
