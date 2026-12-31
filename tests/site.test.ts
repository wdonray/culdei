import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSeo,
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

  it("rejects unknown and ungated sample places", () => {
    expect(findGatedPlace("nowhere-zz")).toBeUndefined();
    // Nearby sample rows exist in calculation data, but no gated page
    // exists for them, so no thin name-swapped page can render.
    expect(findGatedPlace("allentown-pa")).toBeUndefined();
    expect(findGatedPlace("sussex-nj")).toBeUndefined();
    expect(findGatedPlace("")).toBeUndefined();
  });

  it("requires place specific notes before a page can index", () => {
    const hamburg = findGatedPlace("hamburg-nj")!;
    expect(isIndexable({ ...hamburg, status: "indexable" })).toBe(true);
    expect(isIndexable({ ...hamburg, status: "indexable", notes: [] })).toBe(
      false,
    );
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
      monthlyLabel: "$3,730",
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
  });
});

describe("trust and guide content", () => {
  it("ships six trust pages and three guides with real sections", () => {
    expect(TRUST_PAGES.map((page) => page.slug)).toEqual([
      "methodology",
      "corrections",
      "how-we-make-money",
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
    expect(all).toContain("not stored or logged on the server");
    expect(all).toContain("free to use");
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
    expect(GUIDES.map((guide) => guide.readMinutes)).toEqual([4, 5, 3]);
  });

  it("keeps the static sitemap in sync with the registry", () => {
    const sitemap = readFileSync(
      join(process.cwd(), "public/sitemap.xml"),
      "utf8",
    );
    for (const path of sitemapPaths()) {
      expect(sitemap).toContain(`https://culdei.com${path}<`);
    }
    expect(sitemap).not.toContain("/places/");
    const robots = readFileSync(
      join(process.cwd(), "public/robots.txt"),
      "utf8",
    );
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Sitemap: https://culdei.com/sitemap.xml");
  });
});

describe("outbound and copy guardrails", () => {
  it("allows only the Homes.com homepage as a listing link", () => {
    const all = readTree(join(process.cwd(), "app"));
    const listingLinks = [...all.matchAll(/https:\/\/www\.homes\.com[^" ]*/g)];
    expect(listingLinks.length).toBeGreaterThan(0);
    for (const link of listingLinks) {
      expect(link[0]).toBe("https://www.homes.com/");
    }
    const lower = all.toLowerCase();
    expect(lower).not.toContain("realtor");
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
