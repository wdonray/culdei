import { describe, expect, it } from "vitest";
import {
  findTrustPage,
  GATED_PLACES,
  isIndexable,
  sitemapPaths,
} from "~/data/site";

function pageText(slug: string): string {
  const page = findTrustPage(slug);
  return [
    page.title,
    page.description,
    page.updated,
    ...page.sections.flatMap((section) => [
      section.heading,
      ...section.paragraphs,
      ...(section.bullets ?? []),
    ]),
  ].join("\n");
}

describe("published Terms (#136, Jan 2, 2027 decisions)", () => {
  const terms = pageText("terms");
  const privacy = pageText("privacy");

  it("names Donray Williams as individual New Jersey operator, no address", () => {
    for (const text of [terms, privacy]) {
      expect(text).toContain(
        "operated by Donray Williams, an individual based in New Jersey",
      );
      expect(text).toContain("not a corporation or LLC");
    }
    expect(terms).not.toMatch(
      /\b\d{1,5}\s+[A-Z][a-z]+\s+(St|Street|Ave|Road|Rd|Ct|Court|Dr|Drive)\b/,
    );
  });

  it("states the $100 cap with lawful carveouts, NJ law, no arbitration", () => {
    expect(terms).toContain("total liability is capped at $100");
    expect(terms).toContain("Nothing here limits liability for fraud");
    expect(terms).toContain("cannot legally be limited or excluded");
    expect(terms).toContain("New Jersey law governs these terms");
    expect(terms).toContain("Nothing in these terms requires arbitration");
    expect(terms).toContain("Effective January 2, 2027");
  });

  it("covers estimates, fair use, sources, availability, and changes", () => {
    for (const phrase of [
      "Planning estimates, not offers",
      "not a quote, offer, preapproval, appraisal, or Loan Estimate",
      "Use Culdei fairly",
      "Do not scrape or automate bulk collection",
      "Other sites and sources",
      "sources do not endorse Culdei",
      "Availability and responsibility",
      '"as is" and "as available,"',
      "Changes to these terms",
      "notice on this page for 30 days",
      "Change list: January 2, 2027, first published version",
    ]) {
      expect(terms).toContain(phrase);
    }
  });

  it("names the active contact mailbox and aliases", () => {
    for (const text of [terms, privacy]) {
      expect(text).toContain("Email contact@culdei.com for questions");
      expect(text).toContain("legal@culdei.com");
      expect(text).toContain("privacy@culdei.com");
      expect(text).toContain("copyright@culdei.com");
      expect(text).toContain(
        "Use Corrections to report a number or method error",
      );
      expect(text).not.toContain("is not active yet");
      expect(text).not.toContain("will not reach Culdei");
    }
    expect(terms).toContain("contact mailbox was activated");
  });

  it("keeps product copy free of em dashes", () => {
    expect(terms).not.toContain("—");
    expect(privacy).not.toContain("—");
  });

  it("signing legalCopy alone launches and indexes nothing", () => {
    for (const place of GATED_PLACES) {
      expect(place.launchReady).toBe(false);
      // Featured 31 signed Jan 2, 2027; Hamburg stays tool-only.
      // dataQuality is still unsigned, so nothing can index.
      expect(place.gates.legalCopy).toBe(place.slug !== "hamburg-nj");
      expect(place.gates.dataQuality).toBe(false);
      expect(isIndexable(place)).toBe(false);
    }
    expect(sitemapPaths()).toContain("/terms");
    expect(sitemapPaths().some((path) => path.startsWith("/places"))).toBe(
      false,
    );
  });
});
