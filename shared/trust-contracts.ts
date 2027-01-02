/**
 * Trust contracts (#130): outbound listing links, source attribution,
 * and corrections intake. Pure data and validators shared by the app,
 * the Nitro API, and tests, so the legal guardrails are enforced in
 * code instead of living only in docs.
 *
 * Settled rules (legal agent file, AGENTS.md): Homes.com homepage
 * plain generic text link only; Realtor.com homepage only after
 * prior written notice plus attribution (notice sent Jan 2, 2027
 * from contact@culdei.com, verified in Sent; see
 * docs/legal/realtor-notice-draft.md); Zillow, Redfin, deep/search/filter links, logos, and branded
 * buttons excluded; zero listing links is the fallback whenever a
 * condition is unmet. No link earns anything; no partnership implied.
 */

export const OUTBOUND_LINK_REL = "noopener noreferrer";
export const NEW_TAB_WARNING = "(opens in new tab)";

export type ListingLinkStatus = "allowed" | "gated" | "excluded";

export interface ListingLinkRule {
  id: string;
  /** Exact homepage URL; deep links are never allowed. */
  url: string;
  status: ListingLinkStatus;
  /** Plain generic text only: no logo, no branded button. */
  presentation: "plain-text";
  earnsRevenue: false;
  /** Plain-text link label rendered next to its attribution. */
  label: string;
  /** Adjacent attribution / no-affiliation copy. */
  attribution: string;
  /** Optional lead-in rendered before the link label. */
  prefix?: string;
  /** Gate conditions for "gated" rules; all must be true to render. */
  gate?: {
    noticeSent: boolean;
    attributionReady: boolean;
  };
  reason: string;
}

export const LISTING_LINK_MATRIX: readonly ListingLinkRule[] = [
  {
    id: "homes",
    url: "https://www.homes.com/",
    status: "allowed",
    presentation: "plain-text",
    earnsRevenue: false,
    label: "Browse homes on Homes.com",
    attribution:
      "Culdei earns nothing from this link and has no partnership " +
      "with Homes.com.",
    reason: "Homepage plain text link only; earns nothing.",
  },
  {
    id: "realtor",
    url: "https://www.realtor.com/",
    status: "gated",
    presentation: "plain-text",
    earnsRevenue: false,
    label: "Realtor.com home page",
    prefix: "External link:",
    attribution:
      ": a Move Network home page. Culdei is not affiliated with " +
      "Realtor.com and receives no payment for this link.",
    gate: { noticeSent: true, attributionReady: true },
    reason:
      "Homepage only after prior written notice and attribution. " +
      "Notice sent Jan 2, 2027 from contact@culdei.com to " +
      "Webmaster@move.com, verified in Sent. Revocable by Move " +
      "at any time; remove immediately on request.",
  },
  {
    id: "zillow",
    url: "https://www.zillow.com/",
    status: "excluded",
    presentation: "plain-text",
    earnsRevenue: false,
    label: "",
    attribution: "",
    reason: "Excluded by the outbound-link matrix.",
  },
  {
    id: "redfin",
    url: "https://www.redfin.com/",
    status: "excluded",
    presentation: "plain-text",
    earnsRevenue: false,
    label: "",
    attribution: "",
    reason: "Excluded by the outbound-link matrix.",
  },
];

/**
 * Listing links that may render right now. A gated rule renders only
 * when every gate condition holds; an empty result is the zero-link
 * fallback and is always acceptable.
 */
export function renderableListingLinks(
  matrix: readonly ListingLinkRule[] = LISTING_LINK_MATRIX,
): ListingLinkRule[] {
  return matrix.filter((rule) => {
    if (rule.status === "allowed") return true;
    if (rule.status === "gated") {
      return Boolean(rule.gate?.noticeSent && rule.gate?.attributionReady);
    }
    return false;
  });
}

