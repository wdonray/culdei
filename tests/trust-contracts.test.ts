import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ATTRIBUTION_CONTRACTS,
  attributionContract,
  attributionIssues,
  CORRECTION_RATE_LIMIT,
  CORRECTION_TTL_DAYS,
  LISTING_LINK_MATRIX,
  OUTBOUND_LINK_REL,
  parseCorrectionReport,
  renderableListingLinks,
  validateListingLink,
} from "../shared/trust-contracts";
import {
  correctionItem,
  CuldeiRepository,
  InMemoryTransport,
} from "../server/utils/dynamo";
import {
  correctionsStorageAvailable,
  setRepositoryForTests,
  storeCorrectionReport,
} from "../server/utils/runtime-data";
import { TRUST_PAGES } from "../app/data/site";

function readTree(dir: string): string {
  return readdirSync(dir)
    .map((entry) => {
      const path = join(dir, entry);
      return statSync(path).isDirectory()
        ? readTree(path)
        : readFileSync(path, "utf8");
    })
    .join("\n");
}

describe("outbound listing link matrix", () => {
  it("renders Homes and Realtor homepages, plain text, after notice", () => {
    const links = renderableListingLinks();
    expect(links.map((link) => link.id)).toEqual(["homes", "realtor"]);
    expect(links.map((link) => link.url)).toEqual([
      "https://www.homes.com/",
      "https://www.realtor.com/",
    ]);
    for (const link of links) {
      expect(link.presentation).toBe("plain-text");
      expect(link.earnsRevenue).toBe(false);
      expect(link.label.length).toBeGreaterThan(0);
      expect(link.attribution.length).toBeGreaterThan(0);
    }
    const realtor = links[1]!;
    expect(realtor.gate).toEqual({
      noticeSent: true,
      attributionReady: true,
    });
    expect(`${realtor.prefix} ${realtor.label}${realtor.attribution}`).toBe(
      "External link: Realtor.com home page: a Move Network home " +
        "page. Culdei is not affiliated with Realtor.com and " +
        "receives no payment for this link.",
    );
  });

  it("keeps Realtor gated unless notice and attribution both hold", () => {
    expect(validateListingLink("https://www.realtor.com/").ok).toBe(true);
    const closed = LISTING_LINK_MATRIX.map((rule) =>
      rule.id === "realtor"
        ? { ...rule, gate: { noticeSent: false, attributionReady: false } }
        : rule,
    );
    expect(validateListingLink("https://www.realtor.com/", closed)).toEqual({
      ok: false,
      issue: "gated-domain",
    });
    const opened = LISTING_LINK_MATRIX.map((rule) =>
      rule.id === "realtor"
        ? { ...rule, gate: { noticeSent: true, attributionReady: true } }
        : rule,
    );
    expect(renderableListingLinks(opened).map((link) => link.id)).toEqual([
      "homes",
      "realtor",
    ]);
    const noticeOnly = LISTING_LINK_MATRIX.map((rule) =>
      rule.id === "realtor"
        ? { ...rule, gate: { noticeSent: true, attributionReady: false } }
        : rule,
    );
    expect(renderableListingLinks(noticeOnly).map((link) => link.id)).toEqual([
      "homes",
    ]);
  });

  it("rejects excluded, deep, and lookalike links", () => {
    expect(validateListingLink("https://www.zillow.com/")).toEqual({
      ok: false,
      issue: "excluded-domain",
    });
    expect(validateListingLink("https://www.redfin.com/city/1")).toEqual({
      ok: false,
      issue: "excluded-domain",
    });
    expect(
      validateListingLink("https://www.homes.com/homes-for-sale/"),
    ).toEqual({ ok: false, issue: "deep-link" });
    expect(validateListingLink("https://www.homes.com/?q=hamburg")).toEqual({
      ok: false,
      issue: "deep-link",
    });
    expect(validateListingLink("https://homes.com.evil.example/")).toEqual({
      ok: false,
      issue: "unknown-domain",
    });
    expect(validateListingLink("http://www.homes.com/")).toEqual({
      ok: false,
      issue: "not-https",
    });
    expect(validateListingLink("https://www.homes.com/").ok).toBe(true);
  });

  it("falls back to zero links when nothing is allowed", () => {
    const none = LISTING_LINK_MATRIX.map((rule) => ({
      ...rule,
      status: "excluded" as const,
    }));
    expect(renderableListingLinks(none)).toEqual([]);
  });

  it("app renders listing links only through the matrix", () => {
    const app = readTree(join(process.cwd(), "app"));
    // No hard-coded listing URL or excluded brand in the app tree;
    // the matrix in shared/ is the single source.
    expect(app).not.toContain("homes.com/");
    expect(app).not.toContain("realtor.com/");
    const lower = app.toLowerCase();
    expect(lower).not.toContain("zillow");
    expect(lower).not.toContain("redfin");
    expect(app).toContain("renderableListingLinks()");
    expect(OUTBOUND_LINK_REL).toBe("noopener noreferrer");
    // Every new-tab link carries the rel and the SR warning.
    const blankLinks = app.match(/target="_blank"[^>]*>/g) ?? [];
    expect(blankLinks.length).toBeGreaterThan(0);
    for (const link of blankLinks) {
      expect(link).toMatch(/noopener noreferrer|OUTBOUND_LINK_REL/);
    }
    // Literal warnings plus the shared NEW_TAB_WARNING constant,
    // which ListingLinks renders once per link.
    const warnings =
      (app.match(/opens in new tab/g)?.length ?? 0) +
      (app.match(/NEW_TAB_WARNING/g)?.length ?? 0);
    expect(warnings).toBeGreaterThanOrEqual(blankLinks.length);
  });
});

