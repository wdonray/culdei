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

Result at that slice: 33 of 45 backtested, 12 blocked, every
blocker multi-county. Slice 2 below backtests all 45. No missing,
suppressed, or top-coded ACS rows and no missing county HPI years
among the 45. Every place sits in the lowest CV band, so error by
CV band has one populated band; the other bands are empty, not
zero-error. This is a method check against a later survey
estimate, not an accuracy claim.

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
| Multi-county candidates stay blocked; no weighted index yet | Backend + PM + Legal | 12 of 44 candidates span counties; a weighted index needs a ratified weighting basis (population, housing units, or value) that this slice does not have | `countyFips: null`, blocker recorded, modelled price null; county lists kept for a future weighted-index ticket | Superseded by slice 2 below |
| Gazetteer plus ACS place-county parts as the resolution source | Backend + Legal | Free, public-domain, reproducible hashes; parts enumerate counties from the same file as the estimates | `scripts/build-launch-evidence.ts`; alias resolutions flagged, ambiguity blocks | National place-to-county and ZIP/ZCTA crosswalks for non-candidate places still not built |

## Slice 2: multi-county weighted index and dollar-year anchor (Jan 1, 2027, #123)

Same snapshot and builder, extended. Still non-displayed: runtime
sample seeds, the golden six-place snapshot, `launchReady`/status,
and Hamburg's displayed sample are byte-identical. Interim
backtest results still trend midpoint to midpoint for continuity;
the ratified anchor below is a pending display-gate change and is
not wired into `modeledCurrentCents` or any runtime path.

### Multi-county method

