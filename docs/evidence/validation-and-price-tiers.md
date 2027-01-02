# Held-out validation and price tiers (#131, #187)

Researched Jan 1, 2027 by backend, PM, legal, and designer agents.
No accuracy claim is made anywhere in this record.

## Held-out sale-price validation: verdict

No lawful, free, national, place-level held-out sale-price dataset
covers the 7,579-place pool today. The blocker cannot clear as
literally stated. It can clear to a defensible, pre-registered
standard by triangulation, without portal scraping:

| Source                                                                  | Validates                                   | License                                                           | Verdict                                       |
| ----------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------- |
| FHFA HPI                                                                | Trend only, no level; already a model input | Public domain                                                     | Trend check only, never validation            |
| ACS 2025 1-year B25077                                                  | Temporal holdout, places 65k+               | Public domain                                                     | Use: large-place track                        |
| ACS 2021-2025 5-year (Jan 21, 2027)                                     | Refresh check; shares 4 of 5 years          | Public domain                                                     | Refresh, never holdout                        |
| HMDA 2025 snapshot LAR                                                  | Financed purchase values, county level      | Federal public data; aggregates only, drop demographics at ingest | Use: national county track                    |
| Deed/sales open files (Allegheny CC0, Cook, NYC, Connecticut, Maryland) | True sale prices, place level sample        | Open licenses per jurisdiction                                    | Use: place-level track                        |
| NJ SR1A sales file                                                      | True sales incl. Hamburg                    | No explicit reuse license found                                   | Legal confirm before storing aggregates       |
| Florida DOR sale data                                                   | True sales, South coverage                  | Public; prior years by request                                    | Request now                                   |
| Redfin median sale price                                                | Closed-sale medians                         | Non-commercial only                                               | Excluded as gate without written permission   |
| Zillow ZHVI                                                             | Model vs model                              | Attribution terms                                                 | Sanity check only, never gate                 |
| ATTOM/CoreLogic/Regrid                                                  | National place-level sales                  | Paid contract                                                     | Only national route; Donray spending decision |

### Leakage limits carried forward

- FHFA history is revised, not as-known-then: method check, not a
  real-time forecast test.
- The 45 evidence places saw anchor selection; they are a tuning
  set. Primary validation excludes them; the hybrid stays frozen.
- All 45 sit in the lowest MOE band. Error at 15-30% relative MOE,
  where the pool lives, is unknown and is the point of the sample.
- Modelling to HPI 2025 and validating on 2025 sales is a nowcast
  level test; the trend partly saw those transactions. Disclose it.

### Estimand, pre-registered

ACS B25077 is the median owner-estimated value of the owner stock.
A sale median is the median of homes that transacted. Composition
differs, so a stable offset is a label/range finding, not automatic
model failure. No correction factor fitted on a validation sample
may be claimed on that same sample; fitting needs a second holdout.

Metrics and strata are fixed in `server/utils/validation.ts` before
results are seen: signed median offset, median absolute difference,
p90, share within 10/20%, by region, size, and MOE band; deed
medians suppressed below n=30, HMDA county below n=50; aggregates
only in the repo, raw files in cache outside it, no addresses,
names, loan rows, or demographic fields.

### Exact next sources

1. NJ Division of Taxation: confirm aggregate storage/reuse of the
   SR1A sales file (closes Hamburg and NJ small places).
2. Florida DOR: request 2025 sale data for a stratified county set
   (closes the South gap).
3. Jan 21, 2027: ACS 2021-2025 refresh review via `data:refresh`.
4. If national place-level sale validation is non-negotiable before
   launch: paid ATTOM/CoreLogic license or written Redfin commercial
   permission. Spending/legal decision for Donray; gate stays
   Blocked until then.

Gate language this can support: checked against recorded sale
medians in N places and HMDA purchase values in K counties, median
absolute difference X%, offset Y% by stratum, range/label adjusted.
It cannot support a national accuracy percentage.

## Price tiers: verdict

Implement gated, after two gates. Census publishes the quartiles
directly: B25076 lower, B25077 median, B25078 upper, same universe,
each with a 90% MOE at place level. No B25075 interpolation needed;
independent interpolation reproduced the quartiles within 0.04%.

Evidence, ACS 2020-2024, 45 evidence places: relative MOE median
2.5% lower, 1.8% median, 1.8% upper; worst is Hamburg (6.6/8.7/
8.5%). All 45 pass the 15% indexable band on both tiers. Tier
ratios: lower/median 0.54-0.77, upper/median 1.26-1.87. Hamburg
modelled: lower about $260k, typical $336,153, higher about $453k.
Pool-wide both tiers pass 15% for only 60.9% of pool-like places,
30% for 86.4%, so availability varies and must suppress honestly.

Tiers do not solve the Hamburg misread: $453k is still under the
$610k 4-bed/2-bath listing comparator. Tiers answer "cheaper or
pricier home in this place," never "bigger home." Editable price
remains the bridge. Copy must say price level is not size,
bedrooms, quality, or condition.

