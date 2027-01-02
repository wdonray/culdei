import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSeo,
  FEATURED_PLACE_SLUGS,
  findGatedPlace,
  findGuide,
  GUIDES,
  isIndexable,
  isStaleData,
  placeSeo,
  placeShareText,
  sitemapPaths,
  TRUST_PAGES,
} from "~/data/site";

function readTree(root: string): string {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(vue|ts|css|txt|xml|svg)$/.test(entry.name)) {
        files.push(path);
      }
    }
  };
  walk(root);
  return files.map((file) => readFileSync(file, "utf8")).join("\n");
}

describe("place launch gate", () => {
  it("keeps the Hamburg sample tool-only and out of the sitemap", () => {
    const hamburg = findGatedPlace("hamburg-nj");
    expect(hamburg).toBeDefined();
    expect(isIndexable(hamburg!)).toBe(false);
    expect(sitemapPaths()).not.toContain("/places/hamburg-nj");
    expect(placeSeo(hamburg!).robots).toBe("noindex, follow");
  });

  it("registers 31 featured pages tool-only, never indexable", () => {
    expect(FEATURED_PLACE_SLUGS).toHaveLength(31);
    expect(FEATURED_PLACE_SLUGS).not.toContain("hamburg-nj");
    for (const slug of FEATURED_PLACE_SLUGS) {
      const place = findGatedPlace(slug);
      expect(place, slug).toBeDefined();
      expect(place!.launchReady).toBe(false);
      expect(isIndexable(place!)).toBe(false);
      expect(placeSeo(place!).robots).toBe("noindex, follow");
      expect(sitemapPaths()).not.toContain(`/places/${slug}`);
    }
    expect(sitemapPaths()).not.toContain("/places");
  });

  it("rejects unknown and non-featured places", () => {
    expect(findGatedPlace("nowhere-zz")).toBeUndefined();
    expect(findGatedPlace("sussex-nj")).toBeUndefined();
    expect(findGatedPlace("")).toBeUndefined();
  });

  it("a status flip alone never publishes a place", () => {
    const hamburg = findGatedPlace("hamburg-nj")!;
    expect(isIndexable({ ...hamburg, status: "indexable" })).toBe(false);
    expect(
      isIndexable({ ...hamburg, status: "indexable", launchReady: true }),
    ).toBe(false);
  });

  it("indexable needs launchReady, all gates, notes, and a unique intro", () => {
    const hamburg = findGatedPlace("hamburg-nj")!;
    const intro =
      "Hamburg is modeled from the Census ACS 2020-2024 median home value trended with FHFA county prices, giving a current range near $307,000 to $366,000 before any listing is considered. The median property tax anchor is about $8,553 a year and the utilities basket about $409 a month, so the monthly question here is mostly tax and loan together. Enter your budget and cash to see both totals.";
    const ready = {
      ...hamburg,
      status: "indexable" as const,
      launchReady: true,
      gates: {
        dataQuality: true,
        nearbyCoverage: true,
        sourceAndDate: true,
        uniqueIntro: true,
        serpReview: true,
        legalCopy: true,
      },
      intro,
    };
    expect(isIndexable(ready, [ready])).toBe(true);
    expect(isIndexable({ ...ready, notes: [] }, [ready])).toBe(false);
    expect(isIndexable({ ...ready, intro: "" }, [ready])).toBe(false);
    for (const gate of Object.keys(ready.gates) as Array<
      keyof typeof ready.gates
    >) {
      expect(
        isIndexable({ ...ready, gates: { ...ready.gates, [gate]: false } }, [
          ready,
        ]),
      ).toBe(false);
    }
  });
});

describe("SEO and share privacy", () => {
  it("builds canonical and Open Graph fields from the path only", () => {
    const seo = buildSeo({
      path: "/guides",
      title: "Guides | Culdei",
      description: "Guides.",
      indexable: true,
    });
    expect(seo.canonical).toBe("https://culdei.com/guides");
    expect(seo.ogUrl).toBe(seo.canonical);
    expect(seo.robots).toBe("index, follow");
  });

  it("keeps budget and cash amounts out of place metadata and share text", () => {
    const hamburg = findGatedPlace("hamburg-nj")!;
    const seo = placeSeo(hamburg);
    const share = placeShareText({
      name: "Hamburg",
      state: "NJ",
      slug: "hamburg-nj",
      monthlyLabel: "$3,730",
      minimumCashLabel: "$35,108",
      dataMode: "sample",
      sourceDate: "December 2026",
    });
    for (const text of [seo.title, seo.description, seo.canonical, share]) {
      expect(text).not.toContain("3,500");
      expect(text).not.toContain("50,000");
      expect(text.toLowerCase()).not.toContain("budget=");
      expect(text.toLowerCase()).not.toContain("cash=");
    }
    expect(share).toContain("Hamburg, NJ");
    expect(share).toContain("$3,730");
    expect(share).toContain("Sample data");
    expect(share).toContain("https://culdei.com/places/hamburg-nj");
    const realShare = placeShareText({
      name: "Hamburg",
      state: "NJ",
      slug: "hamburg-nj",
      monthlyLabel: "$3,483",
      minimumCashLabel: "$33,249",
      dataMode: "real",
      sourceDate: "2027-01-01",
      freshness:
        "Data updated January 1, 2027 · Census ACS 2020-2024 · FHFA through 2025",
    });
    expect(realShare).toContain("Data updated January 1, 2027");
    expect(realShare).toContain("Census ACS 2020-2024");
    expect(realShare).not.toContain("Sample data");
  });
});

