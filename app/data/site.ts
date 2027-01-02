/**
 * Site content and launch-gate registry.
 *
 * A place gets a page in search results only when its price and
 * income figures are solid enough and the page carries facts about
 * that place, not just a new name. Until then a place page is still
 * reachable, labeled as a sample, left out of the sitemap, and marked
 * noindex. Hamburg is the one worked sample, so no place is in search
 * results until real place data is solid enough.
 */

import { introGateFailures } from "#shared/launch-set";
import { PLACE_INTROS } from "#shared/place-intros";

export const SITE_ORIGIN = "https://culdei.com";

export type PlaceGateStatus = "indexable" | "tool-only";

/** The six launch gates from docs/evidence/launch-places.md. */
export interface PlaceLaunchGates {
  dataQuality: boolean;
  nearbyCoverage: boolean;
  sourceAndDate: boolean;
  uniqueIntro: boolean;
  serpReview: boolean;
  legalCopy: boolean;
}

export interface GatedPlace {
  slug: string;
  placeId: string;
  name: string;
  state: string;
  stateName: string;
  zip: string;
  status: PlaceGateStatus;
  gateReason: string;
  /** Place specific facts. A page without these does not ship. */
  notes: string[];
  /**
   * Launch state mirrors data/launch-places.json. Indexation needs
   * every gate passed, launchReady, and a unique intro passing the
   * intro gate; a status flip alone never publishes a place (#135).
   */
  launchReady: boolean;
  gates: PlaceLaunchGates;
  /** Reviewed unique intro; empty until written and reviewed. */
  intro: string;
}

/**
 * Featured place pages (#135): the 31 proposed launch places get a
 * reachable full page, registered tool-only and noindex. Featured
 * is page quality, never coverage: every covered place works in
 * the checker. Indexation still needs launchReady, all six gates,
 * and a reviewed unique intro, so none of these can publish by a
 * status flip. Hamburg stays the worked example, not featured.
 */
function featuredPlace(
  slug: string,
  name: string,
  state: string,
  stateName: string,
): GatedPlace {
  return {
    slug,
    placeId: slug,
    name,
    state,
    stateName,
    zip: "",
    status: "tool-only",
    gateReason:
      "This page is not in search results yet. It opens here so you can check the place.",
    notes: [
      "The modeled price is the median-priced owner home, all sizes and types. It is not a listing price.",
      "Check the actual property tax bill for a home you are considering.",
    ],
    launchReady: false,
    gates: {
      // dataQuality and legalCopy wait on Donray decisions
      // (validation standard; terms operator/liability), so no
      // featured page can index from the signed gates alone.
      dataQuality: false,
      // Signed Jan 1, 2027 overnight: per-place row check of all
      // 31 origins against the v3 pool, and source/date manifest
      // scoped to snapshot evidence-2027-01-01-v3. A pointer
      // change reopens sourceAndDate. Evidence:
      // docs/evidence/launch-gate-signoff.md.
      nearbyCoverage: true,
      sourceAndDate: true,
      // Intros written and reviewed Jan 1, 2027 (#119); SERP review
      // completed for all 31 the same day.
      uniqueIntro: true,
      serpReview: true,
      legalCopy: false,
    },
    intro: PLACE_INTROS[slug] ?? "",
  };
}

export const FEATURED_PLACE_SLUGS: readonly string[] = [
  "albany-ny",
  "allentown-pa",
  "atlanta-ga",
  "austin-tx",
  "boise-id",
  "charleston-sc",
  "charlotte-nc",
  "cleveland-oh",
  "colorado-springs-co",
  "columbus-oh",
  "fresno-ca",
  "indianapolis-in",
  "kansas-city-mo",
  "milwaukee-wi",
  "minneapolis-mn",
  "nashville-tn",
  "new-orleans-la",
  "newark-nj",
  "omaha-ne",
  "orlando-fl",
  "phoenix-az",
  "raleigh-nc",
  "richmond-va",
  "sacramento-ca",
  "salt-lake-city-ut",
  "scranton-pa",
  "spokane-wa",
  "st-louis-mo",
  "syracuse-ny",
  "tampa-fl",
  "wilmington-de",
];