export type ListingLinkIssue =
  | "not-https"
  | "excluded-domain"
  | "gated-domain"
  | "unknown-domain"
  | "deep-link";

/**
 * Validates one outbound listing URL against the matrix. Only the
 * exact homepage of a currently renderable rule passes: no path, no
 * query, no fragment, no subdomain or lookalike host.
 */
export function validateListingLink(
  rawUrl: string,
  matrix: readonly ListingLinkRule[] = LISTING_LINK_MATRIX,
):
  { ok: true; rule: ListingLinkRule } | { ok: false; issue: ListingLinkIssue } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, issue: "unknown-domain" };
  }
  if (parsed.protocol !== "https:") return { ok: false, issue: "not-https" };
  const rule = matrix.find(
    (entry) => new URL(entry.url).hostname === parsed.hostname,
  );
  if (!rule) return { ok: false, issue: "unknown-domain" };
  if (rule.status === "excluded")
    return { ok: false, issue: "excluded-domain" };
  if (!renderableListingLinks(matrix).includes(rule)) {
    return { ok: false, issue: "gated-domain" };
  }
  if (
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    parsed.port ||
    parsed.username ||
    parsed.password
  ) {
    return { ok: false, issue: "deep-link" };
  }
  return { ok: true, rule };
}

/**
 * Attribution contracts per source. `allowsDisplay: false` means the
 * source may be linked or read as a cross-check only; no value from
 * it may be stored or shown. Attribution text must render wherever
 * a derived value from that source is shown, before display wiring.
 */
export interface AttributionContract {
  sourceId: string;
  displayName: string;
  allowsStorage: boolean;
  allowsDisplay: boolean;
  attributionRequired: boolean;
  attributionText: string | null;
  /** Vintage label that must sit next to any displayed figure. */
  vintageLabel: string;
  /** Where attribution renders when values are displayed. */
  rendering: "next-to-figure" | "methodology" | "link-only" | "never";
  reviewedAt: string;
}