describe("trust and guide content", () => {
  it("ships five trust pages and three guides with real sections", () => {
    expect(TRUST_PAGES.map((page) => page.slug)).toEqual([
      "methodology",
      "corrections",
      "privacy",
      "terms",
      "disclaimer",
    ]);
    expect(GUIDES).toHaveLength(3);
    for (const page of [...TRUST_PAGES, ...GUIDES]) {
      expect(page.sections.length).toBeGreaterThan(0);
      expect(page.description.length).toBeGreaterThan(20);
    }
    expect(findGuide("nope")).toBeUndefined();
  });

  it("states the corrected privacy behavior and present tense free", () => {
    const all = [...TRUST_PAGES, ...GUIDES]
      .flatMap((page) => [
        page.title,
        page.description,
        ...page.sections.flatMap((section) => section.paragraphs),
      ])
      .join("\n");
    expect(all).toContain("Not stored or logged");
    expect(all).toContain("Culdei is free and currently has no ads");
    expect(all.toLowerCase()).not.toContain("always free");
    expect(all.toLowerCase()).not.toContain("never leave this device");
    expect(all.toLowerCase()).not.toContain("not sent to");
  });

  it("keeps reader copy in plain language, with guide read times", () => {
    const hamburg = findGatedPlace("hamburg-nj")!;
    const readerCopy = [
      hamburg.gateReason,
      ...[...TRUST_PAGES, ...GUIDES].flatMap((page) => [
        page.title,
        page.description,
        page.updated,
        ...(page.meta ?? []),
        ...page.sections.flatMap((section) => [
          section.heading,
          ...section.paragraphs,
          ...(section.bullets ?? []),
        ]),
      ]),
    ]
      .join("\n")
      .toLowerCase();
    for (const jargon of ["tool-only", "data gate", "sitemap", "thin page"]) {
      expect(readerCopy).not.toContain(jargon);
    }
    for (const guide of GUIDES) {
      const words = [
        guide.title,
        guide.description,
        ...guide.sections.flatMap((section) => [
          section.heading,
          ...section.paragraphs,
        ]),
      ]
        .join(" ")
        .split(/\s+/)
        .filter(Boolean).length;
      expect(guide.readMinutes).toBe(Math.ceil(words / 200));
      expect(guide.updated).toBe("January 2027");
    }
  });

  it("keeps the static sitemap exactly in sync with the registry", () => {
    const sitemap = readFileSync(
      join(process.cwd(), "public/sitemap.xml"),
      "utf8",
    );
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => match[1],
    );
    expect(locs).toEqual(
      sitemapPaths().map((path) => `https://culdei.com${path}`),
    );
    const robots = readFileSync(
      join(process.cwd(), "public/robots.txt"),
      "utf8",
    );
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Sitemap: https://culdei.com/sitemap.xml");
    // Preview stays noindex at the header layer until launch (#142).
    const headers = readFileSync(join(process.cwd(), "customHttp.yml"), "utf8");
    expect(headers).toContain("X-Robots-Tag");
    expect(headers).toContain("noindex, nofollow");
  });

  it("ships a PNG Open Graph image at the declared size", () => {
    const png = readFileSync(join(process.cwd(), "public/og-default.png"));
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    const seo = placeSeo(findGatedPlace("hamburg-nj")!);
    expect(seo.ogImage).toBe("https://culdei.com/og-default.png");
    expect(seo.ogImageAlt.length).toBeGreaterThan(10);
  });
});

describe("outbound and copy guardrails", () => {
  it("renders listing links only through the trust matrix", () => {
    // Listing URLs live only in the trust-contract matrix (#130);
    // the app renders through renderableListingLinks().
    const all = readTree(join(process.cwd(), "app"));
    expect(all).not.toContain("homes.com/");
    expect(all).not.toContain("realtor.com/");
    expect(all).toContain("renderableListingLinks()");
    const lower = all.toLowerCase();
    expect(lower).not.toContain("zillow");
    expect(lower).not.toContain("redfin");
    expect(all).not.toContain("—");
    expect(lower).not.toMatch(/\bcalm\b/);
    expect(lower).not.toContain("always free");
  });

  it("keeps private calculation uncached and public pages cached", () => {
    const config = readFileSync(join(process.cwd(), "nuxt.config.ts"), "utf8");
    expect(config).toContain('"/api/calculate"');
    expect(config).toContain("private, no-store");
    expect(config).toContain("stale-while-revalidate");
    // HTML must not prerender on Amplify: compute has no static/
    // beside it in Lambda, so prerendered pages hang SSR (502).
    expect(config).toContain('routes: ["/sitemap.xml", "/robots.txt"]');
    expect(config).not.toContain('"/places/hamburg-nj",');
  });
});

describe("stale data labeling", () => {
  it("labels data older than one quarter and bad dates as stale", () => {
    expect(isStaleData("December 2026", new Date("2026-12-31"))).toBe(false);
    expect(isStaleData("December 2026", new Date("2027-06-01"))).toBe(true);
    expect(isStaleData("not a date", new Date("2026-12-31"))).toBe(true);
    expect(isStaleData("", new Date("2026-12-31"))).toBe(true);
  });
});