export const GATED_PLACES: readonly GatedPlace[] = [
  {
    slug: "hamburg-nj",
    placeId: "hamburg-nj",
    name: "Hamburg",
    state: "NJ",
    stateName: "New Jersey",
    zip: "07419",
    status: "tool-only",
    gateReason:
      "Small place with a wider modeled range, so it stays out of search results.",
    notes: [
      "Property tax is a large share here. Check the actual tax bill.",
      "The modeled price range is wide. Typical price is not a listing price.",
    ],
    launchReady: false,
    gates: {
      dataQuality: false,
      nearbyCoverage: false,
      sourceAndDate: false,
      uniqueIntro: false,
      serpReview: false,
      legalCopy: false,
    },
    intro: "",
  },
  featuredPlace("albany-ny", "Albany", "NY", "New York"),
  featuredPlace("allentown-pa", "Allentown", "PA", "Pennsylvania"),
  featuredPlace("atlanta-ga", "Atlanta", "GA", "Georgia"),
  featuredPlace("austin-tx", "Austin", "TX", "Texas"),
  featuredPlace("boise-id", "Boise", "ID", "Idaho"),
  featuredPlace("charleston-sc", "Charleston", "SC", "South Carolina"),
  featuredPlace("charlotte-nc", "Charlotte", "NC", "North Carolina"),
  featuredPlace("cleveland-oh", "Cleveland", "OH", "Ohio"),
  featuredPlace("colorado-springs-co", "Colorado Springs", "CO", "Colorado"),
  featuredPlace("columbus-oh", "Columbus", "OH", "Ohio"),
  featuredPlace("fresno-ca", "Fresno", "CA", "California"),
  featuredPlace("indianapolis-in", "Indianapolis", "IN", "Indiana"),
  featuredPlace("kansas-city-mo", "Kansas City", "MO", "Missouri"),
  featuredPlace("milwaukee-wi", "Milwaukee", "WI", "Wisconsin"),
  featuredPlace("minneapolis-mn", "Minneapolis", "MN", "Minnesota"),
  featuredPlace("nashville-tn", "Nashville", "TN", "Tennessee"),
  featuredPlace("new-orleans-la", "New Orleans", "LA", "Louisiana"),
  featuredPlace("newark-nj", "Newark", "NJ", "New Jersey"),
  featuredPlace("omaha-ne", "Omaha", "NE", "Nebraska"),
  featuredPlace("orlando-fl", "Orlando", "FL", "Florida"),
  featuredPlace("phoenix-az", "Phoenix", "AZ", "Arizona"),
  featuredPlace("raleigh-nc", "Raleigh", "NC", "North Carolina"),
  featuredPlace("richmond-va", "Richmond", "VA", "Virginia"),
  featuredPlace("sacramento-ca", "Sacramento", "CA", "California"),
  featuredPlace("salt-lake-city-ut", "Salt Lake City", "UT", "Utah"),
  featuredPlace("scranton-pa", "Scranton", "PA", "Pennsylvania"),
  featuredPlace("spokane-wa", "Spokane", "WA", "Washington"),
  featuredPlace("st-louis-mo", "St. Louis", "MO", "Missouri"),
  featuredPlace("syracuse-ny", "Syracuse", "NY", "New York"),
  featuredPlace("tampa-fl", "Tampa", "FL", "Florida"),
  featuredPlace("wilmington-de", "Wilmington", "DE", "Delaware"),
];

export function findGatedPlace(slug: string): GatedPlace | undefined {
  return GATED_PLACES.find((place) => place.slug === slug);
}

export function isIndexable(
  place: GatedPlace,
  others: readonly GatedPlace[] = GATED_PLACES,
): boolean {
  if (place.status !== "indexable" || !place.launchReady) return false;
  if (place.notes.length === 0) return false;
  if (!Object.values(place.gates).every(Boolean)) return false;
  const otherIntros = others
    .filter((other) => other.slug !== place.slug && other.intro)
    .map((other) => other.intro);
  return introGateFailures(place.intro, otherIntros).length === 0;
}

