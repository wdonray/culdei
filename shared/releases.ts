/**
 * Release registry (#232/#235). `package.json` `version` is the
 * single version source of truth: nuxt.config.ts reads it into the
 * runtime config (baked client version, /api/version, Sentry
 * release), and the drift test in tests/parity.test.ts fails if
 * this registry's current release or the README tag disagree with
 * it. Bump all three together; see README "Releases".
 */

export interface Release {
  version: string;
  /** ISO calendar date the release shipped. */
  date: string;
  title: string;
  notes: readonly string[];
}

/** Newest first. Plain English only; no commit hashes or jargon. */
export const RELEASES: readonly Release[] = [
  {
    version: "0.1.0",
    date: "2027-01-02",
    title: "First versioned release",
    notes: [
      "This version page, a public analytics page, and a refresh prompt that never reloads on its own. Your saved numbers stay saved.",
      "Scrubbed error reporting is ready to switch on: no budget, cash, or place entry in a report.",
      "Any ZIP in the published data pool works, with an honest choice when a ZIP spans places. Fields start empty.",
      "Real Census and FHFA modeled data is live, labeled with source and date.",
    ],
  },
  {
    version: "0.0.1",
    date: "2026-12-31",
    title: "Preview before versioning",
    notes: [
      "The first preview: check a place against a monthly budget and cash, with nearby places and trust pages.",
      "Budget and cash are never stored or logged on the server, and saved only in your browser.",
    ],
  },
];

export const CURRENT_RELEASE: Release = RELEASES[0] as Release;

export { isNewerVersion, parseVersion } from "./version";

/** "2027-01-02" -> "January 2, 2027" without timezone drift. */
export function formatReleaseDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const month = months[Number(match[2]) - 1];
  if (!month) return iso;
  return `${month} ${Number(match[3])}, ${match[1]}`;
}