Weighted county HPI growth is `sum(weight_i * HPI ratio_i)` with
weights normalized, where `weight_i` is owner-occupied housing
units in the place-county part (ACS table B25003, summary level
155, both vintages, origin hashes in the snapshot). Owner-occupied
units match the B25077 median universe; population would weight
renters and children outside that universe, and value weights
would need part medians that are suppressed for small parts.
Backtest trends use base-vintage weights and county set (no
look-ahead; the weights describe the base median's population);
current trends use current-vintage weights and set. A part with
exactly zero owner-occupied units contributes nothing. A
positive-weight part with missing HPI may be dropped with
renormalized weights only when the cumulative dropped share is at
most 100 bps of total weight, with the dropped share recorded;
above that, or with a missing weight row, the place stays
blocked. In this data no part is dropped: every part has a weight
and HPI for 2015-2025.

All 12 formerly blocked places now backtest (Raleigh, Charleston,
Atlanta, Columbus, Birmingham, Houston, Dallas, Austin, Portland,
Milwaukee, Kansas City, Des Moines): 45 of 45 backtested, 0
blocked. Interim midpoint backtest over all 45: median absolute
error 5.11%, p90 14.20%, max 18.76%, signed median -3.63%, all 45
inside the 20% downgrade band. By metro class, median absolute
error: large-metro 5.41% (27), mid-metro 2.12% (16), small-metro
8.13% (1, Scranton), small-place 5.11% (1, Hamburg).

Sensitivity, backtest growth (base weights): weighted minus
largest-county-only ranges -70 to +62 bps across the 12 (median
absolute difference 16 bps), so weighting moves the trend only
slightly versus the dominant county, because the largest part
holds 59% to 100% of owner-occupied units. Weighted minus
unweighted mean ranges -931 to +228 bps (median absolute 284
bps): an unweighted mean would materially misstate places like
Portland and Houston, where a tiny part sits in a fast-growing
county. Current-trend (2022 to 2025) weighted minus largest
ranges -104 to +96 bps. Using current-vintage instead of
base-vintage weights for the backtest trend changes growth by -3
to +21 bps (median absolute 2 bps), so the vintage choice is
principle, not a material lever in this sample.

Houston's county set changed between vintages: Waller County
(48473) appears only in 2020-2024, with zero owner-occupied
units in the Houston part, and Montgomery County (48339) goes
from 0 to 59 units (2 bps share). Per-vintage parts and weights
handle this by construction; Waller contributes nothing and does
not block. Dallas, Milwaukee, Austin, and Kansas City also carry
zero-weight parts in both vintages, recorded per place.

### Dollar-year anchor

What ACS dollars mean, from Census documentation. User note
2023-07, "Home Value Estimates in Current Dollars"
(https://www.census.gov/programs-surveys/acs/technical-documentation/user-notes/2023-07.html):
starting with the 2022 releases, reported home values in 5-year
estimates are inflation-adjusted with R-CPI-U-RS annual averages
to the final period year, so 2020-2024 B25077 is in 2024 dollars;
the 2015-2019 vintage predates that change and pools unadjusted
nominal reported values. The multiyear dollar FAQ
(https://www.census.gov/help/topics/faq.are-dollar-estimates-adjusted-in-acs-multiyear-tables.html)
states the general rule: multiyear dollar estimates are adjusted
to the final year with R-CPI-U-RS annual averages. Either way a
5-year estimate is a period estimate over five pooled years: the
final year is the unit of account, not the date of the price
level, because a 2020 response CPI-scaled to 2024 dollars is
still a 2020 home value when house prices outpace CPI. The
midpoint anchor ignores the CPI conversion entirely. The anchor
the documentation supports is therefore a period average: the
mean over the five years of each year's HPI level, scaled by
R-CPI-U-RS final/year only for vintages Census adjusted.
Backtest growth is the ratio of the two period levels; a current
factor is HPI 2025 over the validation period level.
Approximations, disclosed: the pooled median is treated as the
mean of annual levels, each survey year carries equal weight,
and owner-reported values are assumed to track the FHFA index.
R-CPI-U-RS annual averages 2015-2024 are transcribed constants in
the builder with origin URL and content hash, because direct
download from bls.gov returned an Access Denied page on Jan 1,
2027; automating that retrieval is a display blocker below.

Error distribution on the same 45 places (signed error against
the 2020-2024 ACS median; method check, not accuracy):

| Anchor | Signed median | Signed mean | Median abs | p90 abs | Max abs | Within 20% |
| ------ | ------------- | ----------- | ---------- | ------- | ------- | ---------- |
| Midpoint 2017 to 2022 (interim) | -3.63% | -4.57% | 5.11% | 14.20% | 18.76% | 45/45 |
| Final year 2019 to 2024 | -6.15% | -5.54% | 7.36% | 15.69% | 19.61% | 45/45 |
| Midpoint to final 2017 to 2024 | +6.15% | +5.72% | 7.91% | 15.65% | 22.22% | 43/45 |
| Period-average hybrid (ratified) | -0.80% | -1.02% | 3.91% | 9.85% | 15.19% | 45/45 |
| Hybrid, base also CPI-scaled (sensitivity) | -4.51% | -4.70% | 4.51% | 13.20% | 18.39% | 45/45 |

The hybrid was ratified on principle first; the distribution is
a check, and it agrees: the negative bias of the midpoint and
final-year anchors is what the dollar-year mismatch predicts,
and CPI-scaling the pre-2022 base as if Census had adjusted it
reintroduces most of that bias, which corroborates the user
note. The anchor was not chosen to minimize error on this
sample, and no correction factor is fitted. Residual hybrid bias
(-0.80% signed median) is consistent with the disclosed
approximations and the owner-estimate versus repeat-sales
mismatch; it is not tuned away.

Wiring the hybrid changes modelled current values: at the median
place its 2025 current factor is 95.05% of the interim midpoint
factor (final-year anchor: 89.94%), because the validation median
already sits in 2024 dollars and midpoint trending double-counts
part of 2022-2024 growth. That change is recorded as a pending
display-gate change; nothing displayed moves in this slice.

### Decision table (slice 2)

| Decision | Who | Why | Implementation effect | Blockers |
| -------- | --- | --- | --------------------- | -------- |
| Owner-occupied-unit weighted county index; base weights for backtest, current weights for current | Backend + PM + Legal | Weights match the B25077 universe; sensitivity shows largest-county-only is close but unweighted is materially wrong, and no place needs a picked county | `weightedCountyGrowth` in `server/utils/source-snapshot.ts`; 12 places backtest, `countyFips` stays null | Display wiring still gated below |
| Zero-weight parts contribute nothing; missing-HPI drop only at or below 100 bps cumulative share, recorded; missing weight or material missing HPI blocks | Backend + Legal | A sliver part must not block a place, and a material part must never be silently reassigned to other counties | Drop rule and blockers in `weightedCountyGrowth`, unit-tested incl. Houston set change | None in this data; rule binds future coverage |
| Period-average hybrid dollar-year anchor ratified; interim midpoint kept in results and runtime | Backend + PM + Legal | Census docs: final year is unit of account, midpoint ignores CPI conversion, pre-2022 base is unadjusted; distribution check agrees without fitting | `periodAverageLevel`/`levelRatioBps`; `dollarYear` section per place; `methodDecision.pendingDisplayGateChange` | Wiring changes modelled current values; needs remaining display gates and automated R-CPI-U-RS retrieval |

## Automated refresh runbook (Jan 1, 2027, #122)

One command refreshes both non-displayed evidence snapshots
(`data/launch-evidence-snapshot.json`,
`data/assumptions-evidence.json`). It is a local command, never a
scheduled job: CI minutes are a budget, and a refresh is a reviewed
data change, not a cron tick. No workflow was added.

```sh
npm run data:verify    # download, rebuild to temp, validate, diff
npm run data:refresh   # same, then write committed snapshots
npm run data:refresh -- --accept-anomalies   # after diff review
npm run data:verify -- --offline              # reuse origin cache
```

What it does, in order:

1. Downloads every origin recorded in the committed manifests
   (ACS B25077/B25003 both vintages, 2024 Gazetteer, FHFA county
   HPI, ACS B25103/B25141/B25132/B25133/B25134/B25135) to a cache
   outside the repo (`~/.cache/culdei-refresh` by default; `/tmp`
   is a 512 MB tmpfs on this VM and cannot hold the roughly
   280 MB of origins). Raw files are never committed. Requests
   carry a contact User-Agent.
2. Verifies each download's SHA-256 against the committed
   manifest. A mismatch fails the run: the origin changed under
   the same URL or the download is corrupt. For a new vintage,
   update the builder origin URL/vintage first, in its own
   reviewed change, so the hash change is expected and explained.
3. Rebuilds both snapshots into a temp staging directory by
   running the existing builders there; repo copies are untouched
   until the gate passes.
4. Validates the rebuilt snapshots (`server/utils/evidence-refresh.ts`):
   required keys and schema version, per-source manifest fields
   through the existing `validateManifest` publish gate, license
   records present and permitting storage/display with
   attribution, row counts consistent with the rows, retrieval
   within the 400-day staleness gate, and the newest source vintage year no
   more than three years behind the current year.
5. Diffs rebuilt vs committed and prints a human report:
   per-place value deltas (modelled current, backtest predicted,
   tax, insurance, utilities), relative-MOE/CV/eligibility band
   flips, blocker additions/removals, source vintage/hash/license
   changes, and row-count swings. Retrieval timestamps are the
   only ignored field.
6. Cross-checks the transcribed R-CPI-U-RS constants against the
   BLS public API (below).

Exit code is nonzero on any validation failure or unreviewed
anomaly. Anomaly thresholds: a per-place value move over 10%, any
gate/band/blocker/method change, a row added or removed, a source
vintage/hash/license change, or a row-count swing over 5%.
`--write` (via `data:refresh`) replaces the committed snapshots
only after validation passes and anomalies are either absent or
explicitly accepted with `--accept-anomalies`, which records that
a human reviewed the diff report. Validation failures can never
be accepted away. The refresh lands as its own PR referencing
#122, with the diff report in the PR body, and `npm run check`
green before merge. The reviewer is the backend agent plus
whoever ratified the affected method (PM/legal for gate, band, or
blocker changes); Donray sees it only if a value that would move
the displayed sample changes, which is a display-gate decision,
not a refresh detail.

Cadence, by source vintage: ACS 5-year table-based summary files
and the Gazetteer land yearly (refresh when a new 5-year vintage
posts, and re-resolve place GEOIDs against the new Gazetteer);
FHFA annual county HPI lands yearly (workbook through the prior
year); assumptions ACS tables ride the same ACS vintage. A
same-vintage re-verify is cheap insurance before any display
wiring and must run before the 400-day retrieval staleness gate
trips. BLS R-CPI-U-RS is manual (below) on the same yearly beat.

Rollback: snapshots are immutable files in git. Revert the
refresh commit (`git revert <snapshot-commit>`) and land that as
its own PR; nothing else references the reverted values while
display stays on sample seeds. When DynamoDB storage is
provisioned (#141, Donray approval), the same rule becomes a
publish pointer: each refresh writes a new immutable snapshot
item, publishing moves the pointer, rollback moves it back, and
snapshot content is never mutated in place (the pointer logic
already exists in `server/utils/ingestion.ts`). No DynamoDB is
provisioned by this pipeline.

### BLS R-CPI-U-RS: manual source, lawful retrieval checked

Checked Jan 1, 2027. R-CPI-U-RS annual averages stay transcribed
constants in `scripts/build-launch-evidence.ts` because there is
no lawful automated route from this environment:

- Direct workbook download
  (`https://www.bls.gov/cpi/research-series/r-cpi-u-rs-allitems.xlsx`)
  returns HTTP 403 with an Akamai Access Denied page, as do the
  series homepage and `download.bls.gov/pub/time.series/`. The
  denial text prohibits bot activity that does not conform to
  BLS usage policy. Circumventing that (browser impersonation,
  proxies) is not acceptable; the block is honored.
- The BLS public API (`api.bls.gov`) is the lawful automated
  route and answers without a key at this volume, but the
  research series is not in it: the API survey list has no
  research/retroactive survey, and candidate series IDs return
  "Invalid Series". CPI-U (`CUUR0000SA0`) is present.
- FRED is not an alternative: its terms prohibit storing,
  caching, or redistributing series content.

Manual refresh procedure, yearly or when a new ACS vintage needs
a new final year: open the R-CPI-U-RS homepage in a browser,
download the all-items workbook by hand, transcribe the annual
averages into `R_CPI_U_RS_ANNUAL_AVERAGES` with the workbook
last-modified date, and land it as a reviewed change. Cross-check
before accepting: `npm run data:verify` fetches CPI-U annual
averages (period M13) from the BLS public API and requires
R-CPI-U-RS cumulative growth over the transcribed window to agree
with CPI-U within 1 percentage point (methodologies differ, so
levels never match; 2015-2024 growth is 32.79% vs 32.35%). A
transcription slip fails that check. `--skip-bls-check` exists
for an unreachable API and must be explained in the refresh PR.
Display wiring still needs either a lawful automated R-CPI-U-RS
route or a ratified manual cadence with this cross-check; that
decision belongs to the display gate, not this pipeline.


## Blockers before any displayed widening

- ~~Reconcile the CV gate with the relative-MOE gate~~ Done Jan 1,
  2027: relative MOE ratified as the single gate, CV diagnostic
  only (above). The remaining blockers still gate display.
- ~~Ratify the dollar-year treatment~~ and ~~decide multi-county
  handling~~ Done Jan 1, 2027 (slice 2 above): weighted index and
  period-average hybrid ratified as non-displayed evidence. Wiring
  them into displayed values is a pending display-gate change: it
  moves modelled current values (median current factor 95.05% of
  interim), needs a lawful automated R-CPI-U-RS route or a ratified
  manual cadence (transcribed constants with API cross-check today), and the owner-estimated ACS median versus
  repeat-sales FHFA mismatch must stay disclosed in any displayed
  label. Place-to-county resolution exists for the 45 evidence
  places; national coverage for other places and ZIP/ZCTA
  crosswalks are still not built.
- Backtest against held-out sale prices across uncertainty bands
  and rural/metro classes before claiming accuracy; 45 places
  against a later ACS estimate cannot support an accuracy claim,
  and the populated sample has no high-uncertainty band at all.
- ~~Automate download, extraction, and diff review~~ Done Jan 1,
  2027 (#122, runbook above): `npm run data:verify` /
  `data:refresh` with hash/schema/staleness/license validation and
  an anomaly diff gate. Storage is still not provisioned:
  DynamoDB remains gated on Donray approval in #141, and the
  publish-pointer rollback is designed, not deployed. BLS
  R-CPI-U-RS remains a manual transcribed source with an API
  cross-check (above).
- Replace or ratify tax, insurance, closing, utilities, and rate
  inputs; a real price alone does not widen what may be displayed.
- Place Census and FHFA attribution, including the FHFA
  non-endorsement notice, wherever a derived value is ever shown.

## Nearby pool evidence (Jan 1, 2027, #128)

`data/nearby-evidence.json` (builder
`scripts/build-nearby-evidence.ts`, method in
`docs/evidence/nearby.md`) expands the nearby candidate pool to
all qualifying ACS places: active incorporated, relative MOE at
most 30%, at least 500 owner-occupied units, hybrid modelled
price, ratified tax and insurance anchors, one fixed monthly
owning scenario, adaptive radius, at least $50/month lower.
Nearby among the 45 evidence places alone is measured unusable
(1 of 45 origins finds three lower-cost places at 100 miles);
the expanded 7,570-place pool gives all 45 origins three shown
rows and all 31 proposed launch places three rows. Non-displayed
only: runtime sample seeds and the displayed Hamburg nearby list
are unchanged, and display stays behind the blockers below plus
a census-designated-place inclusion rule.

## Display wiring status (Jan 1, 2027, #140/#141)

Real-data display is wired behind environment configuration.
Runtime reads the published DynamoDB snapshot (seed v3
any-ZIP pool of 7,579 places, hybrid modelled price with MOE range, ratified tax and
insurance anchors, PMI matrix, utilities basket, nearby rows
recomputed from the user's budget, cash, and rate) and shows
Census and FHFA attribution next to the figures. Unconfigured,
unreachable, unpublished, or stale data falls back to labeled
sample seeds; the label always matches what is shown. Hamburg
real-data golden (default request): owning $3,483.49/month,
lender $3,063.30/month, minimum cash $33,248.71, utilities
$408.72/month, verdict fits-but-tight; sample golden unchanged.
Every route stays noindex (culdei.com connected Jan 1, 2027); no
launch, Realtor notice, or indexation change. Remaining AWS steps are in
`docs/backend/dynamodb-runbook.md`. Accuracy claims remain
method-check only until held-out sale-price validation exists.