export interface SeoFields {
  title: string;
  description: string;
  canonical: string;
  robots: string;
  ogTitle: string;
  ogDescription: string;
  ogUrl: string;
  ogImage: string;
  ogImageAlt: string;
  ogSiteName: string;
}

/**
 * One metadata pattern for every page. Titles and descriptions carry
 * the place and the method only. Budget and cash values never enter
 * metadata, canonical URLs, or share text.
 */
export function buildSeo(input: {
  path: string;
  title: string;
  description: string;
  indexable: boolean;
}): SeoFields {
  const canonical = `${SITE_ORIGIN}${input.path}`;
  return {
    title: input.title,
    description: input.description,
    canonical,
    robots: input.indexable ? "index, follow" : "noindex, follow",
    ogTitle: input.title,
    ogDescription: input.description,
    ogUrl: canonical,
    ogImage: `${SITE_ORIGIN}/og-default.png`,
    ogImageAlt: "Culdei. Can you actually afford to live there?",
    ogSiteName: "Culdei",
  };
}

export function placeSeo(place: GatedPlace): SeoFields {
  return buildSeo({
    path: `/places/${place.slug}`,
    title: `Can I afford ${place.name}, ${place.state}? | Culdei`,
    description: `Typical monthly cost and cash needed to own a home in ${place.name}, ${place.state}, with source and data date.`,
    indexable: isIndexable(place),
  });
}

/**
 * Share text carries the place example and minimum cash, never
 * entered budget or cash. Sample mode says so; real mode names the
 * ACS/FHFA vintage. The place canonical URL rides along so the
 * summary can drive a visit without any personal amounts (#135).
 */
export function placeShareText(input: {
  name: string;
  state: string;
  slug: string;
  monthlyLabel: string;
  minimumCashLabel: string;
  dataMode: "real" | "sample";
  sourceDate: string;
}): string {
  const source =
    input.dataMode === "real"
      ? `ACS 2020-2024 + FHFA through 2025, modeled estimate, ${input.sourceDate}, not a listing.`
      : `Sample data, ${input.sourceDate}; modeled estimate, not a listing.`;
  return [
    `${input.name}, ${input.state} example: ${input.monthlyLabel} a month before utilities. Minimum cash to buy: ${input.minimumCashLabel}.`,
    source,
    ...(input.dataMode === "real"
      ? [
          "Source: U.S. Census Bureau, American Community Survey 5-year estimates. Modeled values are derived by Culdei and are not endorsed or certified by the Census Bureau.",
          "Source: FHFA House Price Index (annual county, all-transactions, developmental, not seasonally adjusted). This product uses FHFA data but is neither endorsed nor certified by FHFA.",
        ]
      : []),
    `See if it fits your budget and cash: ${SITE_ORIGIN}/places/${input.slug}`,
    "Education only, not financial advice or loan approval.",
  ].join("\n");
}

export interface ContentSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface ContentPage {
  slug: string;
  path: string;
  eyebrow: string;
  title: string;
  description: string;
  updated: string;
  /** Short facts shown as chips under a trust page. */
  meta?: string[];
  /** Guides only: minutes to read, shown as "4 min read". */
  readMinutes?: number;
  sections: ContentSection[];
}

