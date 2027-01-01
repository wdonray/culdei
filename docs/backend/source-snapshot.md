# ACS/FHFA source snapshot and backtest (non-displayed)

First real originator-data slice. It ingests public ACS and FHFA
rows for the six sample seed places, records source manifest,
license, and vintage, and backtests the modelled-price method. It
changes no displayed data: `server/utils/places.ts` still serves the
labeled sample seeds, and nothing here is wired into an API response,
DynamoDB, a scheduler, or a launch. No account, key, spending, or
Realtor notice is involved.

## Sources

| Source | Vintage | Origin | License record |
| ------ | ------- | ------ | -------------- |
| U.S. Census Bureau, ACS 5-year table B25077 (median value, owner-occupied units) | 2015-2019 and 2020-2024 | Table-based summary file `.dat` on www2.census.gov (URLs and origin SHA-256 in `data/source-snapshot.json`) | Public domain U.S. federal work; attribution to the Census Bureau with a derived-value, non-endorsement note |
| FHFA annual county HPI (all-transactions, developmental, not seasonally adjusted) | Workbook last updated March 31, 2026; years through 2025 | `hpi_at_county.xlsx` on fhfa.gov, extracted offline to CSV | Public domain U.S. federal work; FHFA HPI trademarks reserved; attribution plus "This product uses FHFA data but is neither endorsed nor certified by FHFA" |

Retrieved 2026-12-31. Extracted rows, row counts, origin file hashes,
and canonical content hashes live in `data/source-snapshot.json` and
are validated by `tests/source-snapshot.test.ts` through the existing
`validateManifest` gate, including its 400-day staleness rule.

## Method and golden result

Backtest: trend the 2015-2019 ACS median by FHFA county HPI growth
from the 2017 period midpoint to the 2022 midpoint, then compare
with the non-overlapping 2020-2024 ACS median. The current model
(2020-2024 median trended to HPI 2025) is recorded for method review
only and is not displayed.

| Place | County | CV (2020-2024) | Backtest signed error | Eligibility |
| ----- | ------ | -------------- | --------------------- | ----------- |
| Hamburg, NJ | Sussex 34037 | 5.32% | -5.11% | indexable |
| Allentown, PA | Lehigh 42077 | 1.85% | -6.35% | indexable |
| Matamoras, PA | Pike 42103 | 7.77% | +7.63% | tool-only (wide base MOE) |
| Port Jervis, NY | Orange 36071 | 9.41% | -3.15% | indexable |
| Bethlehem, PA | Northampton 42095 + Lehigh 42077 | 1.66% | blocked | blocked |
| Sussex, NJ | Sussex 34037 | 3.07% | +10.28% | indexable |

Exact cents and basis points are golden-locked in
`data/source-snapshot.json` and recomputed by the test suite. Five
places inside the 20% backtest downgrade band is a method check, not
an accuracy claim: the validation figure is a later ACS survey
estimate, not held-out sale prices.

## Decision table

| Decision | Who | Why | Implementation effect | Blockers |
| -------- | --- | --- | --------------------- | -------- |
| Snapshot and backtest only; runtime stays on sample seeds | Backend + PM + Legal | Real prices differ materially from two seeds (Sussex, Matamoras), so display is a product decision, not an ingestion side effect | `data/source-snapshot.json` is read by tests only; seed values golden-locked in the test | Display ratification, attribution placement, tax/insurance/closing inputs |
| Bulk summary file instead of the Census API | Backend | Free, no account or key, reproducible origin hash | Pipe-delimited parser with sentinel handling for suppressed and top-coded values | National place-to-county crosswalk not built |
| FHFA workbook extracted offline to CSV; no spreadsheet dependency | Backend | Smallest real slice; runtime stays dependency-free | CSV parser for the exact workbook header; "." missing index excluded, never substituted | Automated downloader and XLSX reader not built |
| Multi-county place blocked, never assigned one county | Backend + Legal | Bethlehem spans two counties; picking one misstates the trend | `countyFips: null` plus a recorded blocker; modelled price stays null | Weighted county index or explicit exclusion must be ratified |
| CV computed beside the relative-MOE eligibility gate | Backend + PM | Evidence gates define CV; `eligibility.ts` gates on relative MOE, which is stricter | Both values recorded; neither silently overrides the other | Reconcile formulas and thresholds before display |

## Launch-candidate evidence snapshot (Jan 1, 2027, #123)

`data/launch-evidence-snapshot.json`, built by
`scripts/build-launch-evidence.ts` (exact commands in its header;
raw downloads cached outside the repo, never committed), expands
the same method to the 44 launch candidates plus Hamburg. It is
non-displayed evidence only: no API, page, or sitemap reads it, no
`launchReady`/status in `data/launch-places.json` changes, and the
golden six-place snapshot and Hamburg sample are untouched.

Resolution, never guessed:

