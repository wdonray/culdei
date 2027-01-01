import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyticsAllowed,
  buildAnalyticsEvent,
  buildErrorReport,
  createAnalyticsTransport,
  createErrorReporter,
  routeClass,
  scrubString,
  scrubValue,
  sentryEnabled,
} from "#shared/observability";
import {
  buildHealth,
  buildLogLine,
  COST_ALERTS,
  COST_TARGET_USD,
  resolveRequestId,
} from "../server/utils/observability";

const SENTINEL_BUDGET = 987_654_321;
const SENTINEL_CASH = 876_543_210;
const SENTINEL_PLACE = "sentinel-free-text-place-entry";

describe("analytics taxonomy allowlist", () => {
  it("accepts taxonomy events with enum props only", () => {
    expect(
      buildAnalyticsEvent({ event: "page_view", props: { route: "home" } }),
    ).toEqual({ event: "page_view", props: { route: "home" } });
    expect(
      buildAnalyticsEvent({
        event: "result_view",
        props: { monthly_band: "stretch", cash_band: "ready" },
      }),
    ).not.toBeNull();
    expect(
      buildAnalyticsEvent({ event: "result_tab", props: { tab: "places" } }),
    ).not.toBeNull();
    expect(
      buildAnalyticsEvent({
        event: "share_action",
        props: { action: "copy_summary", outcome: "success" },
      }),
    ).not.toBeNull();
  });

  it("sentinels cannot survive the builder", () => {
    const built = buildAnalyticsEvent({
      event: "result_view",
      props: {
        monthly_band: "stretch",
        cash_band: "ready",
        monthlyBudgetCents: SENTINEL_BUDGET,
        cashCents: SENTINEL_CASH,
        place: SENTINEL_PLACE,
      },
    });
    const json = JSON.stringify(built);
    expect(json).not.toContain(String(SENTINEL_BUDGET));
    expect(json).not.toContain(String(SENTINEL_CASH));
    expect(json).not.toContain(SENTINEL_PLACE);
    // Non-enum values and partial events are dropped entirely.
    expect(
      buildAnalyticsEvent({
        event: "result_view",
        props: { monthly_band: String(SENTINEL_BUDGET), cash_band: "ready" },
      }),
    ).toBeNull();
    expect(buildAnalyticsEvent({ event: "page_view", props: {} })).toBeNull();
    expect(
      buildAnalyticsEvent({ event: "free_form", props: { route: "home" } }),
    ).toBeNull();
  });

  it("route class drops query, hash, and slugs", () => {
    expect(routeClass("/")).toBe("home");
    expect(
      routeClass(`/places/${SENTINEL_PLACE}?budget=${SENTINEL_BUDGET}`),
    ).toBe("place");
    expect(routeClass("/guides/some-guide#cash")).toBe("guide");
    expect(routeClass("/privacy")).toBe("trust");
    expect(routeClass(`https://culdei.com/places/x?q=${SENTINEL_PLACE}`)).toBe(
      "place",
    );
    expect(routeClass("/wp-admin")).toBe("other");
  });
});

describe("analytics consent and transport", () => {
  const endpoint = "https://analytics.example.com/collect";
  it("disabled by default, DNT/GPC honored, HTTPS required", () => {
    expect(analyticsAllowed({})).toBe(false);
    expect(analyticsAllowed({ enabled: true, endpoint })).toBe(true);
    expect(
      analyticsAllowed({ enabled: true, endpoint, doNotTrack: true }),
    ).toBe(false);
    expect(
      analyticsAllowed({ enabled: true, endpoint, globalPrivacyControl: true }),
    ).toBe(false);
    expect(
      analyticsAllowed({ enabled: true, endpoint: "http://x.example.com" }),
    ).toBe(false);
  });

  it("payload has date only, no identifiers", () => {
    const sent: string[] = [];
    const transport = createAnalyticsTransport(
      { enabled: true, endpoint },
      (_endpoint, body) => sent.push(body),
      () => new Date("2027-01-01T23:59:59Z"),
    );
    expect(
      transport({
        event: "page_view",
        props: { route: "home", budget: SENTINEL_BUDGET },
      }),
    ).toBe(true);
    expect(JSON.parse(sent[0] as string)).toEqual({
      event: "page_view",
      props: { route: "home" },
      date: "2027-01-01",
    });
    const disabled = createAnalyticsTransport({}, (_e, body) =>
      sent.push(body),
    );
    expect(disabled({ event: "page_view", props: { route: "home" } })).toBe(
      false,
    );
    expect(sent).toHaveLength(1);
  });
});

describe("scrubbing", () => {
  it("redacts sensitive keys at any depth and scrubs strings", () => {
    const scrubbed = scrubValue({
      nested: {
        monthlyBudgetCents: SENTINEL_BUDGET,
        cashCents: SENTINEL_CASH,
        placeQuery: SENTINEL_PLACE,
        note: `mail me at a@b.example.com or see https://culdei.com/places/${SENTINEL_PLACE}?budget=${SENTINEL_BUDGET} code 123456`,
      },
    });
    const json = JSON.stringify(scrubbed);
    expect(json).not.toContain(String(SENTINEL_BUDGET));
    expect(json).not.toContain(String(SENTINEL_CASH));
    expect(json).not.toContain(SENTINEL_PLACE);
    expect(json).not.toContain("a@b.example.com");
    expect(json).not.toContain("123456");
  });

  it("scrubString keeps known paths, drops the rest", () => {
    expect(scrubString("see https://culdei.com/privacy?x=1")).toContain(
      "https://culdei.com/privacy",
    );
    expect(scrubString("see https://culdei.com/secret-path")).toContain(
      "/[redacted]",
    );
  });
});

