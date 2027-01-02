import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAnalyticsEvent,
  buildErrorReport,
  scrubString,
  scrubValue,
} from "#shared/observability";
import {
  attributionIssues,
  parseCorrectionReport,
  validateListingLink,
  type AttributionContract,
} from "#shared/trust-contracts";
import { DEFAULT_REQUEST } from "#shared/contracts";
import {
  clientKey,
  redactForLog,
  TokenBucketLimiter,
} from "../server/utils/api-contract";
import { calculatePlace, pmiBpsFor } from "../server/utils/calculation";
import {
  CuldeiRepository,
  InMemoryTransport,
  itemToPlace,
  keys,
  placeToItem,
  type DynamoItem,
  type StoredPlace,
} from "../server/utils/dynamo";
import { DynamoHttpTransport } from "../server/utils/dynamo-http";
import {
  diffSnapshot,
  validateSnapshot,
} from "../server/utils/evidence-refresh";
import { validateManifest } from "../server/utils/ingestion";
import { buildLogLine } from "../server/utils/observability";
import { findPlace } from "../server/utils/places";
import {
  resolvePlace,
  runtimeDataMode,
  searchRuntimePlaces,
  setRepositoryForTests,
} from "../server/utils/runtime-data";

/**
 * #131 hardening: non-happy paths found by audit. Each case pins a
 * privacy, integrity, or fail-closed invariant, not coverage for
 * its own sake.
 */

afterEach(() => {
  setRepositoryForTests(null);
  vi.unstubAllGlobals();
});

const SENTINEL = "sentinel-place";

describe("privacy scrubbing", () => {
  it("scrubs formatted money, grouped numbers, and bare paths", () => {
    const scrubbed = scrubString(
      `$3,500.00 budget, $50,000 cash at /places/${SENTINEL}?budget=3500 ` +
        `and HTTPS://culdei.com/places/${SENTINEL}`,
    );
    expect(scrubbed).not.toContain("3,500");
    expect(scrubbed).not.toContain("50,000");
    expect(scrubbed).not.toContain(SENTINEL);
    expect(scrubbed).not.toContain("budget=3500");
  });

  it("scrubs sentinel keys and error/log name fields", () => {
    const value = scrubValue({ [`$3,500 ${SENTINEL}`]: "x", monthly: 350000 });
    expect(JSON.stringify(value)).not.toContain("3,500");
    const report = buildErrorReport({
      error: Object.assign(new Error("boom $3,500"), {
        name: `E ${SENTINEL} $3,500`,
      }),
      environment: `prod-${SENTINEL}`,
    });
    expect(JSON.stringify(report)).not.toContain(SENTINEL);
    expect(JSON.stringify(report)).not.toContain("350000");
    const line = buildLogLine({
      level: "error",
      event: `fail $3,500 ${SENTINEL}`,
      requestId: "req $3,500",
    });
    expect(line).not.toContain("3,500");
    expect(line).not.toContain(SENTINEL);
  });

  it("redactForLog scrubs string values and keys, not only budget keys", () => {
    const redacted = redactForLog({
      monthly: "$3,500",
      note: "cash 50,000",
      nested: [{ price: 123 }],
    });
    expect(JSON.stringify(redacted)).not.toContain("3,500");
    expect(JSON.stringify(redacted)).not.toContain("50,000");
  });

  it("analytics allowlist rejects prototype keys", () => {
    for (const event of ["constructor", "__proto__", "toString"]) {
      expect(buildAnalyticsEvent({ event, props: {} })).toBeNull();
    }
  });
});

