import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANALYTICS_METHOD,
  buildAnalyticsSummary,
  countAnalyticsEvents,
} from "#shared/analytics-summary";
import {
  CURRENT_RELEASE,
  RELEASES,
  formatReleaseDate,
  isNewerVersion,
  parseVersion,
} from "#shared/releases";
import { createSentryReporter, sentryTarget } from "#shared/sentry";
import {
  fetchDeployedVersion,
  shouldPromptUpdate,
} from "../app/composables/updateCheck";
import {
  analyticsEventItem,
  CuldeiRepository,
  InMemoryTransport,
} from "../server/utils/dynamo";
import {
  readAnalyticsSummary,
  setRepositoryForTests,
} from "../server/utils/runtime-data";
import {
  createGitHubIssueClient,
  dedupeMarker,
  handleSentryWebhook,
  parseSentryWebhook,
  verifySentrySignature,
  type GitHubIssueClient,
} from "../server/utils/sentry-webhook";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("version single source of truth (#232/#235)", () => {
  it("package.json, release registry, README tag, and lockfile agree", () => {
    const pkg = JSON.parse(read("package.json")) as { version?: string };
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(CURRENT_RELEASE.version).toBe(pkg.version);
    expect(read("README.md")).toContain(`**Version: v${pkg.version}**`);
    const lock = JSON.parse(read("package-lock.json")) as {
      version?: string;
      packages: Record<string, { version?: string }>;
    };
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[""]?.version).toBe(pkg.version);
  });

  it("registry is newest-first with plain-English notes", () => {
    const dates = RELEASES.map((release) => release.date);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const release of RELEASES) {
      expect(parseVersion(release.version)).not.toBeNull();
      expect(release.notes.length).toBeGreaterThan(0);
      for (const note of release.notes) {
        expect(note).not.toMatch(/[0-9a-f]{40}/);
      }
    }
    expect(formatReleaseDate(CURRENT_RELEASE.date)).toMatch(
      /^[A-Z][a-z]+ \d{1,2}, \d{4}$/,
    );
    expect(formatReleaseDate("2027-13-01")).toBe("2027-13-01");
    expect(formatReleaseDate("soon")).toBe("soon");
  });

  it("compares versions strictly", () => {
    expect(parseVersion("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("1.2")).toBeNull();
    expect(parseVersion(123)).toBeNull();
    expect(isNewerVersion("0.1.0", "0.1.1")).toBe(true);
    expect(isNewerVersion("0.1.0", "0.2.0")).toBe(true);
    expect(isNewerVersion("0.1.0", "1.0.0")).toBe(true);
    expect(isNewerVersion("0.1.0", "0.1.0")).toBe(false);
    expect(isNewerVersion("0.1.0", "0.0.9")).toBe(false);
    expect(isNewerVersion("0.1.0", "banana")).toBe(false);
    expect(isNewerVersion(null, "9.9.9")).toBe(false);
  });
});

describe("refresh prompt logic (#234)", () => {
  it("prompts only for a newer, undismissed deployed version", () => {
    expect(
      shouldPromptUpdate({ bakedVersion: "0.1.0", deployedVersion: "0.2.0" }),
    ).toBe(true);
    expect(
      shouldPromptUpdate({ bakedVersion: "0.1.0", deployedVersion: "0.1.0" }),
    ).toBe(false);
    expect(
      shouldPromptUpdate({ bakedVersion: "0.1.0", deployedVersion: "0.0.1" }),
    ).toBe(false);
    expect(
      shouldPromptUpdate({ bakedVersion: "0.1.0", deployedVersion: null }),
    ).toBe(false);
    expect(
      shouldPromptUpdate({
        bakedVersion: "0.1.0",
        deployedVersion: "0.2.0",
        dismissedVersion: "0.2.0",
      }),
    ).toBe(false);
    expect(
      shouldPromptUpdate({
        bakedVersion: "0.1.0",
        deployedVersion: "0.3.0",
        dismissedVersion: "0.2.0",
      }),
    ).toBe(true);
  });

  it("fetches the deployed version no-store and fails silent", async () => {
    const ok = vi.fn(async () =>
      Response.json({ version: "0.2.0", releaseDate: "2027-01-03" }),
    );
    await expect(
      fetchDeployedVersion(ok as unknown as typeof fetch),
    ).resolves.toBe("0.2.0");
    expect(ok).toHaveBeenCalledWith(
      "/api/version",
      expect.objectContaining({ cache: "no-store" }),
    );
    const offline = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(
      fetchDeployedVersion(offline as unknown as typeof fetch),
    ).resolves.toBeNull();
    const bad = vi.fn(async () => new Response("no", { status: 502 }));
    await expect(
      fetchDeployedVersion(bad as unknown as typeof fetch),
    ).resolves.toBeNull();
    const malformed = vi.fn(async () => Response.json({ version: 42 }));
    await expect(
      fetchDeployedVersion(malformed as unknown as typeof fetch),
    ).resolves.toBeNull();
  });
});

