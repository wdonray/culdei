import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_REQUEST } from "#shared/contracts";
import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  clientKey,
  etagFor,
  ifNoneMatchMatches,
  isJsonContentType,
  MAX_CALCULATE_BODY_BYTES,
  MAX_SEARCH_QUERY_LENGTH,
  parseCalculateBody,
  parseSearchQuery,
  PLACES_CACHE_CONTROL,
  redactForLog,
  TokenBucketLimiter,
} from "../server/utils/api-contract";
import { calculatePlace } from "../server/utils/calculation";
import { findPlace, searchPlaces } from "../server/utils/places";

const SENTINEL_BUDGET = 987_654_321;
const SENTINEL_CASH = 876_543_210;

describe("calculate body contract", () => {
  it("accepts the frontend request exactly as sent", () => {
    const parsed = parseCalculateBody(JSON.stringify(DEFAULT_REQUEST));
    expect(parsed).toEqual({ ok: true, request: DEFAULT_REQUEST });
  });

  it("rejects malformed JSON without echoing money values", () => {
    const parsed = parseCalculateBody(
      `{"monthlyBudgetCents":${SENTINEL_BUDGET},"cashCents":${SENTINEL_CASH}`,
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.statusCode).toBe(400);
      expect(parsed.code).toBe("invalid-json");
      expect(JSON.stringify(parsed)).not.toContain(String(SENTINEL_BUDGET));
      expect(JSON.stringify(parsed)).not.toContain(String(SENTINEL_CASH));
    }
    expect(parseCalculateBody(undefined).ok).toBe(false);
    expect(parseCalculateBody("").ok).toBe(false);
    expect(parseCalculateBody("null").ok).toBe(false);
    expect(parseCalculateBody("[]").ok).toBe(false);
  });

  it("rejects invalid values and unknown fields without echoing them", () => {
    for (const body of [
      { ...DEFAULT_REQUEST, monthlyBudgetCents: SENTINEL_BUDGET },
      { ...DEFAULT_REQUEST, cashCents: SENTINEL_CASH },
      { ...DEFAULT_REQUEST, monthlyBudgetCents: 350_000.5 },
      { ...DEFAULT_REQUEST, ssn: "sentinel-extra-field" },
      { ...DEFAULT_REQUEST, placeId: "Hamburg NJ!" },
      { ...DEFAULT_REQUEST, placeId: "a".repeat(65) },
      { placeId: "hamburg-nj" },
    ]) {
      const parsed = parseCalculateBody(JSON.stringify(body));
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.statusCode).toBe(400);
        expect(parsed.code).toBe("invalid-request");
        const serialized = JSON.stringify(parsed);
        expect(serialized).not.toContain(String(SENTINEL_BUDGET));
        expect(serialized).not.toContain(String(SENTINEL_CASH));
        expect(serialized).not.toContain("sentinel-extra-field");
      }
    }
  });

  it("bounds body size before parsing", () => {
    const oversized = JSON.stringify({
      ...DEFAULT_REQUEST,
      placeId: "a".repeat(MAX_CALCULATE_BODY_BYTES),
    });
    const parsed = parseCalculateBody(oversized);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.statusCode).toBe(413);
      expect(parsed.code).toBe("payload-too-large");
    }
  });

  it("requires a JSON content type", () => {
    expect(isJsonContentType("application/json")).toBe(true);
    expect(isJsonContentType("application/json; charset=utf-8")).toBe(true);
    expect(isJsonContentType("Application/JSON")).toBe(true);
    expect(isJsonContentType("text/plain")).toBe(false);
    expect(isJsonContentType("application/x-www-form-urlencoded")).toBe(false);
    expect(isJsonContentType(undefined)).toBe(false);
  });

  it("pins the error body shape", () => {
    expect(apiError(400, "invalid-request", "Check the numbers.")).toEqual({
      error: true,
      statusCode: 400,
      statusMessage: "Check the numbers.",
      data: { code: "invalid-request" },
    });
  });
});

describe("search query contract", () => {
  it("accepts a missing or bounded query", () => {
    expect(parseSearchQuery(undefined)).toEqual({ ok: true, query: "" });
    expect(parseSearchQuery("hamburg")).toEqual({
      ok: true,
      query: "hamburg",
    });
    expect(parseSearchQuery("a".repeat(MAX_SEARCH_QUERY_LENGTH)).ok).toBe(true);
  });

  it("rejects repeated, non-string, and oversized queries", () => {
    for (const value of [
      ["a", "b"],
      42,
      "a".repeat(MAX_SEARCH_QUERY_LENGTH + 1),
    ]) {
      const parsed = parseSearchQuery(value);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.code).toBe("invalid-query");
    }
  });

  it("caps result count", () => {
    expect(searchPlaces("pa", 2)).toHaveLength(2);
    expect(searchPlaces("pa", 0)).toEqual([]);
    expect(searchPlaces("pa").length).toBeLessThanOrEqual(10);
  });
});

