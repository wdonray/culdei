import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  analyticsAllowed,
  buildAnalyticsEvent,
  buildClientErrorReport,
  buildErrorReport,
  createAnalyticsTransport,
  createErrorReporter,
  createReportCap,
  parseClientErrorReport,
  privacyOptOut,
  routeClass,
  scrubString,
  scrubValue,
  sentryEnabled,
} from "#shared/observability";
import {
  buildClientErrorLogLine,
  buildHealth,
  buildLogLine,
  COST_ALERTS,
  COST_TARGET_USD,
  parseAnalyticsBody,
  parseErrorBody,
  resolveRequestId,
} from "../server/utils/observability";
import { CuldeiRepository, InMemoryTransport } from "../server/utils/dynamo";
import {
  setRepositoryForTests,
  storeAnalyticsEvent,
} from "../server/utils/runtime-data";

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

  it("same-origin /api path allowed; protocol-relative and tricks rejected", () => {
    expect(
      analyticsAllowed({ enabled: true, endpoint: "/api/analytics" }),
    ).toBe(true);
    for (const endpoint of [
      "//evil.example.com/api/analytics",
      "/api",
      "/analytics",
      "/api/analytics?budget=1",
      "/api/analytics#x",
      "\\evil.example.com",
      "http://culdei.com/api/analytics",
      "javascript:alert(1)",
    ]) {
      expect(analyticsAllowed({ enabled: true, endpoint }), endpoint).toBe(
        false,
      );
    }
    expect(
      analyticsAllowed({
        enabled: true,
        endpoint: "/api/analytics",
        doNotTrack: true,
      }),
    ).toBe(false);
    expect(
      analyticsAllowed({
        enabled: true,
        endpoint: "/api/analytics",
        globalPrivacyControl: true,
      }),
    ).toBe(false);
  });

  it("server honors DNT/GPC headers", () => {
    expect(privacyOptOut({ dnt: "1" })).toBe(true);
    expect(privacyOptOut({ secGpc: "1" })).toBe(true);
    expect(privacyOptOut({ dnt: "0", secGpc: "0" })).toBe(false);
    expect(privacyOptOut({})).toBe(false);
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
    expect(definitions.status).toBe("definitions-ready-to-apply");
    expect(definitions.targetMonthlyUsd).toBe(COST_TARGET_USD);
    expect(definitions.budgets.map((b) => b.name)).toEqual(
      COST_ALERTS.map((a) => a.name),
    );
    const raw = JSON.stringify(definitions);
    expect(raw).not.toMatch(/\b\d{12}\b/);
  });

  it("Sentry env bakes at build time, secrets never public (#236)", () => {
    const config = readFileSync(join(process.cwd(), "nuxt.config.ts"), "utf8");
    // Amplify SSR never sees env at runtime, so nuxt.config reads
    // it during the build; unset = empty = off. No literal DSN or
    // secret is committed.
    expect(config).toContain("process.env.NUXT_SENTRY_DSN");
    expect(config).toContain("process.env.NUXT_SENTRY_WEBHOOK_SECRET");
    expect(config).toContain("process.env.NUXT_GITHUB_TOKEN");
    expect(config).toContain("process.env.NUXT_PUBLIC_SENTRY_DSN");
    expect(config).not.toMatch(/https:\/\/[0-9a-f]{16,}@/);
    // Private keys stay above the public block.
    const publicAt = config.indexOf("public: {");
    expect(config.indexOf("sentryWebhookSecret")).toBeLessThan(publicAt);
    expect(config.indexOf("githubToken")).toBeLessThan(publicAt);
    const amplify = readFileSync(join(process.cwd(), "amplify.yml"), "utf8");
    expect(amplify).toContain("NUXT_SENTRY_WEBHOOK_SECRET");
    expect(amplify).toContain("present");
    expect(config).toContain('analyticsEndpoint: "/api/analytics"');
    expect(config).toContain("analyticsEnabled: true");
    const pkg = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies)).not.toContain("@sentry/nuxt");
    expect(Object.keys(pkg.dependencies)).not.toContain("@sentry/vue");
  });
});