describe("public analytics summary (#233)", () => {
  it("is honestly unavailable without a readable store", () => {
    const summary = buildAnalyticsSummary(null, new Date("2027-01-02T12:00Z"));
    expect(summary).toEqual({
      status: "unavailable",
      asOf: "2027-01-02",
      ranges: { "7d": null, "30d": null, all: null },
    });
    expect(buildAnalyticsSummary({ status: "collecting" }).status).toBe(
      "unavailable",
    );
    expect(buildAnalyticsSummary("junk").status).toBe("unavailable");
  });

  it("keeps named aggregate counts and drops everything else", () => {
    const summary = buildAnalyticsSummary({
      status: "collecting",
      userId: "sentinel-user",
      budget: 987654,
      ranges: {
        "7d": {
          pageViews: 120.9,
          resultsSeen: 40,
          resultTabs: 9,
          shareActions: 2,
          email: "sentinel@example.com",
          cash: 876543,
        },
        "30d": { pageViews: -5, resultsSeen: "many" },
        all: null,
      },
    });
    expect(summary.status).toBe("collecting");
    expect(summary.ranges["7d"]).toEqual({
      pageViews: 120,
      resultsSeen: 40,
      resultTabs: 9,
      shareActions: 2,
    });
    expect(summary.ranges["30d"]).toEqual({
      pageViews: 0,
      resultsSeen: 0,
      resultTabs: 0,
      shareActions: 0,
    });
    expect(JSON.stringify(summary)).not.toContain("sentinel");
    expect(JSON.stringify(summary)).not.toContain("987654");
  });

  afterEach(() => setRepositoryForTests(null));

  it("counts stored day-partition events into ranges", async () => {
    const repo = new CuldeiRepository(new InMemoryTransport());
    const now = new Date("2027-01-20T12:00:00Z");
    const seed = async (date: string, event: string, suffix: string) =>
      repo.putItem(
        analyticsEventItem(
          { event, props: {} } as never,
          date,
          `${date}T00:00:00.000Z`,
          suffix,
          now,
        ),
      );
    await seed("2027-01-20", "page_view", "a");
    await seed("2027-01-20", "result_view", "b");
    await seed("2027-01-10", "page_view", "c");
    await seed("2027-01-02", "share_action", "d");
    setRepositoryForTests(repo);
    const summary = await readAnalyticsSummary(now);
    expect(summary.status).toBe("collecting");
    expect(summary.ranges["7d"]).toMatchObject({
      pageViews: 1,
      resultsSeen: 1,
      shareActions: 0,
    });
    expect(summary.ranges["30d"]).toMatchObject({
      pageViews: 2,
      shareActions: 1,
    });
    expect(summary.ranges.all).toEqual(summary.ranges["30d"]);
    // Second read hits the five-minute cache.
    await expect(readAnalyticsSummary(now)).resolves.toEqual(summary);
    setRepositoryForTests(null);
    // No repository configured in tests: honestly unavailable.
    await expect(readAnalyticsSummary(now)).resolves.toMatchObject({
      status: "unavailable",
    });
  });

  it("methodology matches the Privacy page facts", () => {
    const site = read("app/data/site.ts");
    for (const phrase of [
      "aggregate",
      "no cookies, no visitor ID, and no fingerprinting",
      "Unique visitors are not counted",
      "place you typed are never part of a count",
      "Counts expire after 400 days",
    ]) {
      expect(ANALYTICS_METHOD.join(" ").toLowerCase()).toContain(
        phrase.toLowerCase(),
      );
      expect(site.toLowerCase()).toContain(phrase.toLowerCase());
    }
    expect(site).toContain("Do Not Track or Global Privacy Control");
    expect(
      countAnalyticsEvents([
        "page_view",
        "page_view",
        "result_view",
        "result_tab",
        "share_action",
        "calculation_error",
        42,
      ]),
    ).toEqual({
      pageViews: 2,
      resultsSeen: 1,
      resultTabs: 1,
      shareActions: 1,
    });
  });
});