| Proposal                                                      | Verdict                                             |
| ------------------------------------------------------------- | --------------------------------------------------- |
| Lower/Typical/Higher selector in result, default Typical      | Implement after gates 1-2                           |
| p10/p90, slider, B25075-derived tiers                         | Reject: coarse bins, no MOE                         |
| Tier control on entry form                                    | Reject: breaks empty start                          |
| Tier applied to Nearby                                        | Defer: nearby stays typical-basis, disclosed        |
| Labels Lower-priced / Typical (median-priced) / Higher-priced | Adopt; never starter/family/luxury/cheap/affordable |
| Tier claims on place pages/SEO                                | Defer until backtest passes                         |
| Sample-fallback tiers                                         | Reject: seeds have no quartiles; hide selector      |

### Gates before display

1. Donray reclassification (blocking, legal): settled rule says
   context never affects the verdict. A tier selector is defensible
   only reclassified in writing as a user-selected home scenario,
   like editable price. This is Donray's call.
2. Quartile backtest: trend 2015-2019 B25076/B25078 with the frozen
   hybrid against 2020-2024 quartiles, mirroring the median method
   check. No accuracy claim from it.
3. Per-place both-or-none gate in `shared/price-tiers.ts`: both
   tiers present, uncapped, relative MOE at most 30% (wider-range
   label above 15%), ordering holds, sentinels suppressed. Never a
   county/state tier under a place name.
4. Artifact-first designer control in the result provenance slot;
   headline, provenance, share, and print name the tier when
   non-typical; 44px targets, reserved geometry, zero shift.
5. Tier and your-price mutually exclusive with a status line, never
   silent; nearby discloses typical basis when tier is non-typical.

This slice ships the gate code, harness core, tests, and this
record. It wires nothing into the result and changes no verdict,
label, or launch state.

Update Jan 2, 2027: both gates cleared. Donray reclassified
tiers as a verdict-changing user scenario, and the quartile
backtest plus pool coverage measurement are recorded in
`price-tiers-ux.md` (88.6% of places available, backtest median
absolute drift about 5%, no signed drift, no accuracy claim).
The selector is wired in the result with snapshot v4 tier
prices; typical golden unchanged.

## First deed dataset (Jan 2, 2027)

`data/validation-evidence.json`, built by
`scripts/build-validation-evidence.ts`. Aggregates only, allowlisted
fields, raw rows never persisted, n>=30, tuning places excluded
from the primary summary.

- Connecticut OPM (public domain), list year 2024 residential,
  no non-use code: 21 matched pool places. Signed median offset
  -3.43%, median absolute difference 7.12%, p90 13.15%,
  81.0% within 10%, 100% within 20%.
- Allegheny County via WPRDC (CC0), 2025 VALID SALE, Pittsburgh
  wards aggregated, ambiguous Indiana township excluded: 31
  matched places (30 primary). Signed median -4.86%, median
  absolute 5.33%, p90 19.97%, 73.3% within 10%, 90.0% within
  20%. Limitation: no property-type field, so non-residential
  valid sales are included; never describe as home sales only.
- Combined primary: 51 places, signed median -4.58%, median
  absolute 6.76%, p90 17.56%, 76.5% within 10%, 94.1% within
  20%. Tool-only MOE band has only 2 places; no band claim.
- Reading: modelled prices sit a few percent below recorded sale
  medians in this sample, consistent with the estimand gap
  (owner stock vs transacted homes) plus nowcast timing. This is
  a label/range finding. No correction factor is fitted, and no
  national accuracy percentage is claimed. Sample is two
  jurisdictions, not a national probability sample.
- HMDA county track blocked this pull: FFIEC snapshot LAR CSV
  served "File not found" for 2024/2025 on Jan 2, 2027, and the
  Data Browser aggregations API returns loan-amount sums, not
  property-value medians. Next: Data Browser CSV export per state
  with allowlist streaming, or static file restoration. Cook
  County stays excluded pending licence clarification; Maryland
  stays a labelled last-transfer sample only.

### Correction and HMDA county track (Jan 2, 2027)

The HMDA blocker above was wrong: the static file lives at
`files.ffiec.cfpb.gov/static-data/snapshot/2025/2025_public_lar_csv.zip`
(backend agent found it; sha256 recorded in the evidence file).
Pulled and aggregated allowlist-only: originated home purchase,
principal residence, 1 unit, site-built, first lien, non-business,
property value over $10,000. 13,543,606 rows in, 2,254,234 kept,
2,181 counties at n>=50 against pool county modelled prices.
Signed median -10.70%, median absolute 11.29%, p90 about 30.8%,
45.6% within 10%, 74.6% within 20%.

Reading with the deed track: both sale tracks sit above the
modelled owner-stock median, HMDA more so (financed, site-built,
single-unit purchases skew newer/pricier than the stock; $10k
midpoint binning disclosed). This is the pre-registered estimand
offset, larger at county level. It does not support an accuracy
percentage or a fitted correction. It does support a label/range
review before launch, and the tool-only MOE band remains
unvalidated. Connecticut same-name town/place matches are a
separate stratum, not exact place boundaries.