describe("cache policy", () => {
  it("keeps calculate private and places public with stale window", () => {
    expect(CALCULATE_CACHE_CONTROL).toBe("private, no-store");
    expect(PLACES_CACHE_CONTROL).toContain("public");
    expect(PLACES_CACHE_CONTROL).toContain("max-age=3600");
    expect(PLACES_CACHE_CONTROL).toContain("stale-while-revalidate=86400");
    expect(PLACES_CACHE_CONTROL).not.toContain("no-store");
  });

  it("etags are stable per body and change with the body", () => {
    const body = JSON.stringify({ places: [] });
    expect(etagFor(body)).toBe(etagFor(body));
    expect(etagFor(body)).not.toBe(etagFor(JSON.stringify({ places: [1] })));
    expect(ifNoneMatchMatches(etagFor(body), etagFor(body))).toBe(true);
    expect(ifNoneMatchMatches(`W/${etagFor(body)}`, etagFor(body))).toBe(true);
    expect(ifNoneMatchMatches("*", etagFor(body))).toBe(true);
    expect(ifNoneMatchMatches('"other"', etagFor(body))).toBe(false);
    expect(ifNoneMatchMatches(undefined, etagFor(body))).toBe(false);
  });
});

describe("rate limiting", () => {
  it("allows the burst, then denies with a retry delay", () => {
    const limiter = new TokenBucketLimiter({
      capacity: 3,
      refillPerSecond: 1,
    });
    expect(limiter.take("1.2.3.4", 0).allowed).toBe(true);
    expect(limiter.take("1.2.3.4", 0).remaining).toBe(1);
    expect(limiter.take("1.2.3.4", 0).allowed).toBe(true);
    const denied = limiter.take("1.2.3.4", 0);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBe(1);
    // A different client is unaffected.
    expect(limiter.take("5.6.7.8", 0).allowed).toBe(true);
  });

  it("refills over time and caps at capacity", () => {
    const limiter = new TokenBucketLimiter({
      capacity: 2,
      refillPerSecond: 1,
    });
    limiter.take("ip", 0);
    limiter.take("ip", 0);
    expect(limiter.take("ip", 500).allowed).toBe(false);
    expect(limiter.take("ip", 1_000).allowed).toBe(true);
    // Long idle does not bank more than the burst capacity.
    expect(limiter.take("ip", 60_000).remaining).toBe(1);
    expect(limiter.take("ip", 60_000).allowed).toBe(true);
    expect(limiter.take("ip", 60_000).allowed).toBe(false);
  });

  it("bounds the key map against rotating keys", () => {
    const limiter = new TokenBucketLimiter({
      capacity: 1,
      refillPerSecond: 1,
      maxKeys: 5,
    });
    for (let index = 0; index < 50; index += 1) {
      limiter.take(`10.0.0.${index}`, 0);
    }
    expect(limiter.size).toBeLessThanOrEqual(5);
  });

  it("keys on the edge-appended forwarded hop, not spoofable entries", () => {
    expect(clientKey("9.9.9.9, 203.0.113.7", "10.0.0.1")).toBe("203.0.113.7");
    expect(clientKey(undefined, "127.0.0.1")).toBe("127.0.0.1");
    expect(clientKey("not-an-ip", undefined)).toBe("unknown");
    expect(clientKey(undefined, undefined)).toBe("unknown");
    expect(clientKey("a".repeat(200), undefined)).toBe("unknown");
  });
});

describe("privacy", () => {
  it("redacts budget and cash at any depth before logging", () => {
    const redacted = redactForLog({
      monthlyBudgetCents: SENTINEL_BUDGET,
      nested: [{ cashCents: SENTINEL_CASH, placeId: "hamburg-nj" }],
    });
    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain(String(SENTINEL_BUDGET));
    expect(serialized).not.toContain(String(SENTINEL_CASH));
    expect(serialized).toContain("hamburg-nj");
  });

  it("API routes and guard log nothing", () => {
    for (const file of [
      "server/api/calculate.ts",
      "server/api/places.ts",
      "server/utils/api-contract.ts",
      "server/utils/api-guard.ts",
    ]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/console\.|createLogger|useLogger/);
    }
  });
});

describe("calculate response contract", () => {
  it("is pure and idempotent: same request, same body, no mutation", () => {
    const place = findPlace("hamburg-nj");
    expect(place).toBeDefined();
    const request = Object.freeze({ ...DEFAULT_REQUEST });
    const first = calculatePlace(place!, request);
    const second = calculatePlace(place!, request);
    expect(second).toEqual(first);
    expect(request).toEqual(DEFAULT_REQUEST);
    // Hamburg golden numbers stay put.
    expect(first.owningMonthlyCents).toBe(372_746);
    expect(first.lenderMonthlyCents).toBe(327_371);
    expect(first.minimumCashCents).toBe(3_510_830);
  });

  it("carries pure integer cents and basis points in money fields", () => {
    const place = findPlace("hamburg-nj")!;
    const response = calculatePlace(place, DEFAULT_REQUEST);
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (typeof value !== "object" || value === null) return;
      for (const [key, entry] of Object.entries(value)) {
        if (/(Cents|Bps)$/.test(key) && entry !== null) {
          expect(Number.isInteger(entry), key).toBe(true);
        }
        walk(entry);
      }
    };
    walk(response);
  });
});