describe("Sentry transport (#236)", () => {
  const dsn = "https://abc123@o1.ingest.us.sentry.io/456";

  it("derives the envelope target without echoing the DSN", () => {
    expect(sentryTarget(dsn)).toEqual({
      envelopeUrl: "https://o1.ingest.us.sentry.io/api/456/envelope/",
      publicKey: "abc123",
    });
    expect(sentryTarget("")).toBeNull();
    expect(sentryTarget("https://example.com/nope")).toBeNull();
    expect(sentryTarget(undefined)).toBeNull();
  });

  it("sends scrubbed, capped, deduped envelopes only when configured", () => {
    const sent: {
      url: string;
      headers: Record<string, string>;
      body: string;
    }[] = [];
    const report = createSentryReporter(
      { dsn, release: "0.1.0", maxEvents: 2 },
      (url, headers, body) => sent.push({ url, headers, body }),
      () => 0.5,
    );
    expect(
      report({
        error: new Error("boom for sentinel@example.com budget $9,876"),
        url: "https://culdei.com/places/hamburg-nj?budget=9876",
      }),
    ).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).not.toContain("sentinel@example.com");
    expect(sent[0]?.body).not.toContain("9876");
    expect(sent[0]?.body).not.toContain("hamburg-nj");
    expect(sent[0]?.body).toContain('"release":"0.1.0"');
    expect(sent[0]?.headers["x-sentry-auth"]).toContain("sentry_key=abc123");
    // Same error dedupes; a third distinct error hits the cap.
    expect(
      report({
        error: new Error("boom for sentinel@example.com budget $9,876"),
      }),
    ).toBe(false);
    expect(report({ error: new Error("second") })).toBe(true);
    expect(report({ error: new Error("third") })).toBe(false);
    expect(sent).toHaveLength(2);
  });

  it("stays silent unconfigured, opted out, or sampled out", () => {
    const send = vi.fn();
    const error = { error: new Error("boom") };
    expect(createSentryReporter({}, send)(error)).toBe(false);
    expect(createSentryReporter({ dsn, optedOut: true }, send)(error)).toBe(
      false,
    );
    expect(
      createSentryReporter({ dsn, sampleRate: "0" }, send, () => 0.5)(error),
    ).toBe(false);
    expect(
      createSentryReporter({ dsn, sampleRate: "junk" }, send, () => 0.5)(error),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const throwing = createSentryReporter({ dsn }, () => {
      throw new Error("network");
    });
    expect(throwing(error)).toBe(false);
  });
});