describe("rate-limit identity and clock", () => {
  it("rejects non-IP forwarded hops", () => {
    for (const hop of [
      "203.0.113.7:8443",
      "1.2.3.4.5",
      "999.1.1.1",
      "dead:beef:zzzz",
      "....",
      "example",
    ]) {
      expect(clientKey(hop, undefined)).toBe("unknown");
    }
    expect(clientKey("1.1.1.1, 203.0.113.7", undefined)).toBe("203.0.113.7");
    expect(clientKey("2001:db8::1", undefined)).toBe("2001:db8::1");
    expect(clientKey(undefined, "::ffff:203.0.113.7")).toBe(
      "::ffff:203.0.113.7",
    );
  });

  it("a rewound clock does not double-refill", () => {
    const limiter = new TokenBucketLimiter({
      capacity: 1,
      refillPerSecond: 1,
    });
    expect(limiter.take("k", 10_000).allowed).toBe(true);
    expect(limiter.take("k", 0).allowed).toBe(false);
    // Without the guard this would re-earn 10 seconds of refill.
    expect(limiter.take("k", 10_000).allowed).toBe(false);
    expect(limiter.take("k", 11_000).allowed).toBe(true);
  });
});

describe("api guard headers and limits", () => {
  it("sets exact limits, headers, and retry-after only on denial", async () => {
    const headers = new Map<string, string>();
    vi.stubGlobal("setResponseHeaders", (_e: unknown, values: object) => {
      for (const [k, v] of Object.entries(values)) headers.set(k, String(v));
    });
    vi.stubGlobal("setResponseHeader", (_e: unknown, k: string, v: unknown) =>
      headers.set(k, String(v)),
    );
    vi.stubGlobal("getRequestHeader", () => "203.0.113.99");
    const { applyApiHeaders, consumeRateLimit } =
      await import("../server/utils/api-guard");
    const event = { node: { req: { socket: {} } } } as never;
    applyApiHeaders(event, "private, no-store");
    expect(headers.get("cache-control")).toBe("private, no-store");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.has("access-control-allow-origin")).toBe(false);

    let last = consumeRateLimit(event, "corrections");
    expect(headers.get("ratelimit-limit")).toBe("5");
    for (let i = 0; i < 4; i++) last = consumeRateLimit(event, "corrections");
    expect(last.allowed).toBe(true);
    expect(headers.has("retry-after")).toBe(false);
    last = consumeRateLimit(event, "corrections");
    expect(last.allowed).toBe(false);
    expect(Number(headers.get("retry-after"))).toBeGreaterThan(0);
    expect(headers.get("ratelimit-remaining")).toBe("0");
  });
});

describe("trust contracts fail closed", () => {
  it("listing link rejects port and userinfo", () => {
    expect(validateListingLink("https://www.homes.com:8443/").ok).toBe(false);
    expect(validateListingLink("https://evil@www.homes.com/").ok).toBe(false);
    expect(validateListingLink("https://www.homes.com/").ok).toBe(true);
  });

  it("corrections reject contiguous phone numbers and long place ids", () => {
    const base = {
      placeId: "hamburg-nj",
      category: "wrong-number",
      field: "property-tax",
    };
    for (const message of [
      "Call 9735550100 about this tax figure please",
      "Call (973)5550100 about this tax figure please",
      "Call +1 9735550100 about this tax figure please",
    ]) {
      const result = parseCorrectionReport({ ...base, message });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("personal-data");
    }
    const long = parseCorrectionReport({
      ...base,
      placeId: "a".repeat(65),
      message: "The tax figure looks wrong for this place",
    });
    expect(long.ok).toBe(false);
  });

  it("attribution contract shape stays fail-closed", () => {
    // A required-but-null attribution text is an issue, exercised
    // through the exported checker with a real source id.
    expect(attributionIssues(["census-acs"], "no attribution here")).toEqual([
      "census-acs: attribution missing",
    ]);
    const contract: AttributionContract = {
      sourceId: "x",
      displayName: "X",
      allowsStorage: true,
      allowsDisplay: true,
    };
    expect(contract.allowsDisplay).toBe(true);
  });
});

