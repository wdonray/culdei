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
import { buildSeo, SITE_ORIGIN, type SeoFields } from "~/data/seo";

export {
  buildSeo,
  FEATURED_PLACE_SLUGS,
  isStaleData,
  SITE_ORIGIN,
  type SeoFields,
} from "~/data/seo";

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
      "The modeled price is the median value of owner-occupied homes, all sizes and types, including homes not for sale. Not a listing or median sale price; homes that sell can cost more.",
      "Check the actual property tax bill for a home you are considering.",
    ],
    launchReady: false,
    gates: {
      // dataQuality waits on the validation-standard decision,
      // so no featured page can index from the signed gates alone.
      // legalCopy signed Jan 2, 2027: Terms published with
      // Donray's operator and $100 cap decisions, contact mailbox
      // active with aliases verified and send tested
      // (docs/evidence/launch-gate-signoff.md).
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
      legalCopy: true,
    },
    intro: PLACE_INTROS[slug] ?? "",
  };
}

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
      "The survey range around the median estimate is wide. It is not a range of sale prices.",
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
  /** Manifest freshness label from the serving snapshot, when known. */
  freshness?: string | null;
}): string {
  const source =
    input.dataMode === "real"
      ? input.freshness
        ? `${input.freshness}. Modeled estimate, not a listing.`
        : `Modeled estimate, ${input.sourceDate}, not a listing.`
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

/**
 * Operator contact line shared by Terms and Privacy (#136).
 * Mailbox activated Jan 2, 2027 (Spaceship Spacemail Pro trial;
 * payment method still due before the Feb 1, 2027 renewal, see
 * docs/launch-readiness.md). Aliases legal@, privacy@, and
 * copyright@culdei.com deliver to the same mailbox and were
 * verified with it; sending from contact@culdei.com was tested
 * the same day (Realtor notice, verified in Sent).
 */
const OPERATOR_CONTACT =
  "Email contact@culdei.com for questions. Legal, privacy, and copyright notices may also go to legal@culdei.com, privacy@culdei.com, or copyright@culdei.com. Use Corrections to report a number or method error; that form takes no contact details and cannot reply.";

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
          "Culdei compares monthly cost and cash needed at the modeled median home value with your budget and cash.",
          "Real modeled prices use ACS 2020-2024 5-year median home values trended with the FHFA county index through 2025. Tax, insurance, and utilities use ACS estimates with county and national fallbacks. Source, vintage, and attribution sit next to each estimate. If real data is unavailable, labeled December 2026 sample data shows instead.",
          "How up to date is it? Your result, each place page, and the Places page show a plain Data updated date with the Census ACS and FHFA vintages. That date comes from the data snapshot actually serving you, so it only moves when a refresh really publishes new data. It is the date the sources were retrieved, not a claim that home prices changed that day.",
          "Source: U.S. Census Bureau, American Community Survey 5-year estimates. Modeled values are derived by Culdei and are not endorsed or certified by the Census Bureau.",
          "Source: FHFA House Price Index (annual county, all-transactions, developmental, not seasonally adjusted). This product uses FHFA data but is neither endorsed nor certified by FHFA.",
          "Inflation adjustment uses the Bureau of Labor Statistics R-CPI-U-RS research series. Derived values are Culdei estimates, not BLS publications.",
          "The loan payment assumes a 30-year loan at the rate shown, which is an editable estimate, not a lender quote. Closing costs are modeled at 2.5% of price and upkeep at 1.5% of price a year; both are planning allowances, not quotes. Property tax uses the median taxes paid by current owners and insurance an estimated median for owners with a mortgage, from ACS with place, county, state, then national fallbacks. Exemptions, assessment caps, and reassessment after a sale can make a real tax bill differ.",
          "Utility cross-checks use U.S. Energy Information Administration residential price data. Derived values are Culdei estimates, not EIA publications.",
          "Internet seed uses the FCC Urban Rate Survey national median list rate. Derived values are Culdei estimates, not FCC publications.",
          "Trash seed uses Bureau of Labor Statistics Consumer Expenditure Survey spending. Derived values are Culdei estimates, not BLS publications.",
          "Place names, locations, and straight-line distances use the Census Bureau 2024 Gazetteer. Derived distances are Culdei estimates and are not endorsed or certified by the Census Bureau.",
        ],
      },
      {
        heading: "What monthly cost includes",
        paragraphs: [],
        bullets: [
          "Loan payment, shown separately.",
          "Property tax, insurance, and upkeep.",
          "A PMI planning allowance when the modeled loan is over 80% of price; actual cost varies by credit and loan program.",
          "HOA fees only when entered.",
          "Utilities estimated separately and excluded from the headline, budget comparison, and nearby places. Including them changes only the Monthly panel total.",
        ],
      },
      {
        heading: "What cash needed includes",
        paragraphs: [
          "Cash needed to buy is a planning floor, not a lender minimum and not cash due at closing alone: 3% down, closing costs modeled at 2.5% of price, $5,000 for moving and setup, and a reserve to keep equal to three months of lender cost. Cash above the floor goes to the down payment. It is a minimum, not a recommended amount. A real purchase can need more or less.",
        ],
      },
      {
        heading: "How the verdict bands work",
        paragraphs: [
          "Bands are arithmetic against the budget and cash you enter, nothing more. On the home result, monthly is Comfortable at or under budget, Stretch up to 10% over, and Out of reach above that. Cash is Ready when it covers cash needed, Close when the gap is no more than 5% of cash needed, and A ways off when the gap is larger. The headline names both monthly and cash. Culdei does not assess income, debts, credit, or eligibility.",
        ],
      },
      {
        heading: "Your price",
        paragraphs: [
          "The modeled price is the median value of owner-occupied homes, including homes not for sale. Not a listing or median sale price; homes that sell can run higher. In Assumptions after a result, enter your price for a home you are considering, or leave it blank for the modeled price. Tax and insurance estimates scale with your price, so they are still estimates, not that home's tax bill or insurance quote. Nearby places keep modeled prices. One reset returns to the modeled price.",
          "After a result, Home price level can switch the modeled price to lower-priced or higher-priced homes in the same place. Those prices come from the Census lower and upper quartile values for owner-occupied homes, moved forward with the same index as the median. A quarter of owner homes are valued below the lower quartile and a quarter above the upper quartile. Price level is not size, bedrooms, quality, or condition, and the selector appears only where both quartiles are reliable enough to show. Nearby places always use typical modeled prices. Entering your price replaces the price level until you clear it.",
          "The survey range reflects only the Census margin of error around the median, moved forward with the same index. Not a range of sale prices; a home you buy may cost outside it.",
          "Limited checks, not a national accuracy rate and not a probability sample: against Connecticut OPM list-year 2024 residential sales and Allegheny County (WPRDC) 2025 valid sales, which can include non-residential sales, in 51 places the modeled price ran a median 4.6% below the recorded sale median, with a median absolute difference of 6.8%. Against CFPB/FFIEC HMDA 2025 financed-purchase property values in 2,181 counties, the median gap was 10.7% below, median absolute difference 11.3%. Some gap is expected: all owner-occupied homes versus homes that sold or were financed. No adjustment is made, and no source endorses Culdei.",
        ],
      },
      {
        heading: "ZIP codes and coverage",
        paragraphs: [
          "ZIP matching uses Census 2020 ZCTA relationship files. ZCTAs approximate ZIP areas and are not USPS ZIPs. Derived matching is by Culdei and is not endorsed or certified by the Census Bureau.",
          "If a ZIP overlaps one covered place, Culdei names that place. If it overlaps two or more, you choose from an alphabetical list; nothing is preselected and land share, cost, and popularity do not decide. A city name shared by several states works the same way. With no covered place, Culdei uses a labeled county estimate, then a labeled state estimate, when one can be calculated; nearby places are not listed for county or state estimates. Some ZIPs, including PO-box and military ZIPs, stay uncovered. Culdei never substitutes the nearest place.",
        ],
      },
      {
        heading: "Nearby places",
        paragraphs: [
          "Nearby places use the same budget, cash, and entered HOA, before utilities, and cost at least $50 less a month within a stated straight-line radius. Within each tier, lowest monthly cost comes first, except places within $25 a month of each other may be ordered by distance. The home result shows three first; Show more reveals up to five in the same radius, then one farther tier of up to three under its own heading. Farther places never move into the first list, even when cheaper. At a 75- or 100-mile radius the heading drops the word Nearby.",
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
          "No safety, school, or diversity scores, grades, or filters, and no approval language. Culdei is not a lender. Nearby order is estimated monthly cost only, and context never changes the verdict or that order.",
        ],
      },
      {
        heading: "Outbound links",
        paragraphs: [
          "Culdei does not list homes. Plain text links go to the Homes.com and Realtor.com homepages. Culdei earns nothing from them, is not affiliated with either, and no partnership is implied. The Realtor.com home page is a Move Network home page.",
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
          "Check the source and date first. A modeled median can differ from a real home, tax bill, or loan quote. The form asks only for place, category, field, and what looks wrong. No name, email, budget, or cash.",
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
          "Your light or dark appearance choice is saved in this browser only.",
          "Culdei counts a few things in aggregate to see what works: the type of page viewed, the broad result bands (comfortable, a stretch, or out of reach for the month; ready, close, or a ways off for cash), which result tab was opened, share and save actions, and calculation error types.",
          "These counts use no cookies, no visitor ID, and no fingerprinting. Unique visitors are not counted, because counting them would need an identifier. Your budget, your cash amount, and the place you typed are never part of a count. Only the broad band is counted, never the numbers behind it. Counts expire after 400 days, and totals are public on the Analytics page.",
          "If your browser sends Do Not Track or Global Privacy Control, Culdei does not count your visit and does not send error reports.",
          "If the page hits an error, Culdei may send a short error report with the error type, a cleaned message, and the type of page. The report holds no page address, place name, budget, cash, or technical trace, and it is kept only in the server log. If Sentry error reporting is switched on for the deployed site, the same scrubbed report also goes to Sentry; until then, no third party receives it.",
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
          "No accounts. No name or email for a result. No personal-data sale. Counts stay with Culdei; no third-party tracker receives them.",
        ],
      },
      {
        heading: "Who runs Culdei",
        paragraphs: [
          "Culdei is operated by Donray Williams, an individual based in New Jersey. Culdei is not a corporation or LLC.",
          OPERATOR_CONTACT,
        ],
      },
    ],
  },
  {
    slug: "terms",
    path: "/terms",
    eyebrow: "Terms",
    title: "Terms of use",
    description:
      "Who runs Culdei, what the estimates are, fair use, and responsibility. Planning only, not a loan offer, appraisal, or financial advice.",
    updated: "Effective January 2, 2027",
    sections: [
      {
        heading: "Who runs Culdei",
        paragraphs: [
          "Culdei is operated by Donray Williams, an individual based in New Jersey. Culdei is not a corporation or LLC. By using Culdei, you agree to these terms.",
          OPERATOR_CONTACT,
          "No personal financial advice by email or through Corrections.",
        ],
      },
      {
        heading: "Planning estimates, not offers",
        paragraphs: [
          "Culdei is free. It shows modeled planning estimates, not listings, loan offers, appraisals, or financial advice. Culdei is not a lender, mortgage broker, real estate broker, appraiser, financial adviser, tax adviser, or lawyer. Results are not a quote, offer, preapproval, appraisal, or Loan Estimate. Before relying on a number, check the actual tax bill, get an insurance quote, and ask a lender for a loan estimate. See Disclaimer and Methodology.",
        ],
      },
      {
        heading: "Use Culdei fairly",
        paragraphs: [],
        bullets: [
          "Plan, compare, print or save a result for personal use, and share result links.",
          "Do not scrape or automate bulk collection, overload the service, bypass rate limits, or republish the compiled dataset.",
          "Do not present estimates as listings, sale prices, endorsements, or source-agency figures. If you quote a Culdei estimate, name Culdei and the date.",
          "Do not submit sensitive personal data through Corrections. You permit Culdei to use and publish a correction's substance without payment or attribution. Submission guarantees no change or reply.",
        ],
      },
      {
        heading: "Other sites and sources",
        paragraphs: [
          "Estimates are built from public data. Source data stays subject to its source terms, and sources do not endorse Culdei. Outbound links are for convenience. Culdei is not affiliated with or endorsed by linked sites, does not control them, and earns nothing from the current outbound link. Their terms apply after the click.",
        ],
      },
      {
        heading: "Availability and responsibility",
        paragraphs: [
          'Culdei is provided "as is" and "as available," with no warranty of accuracy, completeness, currency, availability, or fitness for a purpose. Data, features, and availability can change or be interrupted.',
          "To the extent allowed by law, Culdei is not liable for indirect or consequential losses, lost savings, lost profits, or lost opportunities, and total liability is capped at $100. Nothing here limits liability for fraud, or any liability that cannot legally be limited or excluded, and nothing here waives rights that cannot legally be waived.",
          "You are responsible for misuse of the site, unlawful submissions, or infringement you cause.",
          "New Jersey law governs these terms, and disputes belong in state or federal courts in New Jersey, subject to rights that cannot legally be waived. Nothing in these terms requires arbitration.",
        ],
      },
      {
        heading: "Changes to these terms",
        paragraphs: [
          "Changes are dated and apply going forward, never retroactively to earlier disputes. Material changes to the operator, contact, permitted use, responsibility, or data practices get a plain English summary and a notice on this page for 30 days. Minor clarifications update the date and change list. Continued use after the effective date counts as acceptance. Number and method changes are logged in Corrections, not here. If Culdei transfers to a company Donray Williams forms later, these terms will name it.",
          "Change list: January 2, 2027, first published version: operator named, $100 cap with lawful carveouts, New Jersey law, no arbitration. Later the same day the contact mailbox was activated, so this page now names the active contact@culdei.com address and its legal, privacy, and copyright aliases.",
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
      "Culdei shows modeled estimates at the median value of owner-occupied homes. Your real cost depends on the home, your loan, taxes, and insurance.",
    updated: "January 2027",
    sections: [
      {
        heading: "What an estimate means",
        paragraphs: [
          "Culdei shows modeled estimates at the median value of owner-occupied homes, including homes not for sale. Not a listing or median sale price; homes that sell can cost more. Your real cost depends on the home, loan, taxes, and insurance.",
          "Ask a lender for a loan decision. Ask a licensed professional for tax or legal advice.",
        ],
      },
      {
        heading: "Education and planning only",
        paragraphs: [
          "Culdei is not a lender, mortgage broker, insurer, or appraiser, and this site is not financial, tax, legal, or insurance advice. Nothing here is a loan offer, quote, approval, or a check of whether you qualify. Estimates can be wrong for a specific home. Before you rely on a number, check the actual tax bill, get an insurance quote, and ask a lender for a loan estimate.",
          "Nearby places are ordered by estimated monthly cost only. That order is not a recommendation of any place.",
        ],
      },
    ],
  },
];

export const GUIDES: readonly ContentPage[] = [
  {
    slug: "monthly-budget-versus-cash-needed",
    path: "/guides/monthly-budget-versus-cash-needed",
    eyebrow: "Guide",
    title: "Monthly budget versus cash needed to buy",
    description:
      "A home can fit your monthly budget but need more cash than you have, or the reverse. See why Culdei checks both.",
    updated: "January 2027",
    readMinutes: 2,
    sections: [
      {
        heading: "Two questions, two answers",
        paragraphs: [
          "How does the estimated monthly cost compare with the budget you enter, and how does the estimated cash needed compare with the cash you enter? Culdei shows both separately, so one strong number never hides a weak one. It does not check whether a lender would approve you.",
          "Cash needed is a minimum, not a recommended amount. Cash above the minimum goes to the down payment.",
        ],
      },
      {
        heading: "When monthly fits and cash does not",
        paragraphs: [
          "A lower price or a lower rate can bring the monthly cost inside your budget while the 3% down payment, closing costs, $5,000 for moving and setup, and the reserve to keep still add up past the cash you have. The gap is the amount still needed. The reserve is money to keep, not money paid at closing, so the total is not cash to close.",
        ],
      },
      {
        heading: "When cash fits and monthly does not",
        paragraphs: [
          "A larger down payment lowers the loan payment and can shrink or remove mortgage insurance, but tax, insurance, and upkeep do not shrink. Where the tax line is large, it can keep the total over budget.",
        ],
      },
      {
        heading: "How to read your result",
        paragraphs: [
          "Monthly is Comfortable at or under budget, Stretch up to 10% over, and Out of reach above that. Cash is Ready when it covers cash needed, Close when the gap is no more than 5% of cash needed, and A ways off when the gap is larger. The headline names both monthly and cash.",
          "Education only. Culdei compares estimates with the budget and cash you enter; it does not check income, debts, credit, or loan eligibility, and it is not financial advice.",
        ],
      },
    ],
  },
  {
    slug: "what-owning-cost-includes",
    path: "/guides/what-owning-cost-includes",
    eyebrow: "Guide",
    title: "What the monthly cost of owning a home includes",
    description:
      "Principal and interest, property tax, insurance, PMI, upkeep, and HOA fees, plus when utilities are counted separately.",
    updated: "January 2027",
    readMinutes: 2,
    sections: [
      {
        heading: "In the monthly estimate",
        paragraphs: [
          "Principal and interest depend on price, down payment, rate, and a 30-year loan term. The rate shown is an editable estimate, not a lender quote. Culdei adds property tax and homeowners insurance to the monthly estimate. They are often collected monthly in escrow, but not always; it depends on the loan and lender.",
          "Culdei adds a private mortgage insurance (PMI) allowance when the modeled loan is more than 80% of the price. PMI protects the lender, not you. Whether mortgage insurance is required, what it costs, and when it ends depend on the loan program, credit, and lender or insurer rules. FHA, VA, and USDA loans work differently, so ask a lender what applies to you.",
          "The insurance estimate is homeowners coverage only. It does not include flood, earthquake, or separate windstorm policies, which some homes require. Tax and insurance can change after you buy, including reassessment and premium increases. Check the actual tax bill and get an insurance quote.",
        ],
      },
      {
        heading: "Other costs of owning",
        paragraphs: [
          "Upkeep and repairs are real costs even when no bill arrives, so Culdei includes a maintenance allowance of 1.5% of home value per year. It is an allowance in the estimate, not money set aside for you.",
          "Utilities are estimated separately and excluded from the headline, the budget comparison, and nearby places. Including utilities adds them only to the Monthly panel total; it does not change the verdict. HOA fees count only when you enter them in Assumptions after a result, and the same entered amount is used for nearby places.",
        ],
      },
      {
        heading: "Why the split matters",
        paragraphs: [
          "A lender payment is only part of owning cost. The split shows what you can change: price and rate in Assumptions, cash above the minimum going to the down payment, HOA and utilities in Assumptions, or a different place.",
          "Education only. Culdei compares estimates with the budget and cash you enter; it does not check income, debts, credit, or loan eligibility, and it is not financial advice.",
        ],
      },
    ],
  },
  {
    slug: "reading-a-place-page",
    path: "/guides/reading-a-place-page",
    eyebrow: "Guide",
    title: "How to read a Culdei place page",
    description:
      "What the modeled home value, survey range, source, and data date mean, and how nearby lower-cost places are ordered.",
    updated: "January 2027",
    readMinutes: 2,
    sections: [
      {
        heading: "Example first, your answer second",
        paragraphs: [
          "The top cost on a place page uses the example scenario named under it, not your numbers. Budget and cash start empty; the grey numbers in the fields are examples only. Enter both, press See my answer, then See the full breakdown for monthly, cash, nearby, and context.",
        ],
      },
      {
        heading: "Start with the source and date",
        paragraphs: [
          "Each place page shows Data updated with a date, plus the Census ACS and FHFA vintages, next to the figures. That date is when the serving data snapshot retrieved its sources. A sample label means labeled sample figures instead.",
        ],
      },
      {
        heading: "Modeled value is not a sale price",
        paragraphs: [
          "The modeled price is the median value of owner-occupied homes, including homes not for sale. Not a sale price; homes that sell can cost more. Your cost depends on the home, tax bill, and loan.",
          "The survey range is uncertainty around the median estimate from the Census survey, moved forward with the same index. It is not a range of sale prices, and a home you buy may cost outside it. Source: U.S. Census Bureau, American Community Survey 5-year estimates, and FHFA House Price Index. Modeled values are derived by Culdei and are not endorsed or certified by the Census Bureau or FHFA.",
        ],
      },
      {
        heading: "Nearby means lower cost",
        paragraphs: [
          "Nearby places cost at least $50 less a month within a stated straight-line radius. Within each tier, lowest monthly cost comes first, except places within $25 a month of each other may be ordered by distance. Place pages list the places directly; the farther tier sits under its own heading and is not labeled nearby.",
          "Culdei does not rank places or recommend where to live. The order is estimated monthly cost only, it never labels a place better or worse, and context facts never change the order.",
          "Education only. Culdei compares estimates with the budget and cash you enter; it does not check income, debts, credit, or loan eligibility, and it is not financial advice.",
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