export const ATTRIBUTION_CONTRACTS: readonly AttributionContract[] = [
  {
    sourceId: "census-acs",
    displayName: "U.S. Census Bureau, American Community Survey",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "Source: U.S. Census Bureau, American Community Survey 5-year " +
      "estimates. Modeled values are derived by Culdei and are not " +
      "endorsed or certified by the Census Bureau.",
    vintageLabel: "ACS 2020-2024 5-year estimates",
    rendering: "next-to-figure",
    reviewedAt: "2027-01-01",
  },
  {
    sourceId: "fhfa-hpi-county",
    displayName: "FHFA House Price Index",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "Source: FHFA House Price Index (annual county, " +
      "all-transactions, developmental, not seasonally adjusted). " +
      "This product uses FHFA data but is neither endorsed nor " +
      "certified by FHFA.",
    vintageLabel: "FHFA county HPI through 2025",
    rendering: "next-to-figure",
    reviewedAt: "2027-01-01",
  },
  {
    sourceId: "census-zcta-relationship",
    displayName: "U.S. Census Bureau, 2020 ZCTA relationship files",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "ZIP matching uses Census 2020 ZCTA relationship files. " +
      "ZCTAs approximate ZIP areas and are not USPS ZIPs. Derived " +
      "matching is by Culdei and is not endorsed or certified by " +
      "the Census Bureau.",
    vintageLabel: "Census 2020 ZCTA relationship files",
    rendering: "next-to-figure",
    reviewedAt: "2027-01-01",
  },
  {
    sourceId: "bls-r-cpi-u-rs",
    displayName: "Bureau of Labor Statistics, R-CPI-U-RS",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "Inflation adjustment uses the Bureau of Labor Statistics " +
      "R-CPI-U-RS research series. Derived values are Culdei " +
      "estimates, not BLS publications.",
    vintageLabel: "BLS R-CPI-U-RS annual averages",
    rendering: "methodology",
    reviewedAt: "2027-01-01",
  },
  {
    sourceId: "eia",
    displayName: "U.S. Energy Information Administration",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "Utility cross-checks use U.S. Energy Information " +
      "Administration residential price data. Derived values are " +
      "Culdei estimates, not EIA publications.",
    vintageLabel: "EIA-861, 2024",
    rendering: "methodology",
    reviewedAt: "2027-01-01",
  },
  {
    sourceId: "fcc-urs",
    displayName: "FCC Urban Rate Survey",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "Internet seed uses the FCC Urban Rate Survey national median " +
      "list rate. Derived values are Culdei estimates, not FCC " +
      "publications.",
    vintageLabel: "FCC Urban Rate Survey 2027",
    rendering: "methodology",
    reviewedAt: "2027-01-01",
  },
  {
    sourceId: "census-gazetteer",
    displayName: "U.S. Census Bureau, 2024 Gazetteer",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "Place names, locations, and straight-line distances use the " +
      "Census Bureau 2024 Gazetteer. Derived distances are Culdei " +
      "estimates and are not endorsed or certified by the Census Bureau.",
    vintageLabel: "Census 2024 Gazetteer",
    rendering: "methodology",
    reviewedAt: "2027-01-02",
  },
  {
    sourceId: "bls-ce",
    displayName: "Bureau of Labor Statistics, Consumer Expenditure Survey",
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText:
      "Trash seed uses Bureau of Labor Statistics Consumer " +
      "Expenditure Survey spending. Derived values are Culdei " +
      "estimates, not BLS publications.",
    vintageLabel: "BLS Consumer Expenditure Survey",
    rendering: "methodology",
    reviewedAt: "2027-01-02",
  },
  {
    sourceId: "freddie-pmms",
    displayName: "Freddie Mac Primary Mortgage Market Survey",
    allowsStorage: false,
    allowsDisplay: false,
    attributionRequired: false,
    attributionText: null,
    vintageLabel: "Link only; no published rate stored or shown",
    rendering: "link-only",
    reviewedAt: "2027-01-01",
  },
  {
    sourceId: "naic",
    displayName: "NAIC homeowners insurance data",
    allowsStorage: false,
    allowsDisplay: false,
    attributionRequired: false,
    attributionText: null,
    vintageLabel: "Cross-check only; storage needs written permission",
    rendering: "never",
    reviewedAt: "2027-01-01",
  },
];

export function attributionContract(
  sourceId: string,
): AttributionContract | undefined {
  return ATTRIBUTION_CONTRACTS.find((entry) => entry.sourceId === sourceId);
}

/**
 * Rendering contract check: given the sources behind a displayed
 * figure and the text rendered with it, returns the source ids whose
 * required attribution is missing, plus any source that may not be
 * displayed at all. Empty result means the figure may render.
 */
export function attributionIssues(
  sourceIds: readonly string[],
  renderedText: string,
): string[] {
  const issues: string[] = [];
  for (const sourceId of sourceIds) {
    const contract = attributionContract(sourceId);
    if (!contract) {
      issues.push(`${sourceId}: unknown source`);
      continue;
    }
    if (!contract.allowsDisplay) {
      issues.push(`${sourceId}: display not allowed`);
      continue;
    }
    if (
      contract.attributionRequired &&
      (!contract.attributionText ||
        !renderedText.includes(contract.attributionText))
    ) {
      issues.push(`${sourceId}: attribution missing`);
    }
  }
  return issues;
}

/**
 * Corrections intake contract. A report names a place, a category,
 * and what looks wrong. No name, email, account, budget, or cash is
 * accepted: unknown fields are rejected, and message text carrying
 * an email address or phone number is rejected so personal data is
 * never stored. Storage shape and TTL live in the Dynamo design;
 * intake opened Jan 2, 2027 once storage was provisioned (#141).
 */