describe("attribution contracts", () => {
  it("covers every evidence source with storage and display terms", () => {
    expect(ATTRIBUTION_CONTRACTS.map((entry) => entry.sourceId)).toEqual([
      "census-acs",
      "fhfa-hpi-county",
      "census-zcta-relationship",
      "bls-r-cpi-u-rs",
      "eia",
      "fcc-urs",
      "census-gazetteer",
      "bls-ce",
      "freddie-pmms",
      "naic",
    ]);
    for (const entry of ATTRIBUTION_CONTRACTS) {
      expect(entry.vintageLabel.length).toBeGreaterThan(0);
      if (entry.attributionRequired) {
        expect(entry.attributionText).toBeTruthy();
      }
    }
  });

  it("requires Census and FHFA non-endorsement text next to figures", () => {
    const census = attributionContract("census-acs");
    const fhfa = attributionContract("fhfa-hpi-county");
    expect(census?.attributionText).toContain("not endorsed or certified");
    expect(fhfa?.attributionText).toContain(
      "neither endorsed nor certified by FHFA",
    );
    expect(census?.rendering).toBe("next-to-figure");
    expect(fhfa?.rendering).toBe("next-to-figure");
    const rendered = `${census?.attributionText} ${fhfa?.attributionText}`;
    expect(
      attributionIssues(["census-acs", "fhfa-hpi-county"], rendered),
    ).toEqual([]);
    expect(attributionIssues(["census-acs"], "Sample data")).toEqual([
      "census-acs: attribution missing",
    ]);
  });

  it("requires ZCTA non-endorsement text at ZIP resolution", () => {
    const zcta = attributionContract("census-zcta-relationship");
    expect(zcta?.attributionText).toContain("not USPS ZIPs");
    expect(zcta?.attributionText).toContain(
      "not endorsed or certified by the Census Bureau",
    );
    expect(zcta?.rendering).toBe("next-to-figure");
    expect(
      attributionIssues(["census-zcta-relationship"], zcta!.attributionText!),
    ).toEqual([]);
    expect(attributionIssues(["census-zcta-relationship"], "")).toEqual([
      "census-zcta-relationship: attribution missing",
    ]);
  });

  it("fails closed for link-only, blocked, and unknown sources", () => {
    expect(attributionContract("freddie-pmms")?.allowsStorage).toBe(false);
    expect(attributionIssues(["freddie-pmms"], "6.5%")).toEqual([
      "freddie-pmms: display not allowed",
    ]);
    expect(attributionIssues(["naic"], "$1,200")).toEqual([
      "naic: display not allowed",
    ]);
    expect(attributionIssues(["mystery-source"], "x")).toEqual([
      "mystery-source: unknown source",
    ]);
  });

  it("trust copy names the evidence vintages, no false labels", () => {
    const methodology = TRUST_PAGES.find((page) => page.slug === "methodology");
    const copy = JSON.stringify(methodology);
    expect(copy).toContain("December 2026");
    expect(copy).toContain("2020-2024");
    expect(copy).toContain("through 2025");
    expect(copy).toContain("attribution sit next to each estimate");
    const corrections = TRUST_PAGES.find((page) => page.slug === "corrections");
    expect(JSON.stringify(corrections)).not.toContain("not open yet");
    expect(JSON.stringify(corrections)).toContain(
      "No name, email, budget, or cash",
    );
  });
});