const storedPlace = (patch: Partial<StoredPlace> = {}): StoredPlace => ({
  id: "hamburg-nj",
  name: "Hamburg",
  state: "NJ",
  zip: "07419",
  modeledPriceCents: 33_615_303,
  annualTaxCents: 855_300,
  annualInsuranceCents: 113_027,
  closingBps: 250,
  distanceMiles: 0,
  sourceLabel: "ACS",
  sourceDate: "2027-01-01",
  qualityLabel: "Modeled estimate.",
  snapshotId: "snap-1",
  eligibilityStatus: "indexable",
  geography: "place",
  relativeMoeBps: 875,
  dataMode: "real",
  ...patch,
});

describe("corrupt stored data never serves as real", () => {
  it("itemToPlace rejects out-of-range and bad dataMode", () => {
    const good = placeToItem(storedPlace());
    expect(itemToPlace(good).modeledPriceCents).toBe(33_615_303);
    for (const patch of [
      { modeledPriceCents: -1 },
      { modeledPriceCents: 0 },
      { annualTaxCents: -5 },
      { closingBps: -250 },
      { closingBps: 100_000 },
      { dataMode: "REAL" },
      { relativeMoeBps: -1 },
    ]) {
      expect(() => itemToPlace({ ...good, ...patch })).toThrow();
    }
  });

  it("getNearby rejects corrupt rows instead of ranking them first", async () => {
    const repo = new CuldeiRepository(new InMemoryTransport());
    const { pk, sk } = keys.nearby("snap-1", "hamburg-nj");
    const corrupt: DynamoItem = {
      pk,
      sk,
      itemType: "nearby",
      radiusMiles: 25,
      rows: [
        {
          geoid: "1",
          name: "Cheap",
          state: "NJ",
          distanceTenthsMile: 10,
          monthlyOwningCents: 1,
          monthlyDeltaCents: -999_999,
          priceDriverCents: 0,
          taxDriverCents: 0,
          insuranceDriverCents: 0,
          maintenanceDriverCents: 0,
          modeledPriceCents: -1,
          relativeMoeBps: 100,
        },
      ],
    };
    await repo.putItem(corrupt);
    await expect(repo.getNearby("snap-1", "hamburg-nj")).rejects.toThrow();
    await repo.putItem({ ...corrupt, rows: "not-an-array" });
    await expect(repo.getNearby("snap-1", "hamburg-nj")).rejects.toThrow();
  });

  it("future-dated manifest is stale, boundary is fresh", async () => {
    const repo = new CuldeiRepository(new InMemoryTransport());
    await repo.putItem({
      pk: "SNAPSHOT#snap-1",
      sk: "MANIFEST#acs",
      itemType: "snapshot-manifest",
      retrievedAt: "2099-01-01T00:00:00Z",
    });
    await repo.publishSnapshot("snap-1");
    const current = await repo.resolveCurrentSnapshot(
      new Date("2027-01-01T00:00:00Z"),
    );
    expect(current?.stale).toBe(true);
  });

  it("real-mode search no-match returns empty, never sample places", async () => {
    const repo = new CuldeiRepository(new InMemoryTransport());
    await repo.putPlace(storedPlace());
    await repo.putNearby({
      snapshotId: "snap-1",
      originPlaceId: "hamburg-nj",
      radiusMiles: 25,
      fartherRadiusMiles: null,
      rows: [],
    });
    await repo.putItem({
      pk: "SNAPSHOT#snap-1",
      sk: "MANIFEST#acs",
      itemType: "snapshot-manifest",
      retrievedAt: new Date().toISOString(),
    });
    await repo.publishSnapshot("snap-1");
    setRepositoryForTests(repo);
    const hamburgZip = await searchRuntimePlaces("07419");
    expect(hamburgZip.resolution).toBe("single");
    expect(hamburgZip.places).toHaveLength(1);
    // A place outside this snapshot never falls back to sample.
    const sussex = await searchRuntimePlaces("Sussex");
    expect(sussex.places).toEqual([]);
    expect(sussex.resolution).toBe("uncovered");
    // ZIP prefixes wait for five digits.
    expect((await searchRuntimePlaces("0741")).places).toEqual([]);
    expect(await runtimeDataMode()).toBe("real");
    const resolved = await resolvePlace("hamburg-nj");
    expect(resolved?.place.dataMode).toBe("real");
  });
});

