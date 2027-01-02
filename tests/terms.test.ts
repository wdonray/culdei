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

  it("is truthful that contact@culdei.com is not active yet", () => {
    for (const text of [terms, privacy]) {
      expect(text).toContain(
        "contact@culdei.com, is planned but is not active yet",
      );
      expect(text).toContain("mail sent there will not reach Culdei");
      expect(text).toContain(
        "use Corrections to report a number or method error",
      );
      expect(text).toContain("do not use it for legal or privacy notices");
    }
    expect(terms.toLowerCase()).not.toContain("email us at contact@culdei.com");
  });

  it("keeps product copy free of em dashes", () => {
    expect(terms).not.toContain("—");
    expect(privacy).not.toContain("—");
  });

  it("publishing Terms flips no launch gate or sitemap place", () => {
    for (const place of GATED_PLACES) {
      expect(place.launchReady).toBe(false);
      expect(place.gates.legalCopy).toBe(false);
      expect(isIndexable(place)).toBe(false);
    }
    expect(sitemapPaths()).toContain("/terms");
    expect(sitemapPaths().some((path) => path.startsWith("/places"))).toBe(
      false,
    );
  });
});