export const CORRECTION_CATEGORIES = [
  "wrong-number",
  "wrong-place",
  "stale-source",
  "method-question",
  "other",
] as const;
export type CorrectionCategory = (typeof CORRECTION_CATEGORIES)[number];

export const CORRECTION_FIELDS = [
  "modeled-price",
  "monthly-cost",
  "cash-needed",
  "property-tax",
  "insurance",
  "utilities",
  "nearby",
  "source-label",
  "other",
] as const;
export type CorrectionField = (typeof CORRECTION_FIELDS)[number];

export interface CorrectionReport {
  placeId: string;
  category: CorrectionCategory;
  field: CorrectionField;
  message: string;
}

export const MAX_CORRECTION_MESSAGE_LENGTH = 1_000;
export const MIN_CORRECTION_MESSAGE_LENGTH = 10;
export const MAX_CORRECTION_BODY_BYTES = 4_096;
/** Intake abuse bound: 5 reports per hour per client. */
export const CORRECTION_RATE_LIMIT = {
  capacity: 5,
  refillPerSecond: 5 / 3_600,
} as const;
/** Correction reports expire after 180 days (Dynamo TTL). */
export const CORRECTION_TTL_DAYS = 180;

const PLACE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_PATTERN =
  /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}/;
const ALLOWED_KEYS = new Set(["placeId", "category", "field", "message"]);

export type CorrectionParseResult =
  | { ok: true; report: CorrectionReport }
  | { ok: false; code: string; statusMessage: string };

function correctionFailure(
  code: string,
  statusMessage: string,
): CorrectionParseResult {
  return { ok: false, code, statusMessage };
}

export function parseCorrectionReport(input: unknown): CorrectionParseResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return correctionFailure(
      "invalid-report",
      "Check the report and try again.",
    );
  }
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) {
      return correctionFailure(
        "unexpected-field",
        "Send only the place, category, field, and message. " +
          "Do not send personal or money details.",
      );
    }
  }
  const { placeId, category, field, message } = record;
  if (
    typeof placeId !== "string" ||
    placeId.length > 64 ||
    !PLACE_ID.test(placeId)
  ) {
    return correctionFailure("invalid-place", "Choose a place and try again.");
  }
  if (
    typeof category !== "string" ||
    !(CORRECTION_CATEGORIES as readonly string[]).includes(category)
  ) {
    return correctionFailure(
      "invalid-category",
      "Choose a category and try again.",
    );
  }
  const resolvedField = field === undefined ? "other" : field;
  if (
    typeof resolvedField !== "string" ||
    !(CORRECTION_FIELDS as readonly string[]).includes(resolvedField)
  ) {
    return correctionFailure("invalid-field", "Choose a field and try again.");
  }
  if (typeof message !== "string") {
    return correctionFailure("invalid-message", "Describe what looks wrong.");
  }
  const cleaned = message.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (
    cleaned.length < MIN_CORRECTION_MESSAGE_LENGTH ||
    cleaned.length > MAX_CORRECTION_MESSAGE_LENGTH
  ) {
    return correctionFailure(
      "invalid-message",
      `Use ${MIN_CORRECTION_MESSAGE_LENGTH} to ${MAX_CORRECTION_MESSAGE_LENGTH} characters.`,
    );
  }
  if (/https?:\/\/|www\./i.test(cleaned)) {
    return correctionFailure(
      "link-not-allowed",
      "Remove links. Describe what looks wrong in your own words.",
    );
  }
  if (EMAIL_PATTERN.test(cleaned) || PHONE_PATTERN.test(cleaned)) {
    return correctionFailure(
      "personal-data",
      "Remove email addresses and phone numbers. " +
        "Culdei does not store contact details.",
    );
  }
  return {
    ok: true,
    report: {
      placeId,
      category: category as CorrectionCategory,
      field: resolvedField as CorrectionField,
      message: cleaned,
    },
  };
}