## Label/range review and sensitivity presets (Jan 2, 2027)

Panel: PM, designer, legal, backend, marketing. Unanimous: change
the words, not the numbers. No correction factor, no asymmetric
range shift, no widening constant fitted on the validation sample;
any of those needs a second holdout with a pre-registered rule.
The displayed range is ACS survey MOE propagated through the
trend; held-out medians fell inside it for 41.2% of deed places
and 17.9% of HMDA counties, so it must never read as a likely
sale-price band.

Shipped copy: result, share, breakdown, place stat, assumptions,
methodology, disclaimer, and guide name the figure the modeled
median value of owner-occupied homes, all sizes and types, not a
listing or median sale price, with "homes that sell can cost
more" at point of use. The range is the survey range for the
median estimate, not a range of sale prices. Methodology carries
the scoped validation disclosure (-4.6% deed, -10.7% HMDA, not a
national accuracy rate); no percentages on result, share, print,
or place pages. Quality label aligned to the ratified 15% band
(shared/quality-label.ts; was 7.5%, labeling 51.9% of the pool
"wider than other places"; at 15% it is 15.2%). Runtime derives
the label from relative MOE, so no reseed is needed; Hamburg
(8.75%) now reads "Modeled estimate." County/state fallback
labels unchanged. Duplicate "Modeled estimate" in the source
line removed.

Sensitivity presets decision table:

| Preset | Verdict | Gate |
| --- | --- | --- |
| Rate 1 point lower/higher | Adopt, V1.x first | Post-launch baseline (8 weeks or 1,000 verdicts, later) and assumptions opens at least 10% of verdicts or Stretch/Over at least 40% |
| Price 10% lower/higher, basis named | Adopt with rate | Same gate; symmetric scenario, not a forecast, not the HMDA offset rounded |
| Modeled/survey range low/high as price scenarios | Reject | MOE endpoints are uncertainty about the median estimate, not sale-price scenarios; supersedes the preset named in future-gates.md |
| Down-payment presets | Defer | Sensitivity shipped and used; comprehension check; cash/PMI interaction resolved first |
| Combined scenarios, sliders, forecasts | Reject | One variable at a time, presets only |

Panel did not pass building presets now: the traffic gate is
unmet pre-launch with analytics off. When built: "What changes
this?", scenarios not forecasts, deltas only, original verdict
focal and unchanged, nearby not recomputed and says so, share
and print carry the original only, artifact-first desktop/390.

## Redfin Data Center track (Jan 2, 2027, #131)

Panel: PM, designer, legal, backend. Donray approved the weekly
refresh concept and the freshness label; deep research found
Redfin Data Center median sale price aggregates (city rolling
3-month, county monthly, ZIP) free for non-commercial use with
attribution, permission needed if monetised.

| Decision                                  | Verdict                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add Redfin as a separate validation track | Adopt: city + county median sale price vs modelled medians, launch places reported separately, tuning places excluded from the primary city summary                                                                                                                                                     |
| Legal gate                                | Non-commercial internal validation only, attribution to Redfin in the evidence record. Culdei has no ads, affiliate links, or paid placements today. If monetization ever starts, this track (script, evidence file, summaries) must be removed unless Redfin gives written commercial permission first |
| Storage                                   | Summary aggregates only (signed median, median absolute, p90, within 10/20%, match counts, period, file hash). Raw rows are streamed and never persisted; no per-place Redfin medians are stored or displayed; no redistribution                                                                        |
| Blending / claims                         | Never blended with deed/HMDA tracks, never fed into the model, no accuracy claim. Estimand gap (owner stock vs transacted homes) and timing gap (modelled through 2025 vs latest Redfin period) disclosed wherever results are recorded                                                                 |
| Outbound links                            | Unchanged: Redfin links stay excluded under the settled link matrix; attribution is text only                                                                                                                                                                                                           |
| Suppression                               | Homes sold >= 30, latest published period per region, name+state match, duplicate pool keys excluded                                                                                                                                                                                                    |

Implementation: parser and legal-gate constants in
`server/utils/validation.ts` (`parseRedfinMedianCsv`,
`createRedfinMedianParser` for streaming the bulk files,
`redfinRegionKey`), streaming builder in
`scripts/build-redfin-validation.ts`, fixture tests in
`tests/unit/freshness-redfin.test.ts`.

Blocker, recorded honestly Jan 2, 2027: the bulk download attempt
(city file about 1.75 GB, county about 227 MB, latest period
ending Nov 30, 2026 per the published file headers) did not
complete in this run: the download approval timed out and the
connection failed before transfer. No Redfin results are claimed
until the builder runs to completion and writes
`data/redfin-validation-evidence.json`. The track therefore does
not clear the held-out gate, and the gate language above is
unchanged. Next step is one approved run of the builder; it
streams, hashes, and stores aggregates only.