describe("same-origin intake parsers (#129)", () => {
  it("analytics body re-validates and drops client date and sentinels", () => {
    const result = parseAnalyticsBody(
      JSON.stringify({
        event: "result_view",
        props: {
          monthly_band: "stretch",
          cash_band: "ready",
          monthlyBudgetCents: SENTINEL_BUDGET,
          place: SENTINEL_PLACE,
        },
        date: "1999-01-01",
      }),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        event: "result_view",
        props: { monthly_band: "stretch", cash_band: "ready" },
      },
    });
    expect(JSON.stringify(result)).not.toContain(String(SENTINEL_BUDGET));
    expect(JSON.stringify(result)).not.toContain(SENTINEL_PLACE);
  });

  it("analytics body rejects unknown events, bad JSON, and oversize", () => {
    expect(
      parseAnalyticsBody('{"event":"free_form","props":{}}'),
    ).toMatchObject({ ok: false, statusCode: 400 });
    expect(parseAnalyticsBody("not json")).toMatchObject({
      ok: false,
      statusCode: 400,
    });
    expect(parseAnalyticsBody(undefined)).toMatchObject({
      ok: false,
      statusCode: 400,
    });
    expect(
      parseAnalyticsBody(
        JSON.stringify({
          event: "page_view",
          props: { route: "home" },
          pad: "x".repeat(2_000),
        }),
      ),
    ).toMatchObject({ ok: false, statusCode: 413 });
  });

  it("client error payload is type, scrubbed message, route class only", () => {
    const payload = buildClientErrorReport(
      new TypeError(
        `failed for budget ${SENTINEL_BUDGET} at https://culdei.com/places/${SENTINEL_PLACE}?cash=${SENTINEL_CASH}`,
      ),
      `/places/${SENTINEL_PLACE}?budget=${SENTINEL_BUDGET}`,
    );
    expect(payload.type).toBe("TypeError");
    expect(payload.route).toBe("place");
    const json = JSON.stringify(payload);
    expect(json).not.toContain(String(SENTINEL_BUDGET));
    expect(json).not.toContain(String(SENTINEL_CASH));
    expect(json).not.toContain(SENTINEL_PLACE);
    expect(Object.keys(payload).sort()).toEqual(["message", "route", "type"]);
  });

  it("error body re-scrubs, validates type and route, drops extras", () => {
    const result = parseErrorBody(
      JSON.stringify({
        type: "evil type with spaces",
        message: `boom ${SENTINEL_BUDGET} a@b.example.com /places/${SENTINEL_PLACE}`,
        route: "not-a-route",
        stack: `at secret ${SENTINEL_PLACE}`,
        url: `https://culdei.com/places/${SENTINEL_PLACE}`,
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.type).toBe("Error");
      expect(result.value.route).toBe("other");
      const json = JSON.stringify(result.value);
      expect(json).not.toContain(String(SENTINEL_BUDGET));
      expect(json).not.toContain(SENTINEL_PLACE);
      expect(json).not.toContain("a@b.example.com");
      expect(json).not.toContain("stack");
    }
    expect(parseClientErrorReport({ message: "" })).toBeNull();
    expect(parseClientErrorReport(null)).toBeNull();
    expect(
      parseErrorBody(JSON.stringify({ message: "x".repeat(3_000) })),
    ).toMatchObject({ ok: false, statusCode: 413 });
  });

  it("client error log line is single-line JSON with no identifiers", () => {
    const line = buildClientErrorLogLine(
      { type: "TypeError", message: "boom", route: "place" },
      "req-12345678",
      new Date("2027-01-02T00:00:00Z"),
    );
    expect(line).not.toContain("\n");
    const parsed = JSON.parse(line) as {
      level: string;
      event: string;
      fields: Record<string, string>;
    };
    expect(parsed.level).toBe("error");
    expect(parsed.event).toBe("client.error");
    expect(parsed.fields).toEqual({
      errorType: "TypeError",
      message: "boom",
      routeClass: "place",
    });
    expect(line).not.toContain("userAgent");
  });

  it("report cap admits five per session and no more", () => {
    const admit = createReportCap(5);
    expect([admit(), admit(), admit(), admit(), admit()]).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(admit()).toBe(false);
  });
});