export const TRUST_PAGES: readonly ContentPage[] = [
  {
    slug: "methodology",
    path: "/methodology",
    eyebrow: "How it works",
    title: "How Culdei estimates cost",
    description: "Sources, monthly cost, and cash needed, explained.",
    updated: "Updated with each data release",
    sections: [
      {
        heading: "Where the numbers come from",
        paragraphs: [
          "Culdei compares a typical home’s monthly cost and cash needed with your budget and cash.",
          "When real data is live, modeled prices use American Community Survey 2020-2024 5-year median home values trended with the FHFA county house price index through 2025. Tax, insurance, and utilities use ACS estimates with county and national fallbacks where place data is too thin. Source, vintage, and attribution sit next to each estimate. When real data is unavailable, Culdei shows labeled sample data from December 2026 instead and says so on the result.",
          "Source: U.S. Census Bureau, American Community Survey 5-year estimates. Modeled values are derived by Culdei and are not endorsed or certified by the Census Bureau.",
          "Source: FHFA House Price Index (annual county, all-transactions, developmental, not seasonally adjusted). This product uses FHFA data but is neither endorsed nor certified by FHFA.",
          "Inflation adjustment uses the Bureau of Labor Statistics R-CPI-U-RS research series. Derived values are Culdei estimates, not BLS publications.",
          "Utility cross-checks use U.S. Energy Information Administration residential price data. Derived values are Culdei estimates, not EIA publications.",
          "Internet seed uses the FCC Urban Rate Survey national median list rate. Derived values are Culdei estimates, not FCC publications.",
        ],
      },
      {
        heading: "What monthly cost includes",
        paragraphs: [],
        bullets: [
          "Loan payment, shown separately.",
          "Property tax, insurance, and upkeep.",
          "Mortgage insurance while the down payment is under 20%.",
          "HOA fees only when entered.",
          "Utilities separately, included only when you choose.",
        ],
      },
      {
        heading: "What cash needed includes",
        paragraphs: [
          "Cash needed to buy is the minimum composition: down payment, closing costs, moving and setup, and a reserve. The result shows each part and the gap. Cash above the minimum is applied to the down payment, so owning more upfront lowers the loan. It is a minimum to close, not a recommended amount.",
        ],
      },
      {
        heading: "How the verdict bands work",
        paragraphs: [
          "Monthly cost fits comfortably under budget, fits but tight near it, stretches up to 10% over budget, and is over above that. Cash counts as close within 5% of the minimum. Both axes are named, so one strong number never hides a weak one.",
        ],
      },
      {
        heading: "Your price",
        paragraphs: [
          "The modeled price is the median-priced owner home, all sizes and types, not a listing. In Assumptions you can enter your price for a home you are considering. The result then names that basis, nearby places stay on modeled prices, and one reset returns to the modeled price.",
        ],
      },
      {
        heading: "ZIP codes and coverage",
        paragraphs: [
          "ZIP matching uses Census 2020 ZCTA relationship files. ZCTAs approximate ZIP areas and are not USPS ZIPs. Derived matching is by Culdei and is not endorsed or certified by the Census Bureau.",
          "When a ZIP area intersects covered places, Culdei names them and lets you choose. It never picks by land share, cost, or popularity. When no covered place intersects, the estimate falls back to the county, then the state, each labeled under its own name. PO-box, military, and new ZIPs may have no ZCTA area and stay uncovered rather than matched to a nearby place.",
        ],
      },
      {
        heading: "Nearby places",
        paragraphs: [
          "Nearby places cost at least $50 less a month within a stated straight-line radius, lowest monthly cost first. Show more reveals same-radius places first, then one farther tier under its own heading. Rows never re-sort and context never changes the order.",
        ],
      },
      {
        heading: "Which places get a page",
        paragraphs: [
          "Search pages require solid price data plus place-specific facts. Places like Hamburg stay outside search results even when their figures use real data.",
        ],
      },
      {
        heading: "What Culdei never does",
        paragraphs: [
          "No place scores or rankings. No approval language. Culdei is not a lender. Context never changes the verdict or nearby order.",
        ],
      },
      {
        heading: "Outbound links",
        paragraphs: [
          "Culdei does not list homes. The plain text link goes to the Homes.com homepage. Culdei earns nothing from it and no partnership is implied.",
        ],
      },
    ],
  },
  {
    slug: "corrections",
    path: "/corrections",
    eyebrow: "Corrections",
    title: "What changed, and when",
    description:
      "Corrections to Culdei numbers and methods, listed with dates and reasons. Nothing changes quietly.",
    updated: "January 2027",
    sections: [
      {
        heading: "How corrections work",
        paragraphs: [
          "Number and method changes are listed with date and reason.",
          "Reports are reviewed weekly. A report does not change a number by itself; Culdei checks it against the source first. Confirmed errors are fixed or labeled and listed below.",
        ],
      },
      {
        heading: "Report an error",
        paragraphs: [
          "Check the source and date next to the figure first. A typical-home estimate can differ from a real home, tax bill, or loan quote. The form asks only for the place, category, field, and what looks wrong. No name, email, budget, or cash.",
        ],
      },
      {
        heading: "Published corrections",
        paragraphs: [
          "January 1, 2027: real ACS and FHFA modeled data replaced labeled sample data on the preview. Hamburg modeled price $336,153, owning $3,483 a month, minimum cash $33,249 for the example inputs. Sample data now appears only as a labeled fallback.",
        ],
      },
    ],
  },
  {
    slug: "privacy",
    path: "/privacy",
    eyebrow: "Privacy",
    title: "Your money numbers stay yours",
    description:
      "Budget and cash: sent to calculate, not stored or logged, saved only in this browser.",
    updated: "January 2027",
    sections: [
      {
        heading: "Budget and cash",
        paragraphs: [
          "Sent to calculate. Not stored or logged. Never in share links or metadata.",
        ],
      },
      {
        heading: "Saved numbers",
        paragraphs: [
          "Saved numbers stay in this browser. Clear them on a shared device.",
        ],
      },
      {
        heading: "Location button",
        paragraphs: [
          "Location is requested only when you press Use my location, never on load. Rounded coordinates are sent once to find the nearest covered place, then discarded. They are not stored or logged.",
        ],
      },
      {
        heading: "Appearance and analytics",
        paragraphs: [
          "Your light or dark appearance choice is saved in this browser only. Analytics and error reporting are off by default; no tracking runs unless this page is updated first.",
        ],
      },
      {
        heading: "Hosting and rate limits",
        paragraphs: [
          "The hosting provider processes requests to serve the site and enforce rate limits, which use your network address briefly in memory. Culdei does not store or log budget, cash, or coordinates.",
        ],
      },
      {
        heading: "Correction reports",
        paragraphs: [
          "If you send a correction report, Culdei stores the place, category, field, and message for review. Reports expire after 180 days. The form asks for no name or contact details, so Culdei cannot reply. Messages with an email address or phone number are rejected.",
        ],
      },
      {
        heading: "Funding",
        paragraphs: [
          "Culdei is free and currently has no ads, affiliate links, or paid placements. Culdei earns nothing from outbound links.",
        ],
      },
      {
        heading: "Accounts and tracking",
        paragraphs: [
          "No accounts. No name or email for a result. No personal-data sale.",
        ],
      },
    ],
  },
  {
    slug: "terms",
    path: "/terms",
    eyebrow: "Terms",
    title: "Terms of use, in short",
    description:
      "Use Culdei to plan and compare. Estimates are for planning, not a loan offer, appraisal, or financial advice.",
    updated: "January 2027",
    sections: [
      {
        heading: "Planning use",
        paragraphs: [
          "Use Culdei to plan and compare places. Estimates are for planning, not a loan offer, an appraisal, or financial advice.",
        ],
        bullets: [
          "Estimates can differ from a real home or loan.",
          "Do not scrape place data or present estimates as endorsements.",
          "Data and method changes are logged under Corrections.",
        ],
      },
    ],
  },
  {
    slug: "disclaimer",
    path: "/disclaimer",
    eyebrow: "Disclaimer",
    title: "Estimates, not offers",
    description:
      "Culdei shows modeled estimates for a typical home. Your real cost depends on the home, your loan, taxes, and insurance.",
    updated: "January 2027",
    sections: [
      {
        heading: "What an estimate means",
        paragraphs: [
          "Culdei shows modeled estimates for a typical home in a place. Your real cost depends on the home, your loan, taxes, and insurance.",
          "Ask a lender for a loan decision. Ask a licensed professional for tax or legal advice.",
        ],
      },
    ],
  },
];