- GEOID from the Census 2024 Gazetteer place file: exact
  descriptor-stripped name in state for 43 places; Nashville
  (gazetteer: Nashville-Davidson metropolitan government (balance))
  and Boise (Boise City city) resolve by unique prefix in state
  and are flagged `unique-prefix-alias` per place. Zero ambiguous.
- Counties from ACS summary level 155 place-county part rows in
  the 2020-2024 file, which enumerate a place's counties even when
  a part estimate is suppressed. Independent cities resolve to
  their county-equivalent (Baltimore 24510, Richmond 51760,
  St. Louis 29510). Houston's county set grew between vintages
  (added Waller County 48473); recorded per place.
- ACS B25077 both vintages and FHFA county HPI 2017/2022/2025 are
  extracted with the existing parsers. Origin hashes match the
  golden snapshot's ACS and FHFA origins exactly; all four sources
  carry manifest, hash, row count, and license attribution in the
  snapshot and are validated by `tests/launch-evidence.test.ts`.

Result: 33 of 45 backtested, 12 blocked, every blocker
multi-county (Raleigh, Charleston, Atlanta, Columbus, Birmingham,
Houston, Dallas, Austin, Portland, Milwaukee, Kansas City,
Des Moines). No missing, suppressed, or top-coded ACS rows and no
missing county HPI years among the 45. Backtest absolute error
against the 2020-2024 ACS median: median 4.60%, p90 12.05%
(nearest-rank), max 17.45% (Buffalo), signed median -2.48%, all
33 inside the 20% downgrade band. By metro class, median absolute
error: large-metro 5.41% (18), mid-metro 1.94% (13), small-metro
8.13% (1, Scranton), small-place 5.11% (1, Hamburg). Every place
sits in the lowest CV band, so error by CV band has one populated
band; the other bands are empty, not zero-error. This is a method
check against a later survey estimate, not an accuracy claim.

Vintage inconsistency, documented and contained:
`buildPlaceBacktest` reports CV on the validation (current)
vintage while its `eligibilityStatus` gates the backtest
observation on the base vintage, so comparing those two fields
mixes vintages. The launch snapshot therefore records CV and
relative MOE on the same current vintage per place (plus base
values), and gate decisions use only the same-vintage pair.

### Gate decision

| Decision | Who | Why | Implementation effect | Blockers |
| -------- | --- | --- | --------------------- | -------- |
| Relative MOE (MOE90 / estimate) at 15% / 30% is the single uncertainty gate; CV is diagnostic only | Backend + PM + Legal | Same-vintage comparison: all 45 pass both formulas (CV max 5.32%, relative MOE max 8.75%, zero disagreements), so nothing justifies loosening. Relative MOE is stricter by 1.645x and matches the propagated display range | `data/evidence-gates.json` ratified fields; `relativeMarginOfErrorBps`/`relativeMoeBand` beside the CV diagnostic; eligibility thresholds unchanged | Display still blocked below; thresholds bind small places, recheck when small-place coverage is proposed |
| Multi-county candidates stay blocked; no weighted index yet | Backend + PM + Legal | 12 of 44 candidates span counties; a weighted index needs a ratified weighting basis (population, housing units, or value) that this slice does not have | `countyFips: null`, blocker recorded, modelled price null; county lists kept for a future weighted-index ticket | Weighted-index ratification or explicit exclusion per place |
| Gazetteer plus ACS place-county parts as the resolution source | Backend + Legal | Free, public-domain, reproducible hashes; parts enumerate counties from the same file as the estimates | `scripts/build-launch-evidence.ts`; alias resolutions flagged, ambiguity blocks | National place-to-county and ZIP/ZCTA crosswalks for non-candidate places still not built |

## Blockers before any displayed widening

- ~~Reconcile the CV gate with the relative-MOE gate~~ Done Jan 1,
  2027: relative MOE ratified as the single gate, CV diagnostic
  only (above). The remaining blockers still gate display.
- Ratify the dollar-year treatment: ACS values are inflation-adjusted
  to the final period year, while the trend starts at the period
  midpoint. The owner-estimated ACS median and the repeat-sales,
  conforming single-family FHFA index also measure different things;
  that mismatch must stay disclosed in any displayed label.
- Decide multi-county handling (weighted index or exclusion): 12
  of 44 launch candidates are blocked on it. Place-to-county
  resolution now exists for the 45 evidence places via gazetteer
  plus ACS place-county parts; national coverage for other places
  and ZIP/ZCTA crosswalks are still not built.
- Backtest against held-out sale prices across uncertainty bands
  and rural/metro classes before claiming accuracy; 33 candidates
  against a later ACS estimate cannot support an accuracy claim,
  and the populated sample has no high-uncertainty band at all.
- Automate download, extraction, diff review, and storage (DynamoDB
  provisioning remains gated on Donray approval in #141); refresh
  before the manifest staleness gate trips.
- Replace or ratify tax, insurance, closing, utilities, and rate
  inputs; a real price alone does not widen what may be displayed.
- Place Census and FHFA attribution, including the FHFA
  non-endorsement notice, wherever a derived value is ever shown.