describe("privacy copy matches enabled analytics (#129)", () => {
  it("names what is counted, opt-outs, expiry, and error reports", () => {
    const site = readFileSync(join(process.cwd(), "app/data/site.ts"), "utf8");
    const section = site.slice(
      site.indexOf("Appearance and analytics"),
      site.indexOf("Hosting and rate limits"),
    );
    expect(section).toContain("counts a few things in aggregate");
    expect(section).toContain(
      "no cookies, no visitor ID, and no fingerprinting",
    );
    expect(section).toContain("never part of a count");
    expect(section).toContain("expire after 400 days");
    expect(section).toContain("Do Not Track or Global Privacy Control");
    expect(section).toContain("short error report");
    expect(section).not.toContain("off by default");
    expect(section).not.toContain("\u2014");
  });
});

describe("analytics storage (#129)", () => {
  afterEach(() => setRepositoryForTests(null));

  it("stores event items by server day; unconfigured stores nothing", async () => {
    setRepositoryForTests(null);
    expect(
      await storeAnalyticsEvent({
        event: "page_view",
        props: { route: "home" },
      }),
    ).toBe(false);
    const transport = new InMemoryTransport();
    setRepositoryForTests(new CuldeiRepository(transport));
    const now = new Date("2027-01-02T12:00:00Z");
    expect(
      await storeAnalyticsEvent(
        {
          event: "result_view",
          props: { monthly_band: "stretch", cash_band: "ready" },
        },
        now,
      ),
    ).toBe(true);
    expect(
      await storeAnalyticsEvent(
        {
          event: "result_view",
          props: { monthly_band: "stretch", cash_band: "ready" },
        },
        now,
      ),
    ).toBe(true);
    const rows = await transport.query("ANALYTICS#2027-01-02");
    expect(rows).toHaveLength(2); // same-ms events never overwrite
    expect(rows[0]?.itemType).toBe("analytics-event");
    expect(rows[0]?.sk).toMatch(/^EVENT#2027-01-02T12:00:00\.000Z#/);
    expect(rows[0]?.expiresAt).toBe(
      Math.floor(now.getTime() / 1000) + 400 * 24 * 3600,
    );
  });

  it("intake routes are private, rate limited, and opt-out aware", () => {
    const config = readFileSync(join(process.cwd(), "nuxt.config.ts"), "utf8");
    expect(config).toContain('"/api/analytics"');
    expect(config).toContain('"/api/errors"');
    const analytics = readFileSync(
      join(process.cwd(), "server/api/analytics.ts"),
      "utf8",
    );
    expect(analytics).toContain('consumeRateLimit(event, "analytics")');
    expect(analytics).toContain("privacyOptOut");
    expect(analytics).toContain("storeAnalyticsEvent");
    const errors = readFileSync(
      join(process.cwd(), "server/api/errors.ts"),
      "utf8",
    );
    expect(errors).toContain('consumeRateLimit(event, "errors")');
    expect(errors).toContain("buildClientErrorLogLine");
    expect(errors).not.toContain("storeAnalyticsEvent");
    const plugin = readFileSync(
      join(process.cwd(), "app/plugins/error-reporting.client.ts"),
      "utf8",
    );
    expect(plugin).toContain("errorHandler");
    expect(plugin).toContain("unhandledrejection");
    expect(plugin).toContain("createReportCap(5)");
  });
});