export const GUIDES: readonly ContentPage[] = [
  {
    slug: "monthly-budget-versus-cash-to-close",
    path: "/guides/monthly-budget-versus-cash-to-close",
    eyebrow: "Guide",
    title: "Monthly budget versus cash to close",
    description: "Why a home can fit one and miss the other.",
    updated: "Reviewed with each data release",
    readMinutes: 4,
    sections: [
      {
        heading: "Two questions, two answers",
        paragraphs: [
          "A home asks two questions. Can you carry the monthly cost, and can you cover the cash needed before you move in? Culdei answers both on separate axes, so one strong number never hides a weak one.",
        ],
      },
      {
        heading: "When monthly fits and cash does not",
        paragraphs: [
          "A lower price or a lower rate can bring the monthly cost inside your budget while the down payment, closing costs, and reserve still add up past the cash you have. The gap figure shows how far cash has to go.",
        ],
      },
      {
        heading: "When cash fits and monthly does not",
        paragraphs: [
          "A larger down payment lowers the loan payment, but property tax, insurance, and upkeep do not shrink with it. In high tax areas, those parts can keep the total over budget even with cash to spare.",
        ],
      },
    ],
  },
  {
    slug: "what-owning-cost-includes",
    path: "/guides/what-owning-cost-includes",
    eyebrow: "Guide",
    title: "What owning cost includes",
    description:
      "Loan payment, property tax, insurance, mortgage insurance, and upkeep, line by line.",
    updated: "Reviewed with each data release",
    readMinutes: 5,
    sections: [
      {
        heading: "Paid through the lender",
        paragraphs: [
          "Principal and interest depend on the price, the down payment, and the rate. Property tax and home insurance are usually collected with the payment, and mortgage insurance applies while the down payment is under 20%.",
        ],
      },
      {
        heading: "Other costs of owning",
        paragraphs: [
          "Upkeep and repairs are real monthly costs even when no bill arrives. Culdei reserves a monthly allowance so the total does not pretend a home maintains itself. Homeowners association fees count only when you enter them, and utilities stay a separate estimate you can include or leave out.",
        ],
      },
      {
        heading: "Why the split matters",
        paragraphs: [
          "A lender payment is only part of the cost of owning a home. Seeing each part tells you which lever could change the total: price, down payment, rate, tax bill, or place.",
        ],
      },
    ],
  },
  {
    slug: "reading-a-place-page",
    path: "/guides/reading-a-place-page",
    eyebrow: "Guide",
    title: "Reading a place page",
    description: "Typical price, ranges, and margins of error.",
    updated: "Reviewed with each data release",
    readMinutes: 3,
    sections: [
      {
        heading: "Start with the source and date",
        paragraphs: [
          "Every place page shows its source and data date next to the figures. Real figures name ACS and FHFA vintages. A sample label means real data was unavailable and labeled sample figures are shown instead. Places outside search results stay outside either way.",
        ],
      },
      {
        heading: "Typical does not mean listed",
        paragraphs: [
          "The typical price is a modeled estimate for the area, not a home for sale. Your real cost depends on the home you pick, its tax bill, and your loan.",
        ],
      },
      {
        heading: "Nearby means lower cost",
        paragraphs: [
          "Nearby places cost at least $50 less a month within a stated straight-line radius, ordered lowest monthly cost first. Show more reveals same-radius places first, then one farther tier under its own heading. It never labels a place better or worse, and context facts never change the order.",
        ],
      },
    ],
  },
];

export function findTrustPage(slug: string): ContentPage {
  const page = TRUST_PAGES.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`Unknown trust page: ${slug}`);
  return page;
}

export function findGuide(slug: string): ContentPage | undefined {
  return GUIDES.find((entry) => entry.slug === slug);
}

/** Public paths for the sitemap. Sample places are excluded. */
export function sitemapPaths(): string[] {
  return [
    "/",
    "/guides",
    ...GUIDES.map((guide) => guide.path),
    ...TRUST_PAGES.map((page) => page.path),
    ...GATED_PLACES.filter((place) => isIndexable(place)).map(
      (place) => `/places/${place.slug}`,
    ),
  ];
}

/**
 * Data older than one quarter is labeled stale in place. The label
 * shows the data date and asks the reader to treat figures as a guide
 * until the date updates. Stale data still renders; it is never hidden
 * behind an error while a last good release exists.
 */
export function isStaleData(sourceDate: string, now: Date): boolean {
  const parsed = Date.parse(sourceDate);
  if (Number.isNaN(parsed)) return true;
  const ageMs = now.getTime() - parsed;
  return ageMs > 92 * 24 * 60 * 60 * 1000;
}