describe("Sentry webhook -> GitHub issue (#236)", () => {
  const secret = "test-secret";
  const payload = JSON.stringify({
    action: "created",
    data: {
      issue: {
        id: "7933515873",
        title: "Error: boom sentinel@example.com",
        permalink: "https://donray-williams.sentry.io/issues/7933515873/",
        level: "error",
      },
    },
  });
  const sign = (body: string) =>
    createHmac("sha256", secret).update(body).digest("hex");

  function fakeGitHub(existing: number | null = null) {
    const created: Parameters<GitHubIssueClient["createIssue"]>[0][] = [];
    const client: GitHubIssueClient = {
      findByMarker: vi.fn(async () => existing),
      milestoneNumber: vi.fn(async () => 8),
      createIssue: vi.fn(async (input) => {
        created.push(input);
        return 237;
      }),
    };
    return { client, created };
  }

  it("verifies signatures in constant time shape", () => {
    expect(verifySentrySignature(payload, sign(payload), secret)).toBe(true);
    expect(verifySentrySignature(payload, sign("other"), secret)).toBe(false);
    expect(verifySentrySignature(payload, undefined, secret)).toBe(false);
    expect(verifySentrySignature(payload, sign(payload), undefined)).toBe(
      false,
    );
  });

  it("parses opening actions and ignores the rest", () => {
    expect(parseSentryWebhook("issue", JSON.parse(payload))).toEqual({
      fingerprint: "7933515873",
      title: "Error: boom [redacted-email]",
      permalink: "https://donray-williams.sentry.io/issues/7933515873/",
      level: "error",
    });
    expect(
      parseSentryWebhook("issue", { action: "resolved", data: {} }),
    ).toBeNull();
    expect(
      parseSentryWebhook("event_alert", {
        action: "triggered",
        data: { event: { issue_id: 42, title: "x" } },
      })?.fingerprint,
    ).toBe("42");
    expect(parseSentryWebhook(undefined, null)).toBeNull();
    expect(
      parseSentryWebhook("issue", {
        action: "created",
        data: {
          issue: { id: "1", title: "x", permalink: "https://evil.example/x" },
        },
      })?.permalink,
    ).toBeNull();
  });

  it("creates one milestone bug ticket, then dedupes", async () => {
    const { client, created } = fakeGitHub();
    const result = await handleSentryWebhook({
      rawBody: payload,
      signature: sign(payload),
      resource: "issue",
      secret,
      github: client,
    });
    expect(result).toEqual({
      status: 201,
      body: { code: "created", issue: 237 },
    });
    expect(created[0]?.labels).toEqual(["bug", "mvp", "platform"]);
    expect(created[0]?.labels).not.toContain("ready");
    expect(created[0]?.milestone).toBe(8);
    expect(created[0]?.body).toContain(dedupeMarker("7933515873"));
    expect(created[0]?.body).toContain("sentry.io/issues/7933515873");
    expect(created[0]?.title).not.toContain("sentinel@example.com");

    const again = fakeGitHub(237);
    await expect(
      handleSentryWebhook({
        rawBody: payload,
        signature: sign(payload),
        resource: "issue",
        secret,
        github: again.client,
      }),
    ).resolves.toEqual({ status: 200, body: { code: "deduped", issue: 237 } });
    expect(again.created).toHaveLength(0);
  });

  it("creates nothing unconfigured, unsigned, or malformed", async () => {
    const { client, created } = fakeGitHub();
    await expect(
      handleSentryWebhook({ rawBody: payload, github: null }),
    ).resolves.toMatchObject({ status: 503 });
    await expect(
      handleSentryWebhook({
        rawBody: payload,
        signature: "deadbeef",
        resource: "issue",
        secret,
        github: client,
      }),
    ).resolves.toMatchObject({ status: 401 });
    const badJson = "{nope";
    await expect(
      handleSentryWebhook({
        rawBody: badJson,
        signature: sign(badJson),
        resource: "issue",
        secret,
        github: client,
      }),
    ).resolves.toMatchObject({ status: 400 });
    const resolved = JSON.stringify({ action: "resolved", data: {} });
    await expect(
      handleSentryWebhook({
        rawBody: resolved,
        signature: sign(resolved),
        resource: "issue",
        secret,
        github: client,
      }),
    ).resolves.toMatchObject({ status: 202 });
    expect(created).toHaveLength(0);
  });

  it("GitHub client searches the marker and posts the issue", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("/search/issues")) {
        return Response.json({ items: [] });
      }
      if (url.includes("/milestones")) {
        return Response.json([{ title: "MVP/V1 Answer", number: 8 }]);
      }
      return Response.json({ number: 237 }, { status: 201 });
    });
    const client = createGitHubIssueClient(
      "token",
      "wdonray/culdei",
      fetchFn as unknown as typeof fetch,
    );
    await expect(client.findByMarker(dedupeMarker("1"))).resolves.toBeNull();
    await expect(client.milestoneNumber("MVP/V1 Answer")).resolves.toBe(8);
    await expect(
      client.createIssue({
        title: "t",
        body: "b",
        labels: ["bug"],
        milestone: 8,
      }),
    ).resolves.toBe(237);
    expect(calls[0]?.url).toContain("in%3Abody");
    const post = JSON.parse(String(calls[2]?.init?.body)) as {
      milestone?: number;
    };
    expect(post.milestone).toBe(8);
  });
});
