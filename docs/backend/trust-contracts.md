# Trust contracts: outbound links, corrections, attribution (#130)

Jan 1, 2027 slice; corrections intake opened Jan 2, 2027.
Machine-readable contracts live in `shared/trust-contracts.ts`
and are enforced by `tests/trust-contracts.test.ts`. Realtor
prior notice sent Jan 2, 2027, 10:45 AM EST from
contact@culdei.com to Webmaster@move.com, verified in Sent
(`docs/legal/realtor-notice-draft.md`); homepage link enabled
with approved attribution. Hamburg golden unchanged.

## Decision table

| Area | Decision | Who | Why | Implementation effect | Blockers |
| --- | --- | --- | --- | --- | --- |
| Listing links | Homes.com and Realtor.com homepages, plain text only | Legal + PM + Backend | Earns nothing, no partnership implied | Rendered from `renderableListingLinks()` via `ListingLinks.vue`; `rel="noopener noreferrer"`, new-tab warning for screen readers | None |
| Realtor.com | Enabled Jan 2, 2027 | Legal | Homepage only after prior written notice plus attribution; notice sent 10:45 AM EST from contact@culdei.com, verified in Sent | Matrix gate `noticeSent: true, attributionReady: true`; exact approved attribution adjacent; revocable, remove immediately on request, monitor contact@culdei.com | Spacemail payment method before Feb 1, 2027 renewal or revocation inbox lapses |
| Zillow / Redfin / deep links | Excluded | Legal | Matrix exclusion; deep, search, and filter links imply a listing product Culdei is not | Validator rejects excluded domains, any path/query/fragment, lookalike hosts | None |
| Zero-link fallback | Empty render is valid | PM + Legal | A missing link beats a non-compliant one | Components render nothing when no rule is renderable | None |
| Corrections intake | Open Jan 2, 2027 | Legal + PM + Backend | Never collect a report that cannot be stored; no personal data needed to fix a number | Form asks four fields only; route writes Dynamo status `new`, 180-day TTL, refuses before reading the body when storage is unconfigured | Weekly moderation staffing |
| Attribution | Per-source contract data | Legal + Backend | Display wiring must not ship a figure without its source terms | `ATTRIBUTION_CONTRACTS` + `attributionIssues()` rendering check | Display gate |

## Outbound link matrix

Enforced in code, not just docs. `validateListingLink()` accepts
only the exact HTTPS homepage of a currently renderable rule.
Context links (official tax, transit, FBI, Census pages) are plain
text, open in a new tab with a screen-reader warning, and carry
`rel="noopener noreferrer"`. Context never changes the verdict or
nearby order.

## Corrections intake contract

A report is exactly four fields: `placeId`, `category`
(wrong-number, wrong-place, stale-source, method-question, other),
`field` (modeled-price, monthly-cost, cash-needed, property-tax,
insurance, utilities, nearby, source-label, other), and `message`
(10 to 1,000 characters). Unknown fields are rejected, including
name, email, phone, budget, and cash. Messages containing an email
address or phone number are rejected so contact details are never
stored. Body cap 4 KiB, JSON only, private no-store responses,
rate limit 5 reports per hour per client.

Storage shape (DynamoDB provisioned Jan 1, 2027; intake open
Jan 2, 2027): item
`CORRECTION#<placeId>` / `<isoTimestamp>` with category, field,
message, status `new`, and a 180-day TTL. No email is sent at any
step; there is no account and no reply channel, which the intake
copy must keep saying.

Moderation runbook (intake open):

1. Review new reports weekly; group by place and field.
2. Verify against the evidence snapshot and origin source before
   changing any number. A report is a lead, not a correction.
3. Confirmed errors publish under Corrections with date and reason
   in the same release that fixes the number; nothing changes
   quietly. Unconfirmed reports close with no user contact (none
   was collected).
4. SLA: triage within 7 days, confirmed material errors (verdict
   or headline figure wrong) fixed or labeled within 14 days.
5. Reports expire by TTL after 180 days whether acted on or not.

Intake opened Jan 2, 2027 in one change: repository write in
`server/api/corrections.ts` via `storeCorrectionReport`, kill
switch default on (`NUXT_CORRECTIONS_INTAKE_ENABLED=false`
closes it), storage-unconfigured refusal before the body is
read, and the four-field form on `/corrections` with privacy
copy. Links in messages are rejected alongside contact details.

## Attribution contracts

| Source | Storage | Display | Attribution | Vintage label |
| --- | --- | --- | --- | --- |
| Census ACS | Allowed | Allowed | Required, derived-value non-endorsement, next to figure | ACS 2020-2024 5-year estimates |
| FHFA county HPI | Allowed | Allowed | Required, neither endorsed nor certified, next to figure | FHFA county HPI through 2025 |
| BLS R-CPI-U-RS | Allowed | Allowed | Required, methodology | Annual averages |
| EIA | Allowed | Allowed | Required, methodology | EIA-861, 2024 |
| FCC Urban Rate Survey | Allowed | Allowed | Required, methodology | 2027 |
| Freddie Mac PMMS | Not allowed | Link only | No stored or shown published rate | Link only |
| NAIC | Not allowed | Not allowed | Cross-check only; written permission needed | Blocked |

`attributionIssues(sourceIds, renderedText)` is the rendering
contract: a figure may render only when it returns no issues.
Unknown sources, display-blocked sources, and missing attribution
text all fail closed.

## Trust-page consistency

Methodology copy names the sample date (December 2026) and the
planned source vintages (ACS 2020-2024, FHFA through 2025),
matching the evidence snapshots. Tests pin those strings against
the snapshot vintages so copy cannot drift into a false label.
Real figures replace the sample only with source, vintage, and
attribution next to each estimate, behind the display gate.