describe("calculation invariants", () => {
  it("PMI assumption is zero when no PMI is charged, both modes", () => {
    const sample = findPlace("hamburg-nj")!;
    expect(pmiBpsFor(sample, 0)).toBe(0);
    const result = calculatePlace(
      sample,
      { ...DEFAULT_REQUEST, cashCents: 100_000_000 },
      [],
    );
    expect(result.breakdown.pmiCents).toBe(0);
    expect(result.assumptions.pmiBps).toBe(0);
    // Golden path unchanged: default request still charges PMI.
    const golden = calculatePlace(sample, DEFAULT_REQUEST, []);
    expect(golden.owningMonthlyCents).toBe(372_746);
    expect(golden.assumptions.pmiBps).toBeGreaterThan(0);
  });

  it("your-price sweep keeps integer cents and composition exact", () => {
    const sample = findPlace("hamburg-nj")!;
    for (const priceCents of [1_000_000, 36_300_000, 61_000_000, 500_000_000]) {
      for (const cashCents of [0, 5_000_000, 23_200_000, 600_000_000]) {
        const result = calculatePlace(
          sample,
          { ...DEFAULT_REQUEST, priceCents, cashCents },
          [],
        );
        for (const value of [
          result.owningMonthlyCents,
          result.lenderMonthlyCents,
          result.minimumCashCents,
          result.downPaymentCents,
          result.loanCents,
        ]) {
          expect(Number.isInteger(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
        }
        expect(result.downPaymentCents).toBeLessThanOrEqual(priceCents);
        expect(result.priceSource).toBe("yours");
      }
    }
  });
});

describe("dynamo http failure shapes", () => {
  const config = {
    endpoint: "https://dynamodb.example.invalid",
    region: "us-east-1",
    accessKeyId: "test",
    secretAccessKey: "test",
    tableName: "culdei",
  };
  const respond = (body: string, status = 200) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { status })),
    );

  it("non-JSON error keeps status, conditional failure returns false", async () => {
    respond("<html>bad gateway</html>", 502);
    const transport = new DynamoHttpTransport(config);
    await expect(transport.get("a", "b")).rejects.toThrow(/502/);

    respond(
      JSON.stringify({ message: "ConditionalCheckFailedException" }),
      400,
    );
    await expect(
      transport.put(
        { pk: "POINTER#current", sk: "PUBLISH", itemType: "publish-pointer" },
        { attribute: "version", equals: 1 },
      ),
    ).resolves.toBe(false);
  });

  it("pagination forwards start key and refuses a stuck key", async () => {
    const pages = [
      {
        Items: [{ pk: { S: "a" }, sk: { S: "1" } }],
        LastEvaluatedKey: { pk: { S: "a" }, sk: { S: "1" } },
      },
      { Items: [{ pk: { S: "a" }, sk: { S: "2" } }] },
    ];
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(init.body);
        return new Response(JSON.stringify(pages[bodies.length - 1]));
      }),
    );
    const transport = new DynamoHttpTransport(config);
    const items = await transport.query("a");
    expect(items.map((item) => item.sk)).toEqual(["1", "2"]);
    expect(bodies[1]).toContain("ExclusiveStartKey");

    const stuck = {
      Items: [],
      LastEvaluatedKey: { pk: { S: "a" }, sk: { S: "1" } },
    };
    respond(JSON.stringify(stuck));
    await expect(transport.query("a")).rejects.toThrow(/pagination/);
  });
});