describe("corrections intake contract", () => {
  const valid = {
    placeId: "hamburg-nj",
    category: "wrong-number",
    field: "property-tax",
    message: "The tax figure looks far above the county median.",
  };

  it("accepts a minimal report with no personal data", () => {
    expect(parseCorrectionReport(valid)).toEqual({ ok: true, report: valid });
    const minimal = parseCorrectionReport({
      placeId: "hamburg-nj",
      category: "other",
      message: "Something looks off here.",
    });
    expect(minimal.ok && minimal.report.field).toBe("other");
  });

  it("rejects personal and money fields outright", () => {
    for (const extra of [
      { email: "a@example.com" },
      { name: "A Person" },
      { phone: "555-555-5555" },
      { budgetCents: 350_000 },
      { cashCents: 5_000_000 },
    ]) {
      const result = parseCorrectionReport({ ...valid, ...extra });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("unexpected-field");
    }
  });

  it("rejects contact details inside the message", () => {
    for (const message of [
      "Email me at person@example.com about this figure.",
      "Call 973-555-0100, the tax number is wrong here.",
    ]) {
      const result = parseCorrectionReport({ ...valid, message });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("personal-data");
    }
  });

  it("rejects bad place, category, field, and message length", () => {
    expect(parseCorrectionReport({ ...valid, placeId: "Hamburg NJ!" }).ok).toBe(
      false,
    );
    expect(parseCorrectionReport({ ...valid, category: "spam" }).ok).toBe(
      false,
    );
    expect(parseCorrectionReport({ ...valid, field: "crime-score" }).ok).toBe(
      false,
    );
    expect(parseCorrectionReport({ ...valid, message: "wrong" }).ok).toBe(
      false,
    );
    expect(
      parseCorrectionReport({ ...valid, message: "x".repeat(1_001) }).ok,
    ).toBe(false);
    expect(parseCorrectionReport(null).ok).toBe(false);
    expect(parseCorrectionReport("report").ok).toBe(false);
  });

  it("stores as a TTL Dynamo item with moderation status", () => {
    const now = new Date("2027-01-01T00:00:00Z");
    const item = correctionItem(valid, now.toISOString(), now);
    expect(item.pk).toBe("CORRECTION#hamburg-nj");
    expect(item.sk).toBe(now.toISOString());
    expect(item.itemType).toBe("correction");
    expect(item.status).toBe("new");
    expect(item.expiresAt).toBe(
      Math.floor(now.getTime() / 1000) + CORRECTION_TTL_DAYS * 24 * 3600,
    );
    expect(CORRECTION_TTL_DAYS).toBe(180);
    expect(CORRECTION_RATE_LIMIT.capacity).toBe(5);
    expect(JSON.stringify(item)).not.toMatch(/email|budget|cash/i);
  });

  afterEach(() => setRepositoryForTests(null));

  it("rejects links inside the message", () => {
    const result = parseCorrectionReport({
      ...valid,
      message: "See https://spam.example for the real number here.",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("link-not-allowed");
  });

  it("stores through the repository only when storage exists", async () => {
    setRepositoryForTests(null);
    expect(correctionsStorageAvailable()).toBe(false);
    expect(await storeCorrectionReport(valid)).toBe(false);
    const transport = new InMemoryTransport();
    setRepositoryForTests(new CuldeiRepository(transport));
    expect(correctionsStorageAvailable()).toBe(true);
    const now = new Date("2027-01-02T00:00:00Z");
    expect(await storeCorrectionReport(valid, now)).toBe(true);
    expect(await storeCorrectionReport(valid, now)).toBe(true);
    const rows = await transport.query("CORRECTION#hamburg-nj");
    expect(rows).toHaveLength(2); // same-ms reports never overwrite
    expect(rows[0]?.status).toBe("new");
    expect(rows[0]?.expiresAt).toBe(
      Math.floor(now.getTime() / 1000) + CORRECTION_TTL_DAYS * 24 * 3600,
    );
    expect(JSON.stringify(rows)).not.toMatch(/email|budget|cash/i);
  });

  it("intake endpoint is open, private, and rate limited in config", () => {
    const config = readFileSync(join(process.cwd(), "nuxt.config.ts"), "utf8");
    expect(config).toContain("correctionsIntakeEnabled: true");
    expect(config).toContain('"/api/corrections"');
    const route = readFileSync(
      join(process.cwd(), "server/api/corrections.ts"),
      "utf8",
    );
    expect(route).toContain("storeCorrectionReport");
    expect(route).toContain('consumeRateLimit(event, "corrections")');
    // Storage gate refuses before the body is read.
    expect(route.indexOf("correctionsStorageAvailable")).toBeLessThan(
      route.indexOf("readRawBody"),
    );
  });
});
