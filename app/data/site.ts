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

export const SITE_ORIGIN = "https://culdei.com";

export type PlaceGateStatus = "indexable" | "tool-only";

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
      "Hamburg income data has a wide margin of error, so this page stays out of search results for now. Figures below are modeled sample values.",
    notes: [
      "Property taxes are a large share of the monthly cost in this New Jersey sample, so the actual tax bill matters more here than a small rate change.",
      "The modeled price range is wider for Hamburg than for larger places. Treat the typical price as a starting point, not a listing price.",
    ],
  },
];

export function findGatedPlace(slug: string): GatedPlace | undefined {
  return GATED_PLACES.find((place) => place.slug === slug);
}

export function isIndexable(place: GatedPlace): boolean {
  return place.status === "indexable" && place.notes.length > 0;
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
    ogImage: `${SITE_ORIGIN}/og-default.svg`,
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

/** Share text carries the place and typical cost, never entered money. */
export function placeShareText(input: {
  name: string;
  state: string;
  monthlyLabel: string;
  sourceDate: string;
}): string {
  return [
    `${input.name}, ${input.state}: typical owning cost is about ${input.monthlyLabel} a month before utilities.`,
    `Modeled estimate, ${input.sourceDate}. See if it fits your budget and cash on Culdei.`,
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
  /** Guides only: minutes to read, shown as "Guide / 4 min read". */
  readMinutes?: number;
  sections: ContentSection[];
}

export const TRUST_PAGES: readonly ContentPage[] = [
  {
    slug: "methodology",
    path: "/methodology",
    eyebrow: "How it works",
    title: "How Culdei estimates cost",
    description:
      "How Culdei models a typical home, where the numbers come from, and what the monthly cost and cash needed include.",
    updated: "Updated with each data release",
    meta: ["Assumptions shown in the result"],
    sections: [
      {
        heading: "Where the numbers come from",
        paragraphs: [
          "Culdei models a typical home in a place, then compares its full monthly cost and the cash needed before you move in with the budget and cash you enter.",
          "Home values and incomes come from the American Community Survey. Price movement comes from the FHFA house price index. Every estimate shows its source and data date next to the number.",
        ],
      },
      {
        heading: "What monthly cost includes",
        paragraphs: ["The total is split so each part stays visible."],
        bullets: [
          "Loan payment, shown apart from the rest of owning cost.",
          "Property tax, home insurance, and a monthly upkeep allowance.",
          "Mortgage insurance while the down payment is under 20%.",
          "Homeowners association fees only when you enter them.",
          "Utilities as a separate estimate, included in the total only when you choose to include them.",
        ],
      },
      {
        heading: "What cash needed includes",
        paragraphs: [
          "Cash needed before you move in covers the down payment, closing costs, moving and setup, and a reserve to keep after closing. The result shows each part and the remaining gap.",
        ],
      },
      {
        heading: "Which places get a page",
        paragraphs: [
          "A place gets a page in search results only when its price and income figures are solid enough to trust. A place with a wide margin of error, like Hamburg, is labeled as a sample and stays out of search results for now. Every place page carries facts about that place, not just a new name on the same page.",
        ],
      },
      {
        heading: "What Culdei never does",
        paragraphs: [
          "No scores, grades, or rankings of places. No approval language. Culdei is not a lender and does not decide what you can borrow. Context facts never change the verdict, the nearby order, or any recommendation.",
        ],
      },
      {
        heading: "Outbound links",
        paragraphs: [
          "Culdei does not list homes. Where a page links out for listings, the link is plain text to the Homes.com homepage. Culdei earns nothing from outbound links and does not imply a partnership with any listing site.",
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
    updated: "December 2026",
    meta: ["Report an error from any result page"],
    sections: [
      {
        heading: "How corrections work",
        paragraphs: [
          "When a number or a method changes, the change is listed here with its date and reason. Place pages show the method date that produced their figures.",
        ],
      },
      {
        heading: "Published corrections",
        paragraphs: [
          "No corrections have been published yet. Hamburg is a labeled sample place because its income margin of error is wide. That label is part of the design, not a correction.",
        ],
      },
      {
        heading: "Report an error",
        paragraphs: [
          "If a figure looks wrong, check the source and data date shown next to it first. A modeled estimate for a typical home can differ from one real home, one real tax bill, or one real loan quote.",
        ],
      },
    ],
  },
  {
    slug: "how-we-make-money",
    path: "/how-we-make-money",
    eyebrow: "How we make money",
    title: "Free tool, plain funding",
    description:
      "Culdei is free to use. No ads, no affiliate links, and no paid placement.",
    updated: "December 2026",
    meta: ["The core answer is free to use"],
    sections: [
      {
        heading: "Free to use",
        paragraphs: [
          "The verdict, the breakdown, the guides, and the place pages are free to use. Culdei does not sell your budget, cash, or result.",
        ],
      },
      {
        heading: "No paid placement",
        paragraphs: [
          "There are no ads, no affiliate links, and no paid placement. Outbound listing links are plain text, name the action, and earn nothing. Nearby places are ordered by estimated monthly cost, lowest first, and nothing else.",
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
      "How Culdei handles your budget and cash: sent to calculate, not stored or logged on the server, saved only on your device.",
    updated: "December 2026",
    meta: ["No accounts", "Budget and cash are not stored"],
    sections: [
      {
        heading: "Budget and cash",
        paragraphs: [
          "Your budget and cash are sent to our server to calculate your answer. We do not store or log them there. They never appear in a share link, a page title, or search metadata.",
        ],
      },
      {
        heading: "Saved numbers",
        paragraphs: [
          "Saving keeps your numbers in your browser on this device. Clearing browser data removes them. On a shared device, clear saved numbers when you are done.",
        ],
      },
      {
        heading: "Accounts and tracking",
        paragraphs: [
          "There are no accounts. Culdei does not ask for your name or email to show a result, and it does not sell personal data.",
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
    updated: "December 2026",
    meta: ["Effective December 2026"],
    sections: [
      {
        heading: "Planning use",
        paragraphs: [
          "Use Culdei to plan and compare places. Estimates are for planning, not a loan offer, an appraisal, or financial advice.",
        ],
        bullets: [
          "Figures are modeled estimates and can differ from any real home or loan.",
          "Do not scrape place data at scale or present estimates as Culdei endorsements.",
          "Culdei may update data and methods. Changes are logged on the corrections page.",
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
    updated: "December 2026",
    meta: ["A short version sits under every result"],
    sections: [
      {
        heading: "What an estimate means",
        paragraphs: [
          "Culdei shows modeled estimates for a typical home in a place. Your real cost depends on the home, your loan, taxes, and insurance.",
          "Talk to a lender for a loan decision and to a licensed professional for tax or legal advice. A Stretch or Tight result is a planning signal, not a judgment about you or a place.",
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
          "Every place page shows its source and data date next to the figures. A sample label means the figures are not solid enough yet, usually because the margin of error is wide. Sample pages stay out of search results.",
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
          "The nearby table shows monthly cost and the difference, ordered lowest first. It never labels a place better or worse, and context facts never change the order.",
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
    ...GATED_PLACES.filter(isIndexable).map((place) => `/places/${place.slug}`),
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