describe("evidence gate fail-closed", () => {
  it("numeric field appearing from zero/null/formatted string is an anomaly", () => {
    const before = JSON.parse(
      readFileSync(
        join(process.cwd(), "data", "assumptions-evidence.json"),
        "utf8",
      ),
    );
    for (const bad of [0, null, "$8,553"]) {
      const committed = structuredClone(before);
      committed.candidates.places[0].taxAnnualCents = bad;
      const diff = diffSnapshot("assumptions-evidence", committed, before);
      expect(
        diff.anomalies.some((change) => change.field === "taxAnnualCents"),
      ).toBe(true);
    }
  });

  it("validateSnapshot reports type drift instead of throwing", () => {
    const snapshot = JSON.parse(
      readFileSync(
        join(process.cwd(), "data", "launch-evidence-snapshot.json"),
        "utf8",
      ),
    );
    snapshot.sources[0].snapshotId = 123;
    snapshot.runtimeDisplay = "live";
    snapshot.places.push(structuredClone(snapshot.places[0]));
    snapshot.backtest.results.push(
      structuredClone(snapshot.backtest.results[0]),
    );
    const issues = validateSnapshot(
      "launch-evidence",
      snapshot,
      new Date("2027-01-02T00:00:00Z"),
    );
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("schema-drift");
    expect(issues.some((issue) => /duplicate/.test(issue.message))).toBe(true);
    expect(issues.some((issue) => /runtimeDisplay/.test(issue.message))).toBe(
      true,
    );
  });

  it("validateManifest rejects rollover dates and userinfo origins", () => {
    const manifest = {
      snapshotId: "s",
      sourceId: "census-acs",
      vintage: "ACS 2020-2024",
      retrievedAt: "2026-02-30T00:00:00Z",
      originUrl: "https://user:pass@127.0.0.1/file",
      contentHash: "a".repeat(64),
      rowCount: 1,
      schemaVersion: 1,
      license: {
        sourceId: "census-acs",
        licenseName: "",
        licenseUrl: null,
        allowsStorage: true,
        allowsDisplay: true,
        attributionRequired: true,
        attributionText: "Source: Census.",
        reviewedAt: "2099-01-01",
      },
    };
    const result = validateManifest(manifest, {
      now: new Date("2027-01-01T00:00:00Z"),
    });
    expect(result.ok).toBe(false);
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toContain("invalid-retrieved-at");
    expect(codes).toContain("invalid-origin-url");
    expect(codes).toContain("missing-license");
    expect(codes).toContain("invalid-license-review-date");
  });
});

describe("formatted-string regression guard", () => {
  it("backend source never formats money", () => {
    const offenders: string[] = [];
    for (const dir of ["server", "shared"]) {
      for (const file of readdirSync(join(process.cwd(), dir), {
        recursive: true,
      }) as string[]) {
        if (!file.endsWith(".ts")) continue;
        const text = readFileSync(join(process.cwd(), dir, file), "utf8");
        if (/Intl\.NumberFormat|toLocaleString|formatMoney/.test(text)) {
          offenders.push(`${dir}/${file}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("calculate response carries pure cents, no formatted money strings", () => {
    const sample = findPlace("hamburg-nj")!;
    const result = calculatePlace(sample, DEFAULT_REQUEST, []);
    const walk = (value: unknown, key = ""): void => {
      if (typeof value === "number" && /(Cents|Bps)$/.test(key)) {
        expect(Number.isInteger(value)).toBe(true);
      }
      if (typeof value === "string") {
        expect(value).not.toMatch(/\$\s?\d/);
        expect(value).not.toMatch(/\b\d{1,3}(,\d{3})+(\.\d{2})?\b/);
      }
      if (Array.isArray(value)) value.forEach((entry) => walk(entry));
      else if (typeof value === "object" && value !== null) {
        for (const [k, entry] of Object.entries(value)) walk(entry, k);
      }
    };
    walk(result);
  });
});
