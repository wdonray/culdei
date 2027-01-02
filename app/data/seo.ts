// Light site constants (#139): pages that only need SEO fields,
// featured slugs, or the stale check import from here so the full
// content registry (intros, trust/guide copy) stays out of their
// initial bundle. site.ts re-exports these for existing consumers.

export const SITE_ORIGIN = "https://culdei.com";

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
