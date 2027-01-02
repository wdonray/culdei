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
      "Terms operator, contact, liability",
      "Realtor.com notice",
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