export interface StructuredLicenseRecord {
  sourceId: string;
  licenseName: string;
  licenseUrl: string | null;
  allowsStorage: boolean;
  allowsDisplay: boolean;
  attributionRequired: boolean;
  attributionText: string | null;
  reviewedAt: string;
}

const LICENSE_NAMES: Readonly<Record<string, [string, string | null]>> = {
  "census-acs": [
    "Public domain (U.S. federal work, 17 U.S.C. 105)",
    "https://www.census.gov/programs-surveys/acs",
  ],
  "census-gazetteer": [
    "Public domain (U.S. federal work, 17 U.S.C. 105)",
    "https://www.census.gov/programs-surveys/geography",
  ],
  "census-zcta-relationship": [
    "Public domain (U.S. federal work, 17 U.S.C. 105)",
    "https://www.census.gov/programs-surveys/geography",
  ],
  "fhfa-hpi-county": [
    "Public domain (U.S. federal work); FHFA HPI trademarks reserved",
    "https://www.fhfa.gov/faqs/hpi",
  ],
  "bls-r-cpi-u-rs": [
    "Public domain (U.S. federal work, 17 U.S.C. 105)",
    "https://www.bls.gov/cpi/research-series/r-cpi-u-rs-home.htm",
  ],
  "bls-ce": [
    "Public domain (U.S. federal work, 17 U.S.C. 105)",
    "https://www.bls.gov/cex/",
  ],
  "fcc-urs": [
    "Public domain (U.S. federal work, 17 U.S.C. 105)",
    "https://www.fcc.gov/general/urban-rate-survey-data-resources",
  ],
  "ct-opm-real-estate-sales": [
    "Public domain (Connecticut OPM open data)",
    "https://data.ct.gov/Housing-and-Development/Real-Estate-Sales-2001-2023-GL/5mzw-sjtu",
  ],
  "allegheny-wprdc-property-sales": [
    "CC0 1.0 Universal",
    "https://creativecommons.org/publicdomain/zero/1.0/",
  ],
  "hmda-2025-snapshot": [
    "U.S. federal public data (FFIEC/CFPB HMDA)",
    "https://ffiec.cfpb.gov/data-publication/snapshot-national-loan-level-dataset",
  ],
};

/**
 * Structured license record for an evidence origin, derived from
 * the attribution contract so builders and the refresh gate can
 * never drift. Unknown sources throw: a new origin needs a
 * contract and allowlist entry with legal review first.
 */
export function licenseRecordFor(sourceId: string): StructuredLicenseRecord {
  const [licenseName, licenseUrl] = LICENSE_NAMES[sourceId] ?? [
    undefined,
    undefined,
  ];
  if (!licenseName) {
    throw new Error(
      `No structured license record for source "${sourceId}"; ` +
        "add a trust contract and allowlist entry with legal review.",
    );
  }
  const contract = attributionContract(sourceId);
  const validationAttribution: Record<string, string> = {
    "ct-opm-real-estate-sales":
      "Source: Connecticut Office of Policy and Management real " +
      "estate sales data. Aggregates are Culdei calculations.",
    "allegheny-wprdc-property-sales":
      "Source: Allegheny County property sales via WPRDC (CC0). " +
      "Aggregates are Culdei calculations.",
    "hmda-2025-snapshot":
      "Source: CFPB/FFIEC HMDA 2025 snapshot. Cite CFPB/FFIEC; " +
      "no endorsement. Aggregates are Culdei calculations.",
  };
  return {
    sourceId,
    licenseName,
    licenseUrl: licenseUrl ?? null,
    allowsStorage: contract ? contract.allowsStorage : true,
    allowsDisplay: contract ? contract.allowsDisplay : true,
    attributionRequired: true,
    attributionText:
      contract?.attributionText ?? validationAttribution[sourceId] ?? null,
    reviewedAt: contract?.reviewedAt ?? "2027-01-02",
  };
}