describe("error reporting", () => {
  it("report is Sentry-shaped with no headers, body, cookies, or user", () => {
    const report = buildErrorReport({
      error: new Error(
        `failed for budget ${SENTINEL_BUDGET} at https://culdei.com/places/${SENTINEL_PLACE}?cash=${SENTINEL_CASH}`,
      ),
      url: `https://culdei.com/places/${SENTINEL_PLACE}?budget=${SENTINEL_BUDGET}`,
      method: "POST",
      release: "abc123",
      extra: { cashCents: SENTINEL_CASH, step: "calculate" },
    });
    const json = JSON.stringify(report);
    expect(json).not.toContain(String(SENTINEL_BUDGET));
    expect(json).not.toContain(String(SENTINEL_CASH));
    expect(json).not.toContain(SENTINEL_PLACE);
    expect(report).not.toHaveProperty("user");
    expect(report.request).toEqual({
      url: "https://culdei.com/[route:place]",
      method: "POST",
    });
    expect(report.release).toBe("abc123");
    expect(report.tags.route).toBe("place");
  });

  it("disabled without a valid DSN; sampling honored", () => {
    expect(sentryEnabled({})).toBe(false);
    expect(sentryEnabled({ dsn: "not-a-dsn" })).toBe(false);
    expect(
      sentryEnabled({ dsn: "https://publickey@o0.ingest.sentry.io/123" }),
    ).toBe(true);
    const sent: unknown[] = [];
    const off = createErrorReporter({}, (r) => sent.push(r));
    expect(off({ error: new Error("x") })).toBe(false);
    const sampledOut = createErrorReporter(
      { dsn: "https://publickey@o0.ingest.sentry.io/123", sampleRate: 0 },
      (r) => sent.push(r),
      () => 0.5,
    );
    expect(sampledOut({ error: new Error("x") })).toBe(false);
    const on = createErrorReporter(
      { dsn: "https://publickey@o0.ingest.sentry.io/123", sampleRate: 1 },
      (r) => sent.push(r),
      () => 0.5,
    );
    expect(on({ error: new Error("x") })).toBe(true);
    expect(sent).toHaveLength(1);
  });
});

describe("server logs, request id, health", () => {
  it("log line is allowlisted JSON with scrubbed fields", () => {
    const line = buildLogLine({
      level: "warn",
      event: "calculate.rate_limited",
      requestId: "req-12345678",
      url: `/api/calculate?budget=${SENTINEL_BUDGET}`,
      status: 429,
      durationMs: 12.6,
      fields: { cashCents: SENTINEL_CASH, bucket: "calculate" },
      now: new Date("2027-01-01T00:00:00Z"),
    });
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.route).toBe("other");
    expect(parsed.durationMs).toBe(13);
    expect(line).not.toContain(String(SENTINEL_BUDGET));
    expect(line).not.toContain(String(SENTINEL_CASH));
    expect(line).not.toContain("userAgent");
  });

  it("request id honors well-formed inbound, mints otherwise", () => {
    expect(resolveRequestId("abc-12345678", () => "minted")).toBe(
      "abc-12345678",
    );
    expect(resolveRequestId(`evil ${SENTINEL_PLACE}`, () => "minted")).toBe(
      "minted",
    );
    expect(resolveRequestId(undefined, () => "minted")).toBe("minted");
  });

  it("health names sample mode truthfully and exposes no config", () => {
    const health = buildHealth({
      sampleData: true,
      now: new Date("2027-01-01T00:00:00Z"),
    });
    expect(health).toEqual({
      status: "ok",
      release: "dev",
      time: "2027-01-01T00:00:00.000Z",
      dataMode: "sample-seed",
      checks: { app: "ok" },
    });
  });
});

describe("cost alerts as code", () => {
  it("thresholds ascend around the $5 target, definitions gated", () => {
    expect(COST_TARGET_USD).toBe(5);
    expect(COST_ALERTS.map((a) => a.thresholdUsd)).toEqual([2.5, 5, 10]);
    const definitions = JSON.parse(
      readFileSync(
        join(process.cwd(), "docs/backend/cost-alerts.json"),
        "utf8",
      ),
    ) as {
      status: string;
      targetMonthlyUsd: number;
      budgets: { name: string }[];
    };
    expect(definitions.status).toBe("definitions-only-gated-on-141");
    expect(definitions.targetMonthlyUsd).toBe(COST_TARGET_USD);
    expect(definitions.budgets.map((b) => b.name)).toEqual(
      COST_ALERTS.map((a) => a.name),
    );
    const raw = JSON.stringify(definitions);
    expect(raw).not.toMatch(/\b\d{12}\b/);
  });

  it("no DSN, endpoint, or SDK dependency in the repo config", () => {
    const config = readFileSync(join(process.cwd(), "nuxt.config.ts"), "utf8");
    expect(config).toContain('sentryDsn: ""');
    expect(config).toContain('analyticsEndpoint: ""');
    expect(config).toContain("analyticsEnabled: false");
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies)).not.toContain("@sentry/nuxt");
    expect(Object.keys(pkg.dependencies)).not.toContain("@sentry/vue");
  });
});
