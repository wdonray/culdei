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

## Blockers before any displayed widening

- Reconcile the CV gate in `data/evidence-gates.json` with the
  relative-MOE gate in `server/utils/eligibility.ts`.
- Ratify the dollar-year treatment: ACS values are inflation-adjusted
  to the final period year, while the trend starts at the period
  midpoint. The owner-estimated ACS median and the repeat-sales,
  conforming single-family FHFA index also measure different things;
  that mismatch must stay disclosed in any displayed label.
- Decide multi-county handling (weighted index or exclusion) and
  build the national place-to-county and ZIP/ZCTA crosswalks; this
  slice hand-verifies six seed places only.
- Backtest against held-out sale prices across CV bands and
  rural/metro classes before claiming accuracy; five seed places
  against a later ACS estimate cannot support an accuracy claim.
- Automate download, extraction, diff review, and storage (DynamoDB
  provisioning remains gated on Donray approval in #141); refresh
  before the manifest staleness gate trips.
- Replace or ratify tax, insurance, closing, utilities, and rate
  inputs; a real price alone does not widen what may be displayed.
- Place Census and FHFA attribution, including the FHFA
  non-endorsement notice, wherever a derived value is ever shown.
