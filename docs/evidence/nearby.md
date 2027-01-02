# Nearby lower-cost method evidence (#128, BE-007)

Jan 1, 2027 slice. Non-displayed evidence only: runtime still
serves the labeled sample seeds, the displayed Hamburg nearby list
is byte-identical (golden-locked in `tests/nearby-evidence.test.ts`),
no place status changes, and no launch, spending, AWS, or Realtor
step is involved. Machine-readable record:
`data/nearby-evidence.json`, built by
`scripts/build-nearby-evidence.ts` from free public files cached
outside the repo (origin URLs, SHA-256, and row counts in the
snapshot). Pure method constants and math:
`server/utils/nearby-evidence.ts`; ordering and adaptive radius:
`server/utils/nearby.ts`.

## The candidate-universe problem, measured

Nearby among the 45 evidence places alone is not a product. With
the method below, only 1 of 45 origins finds three places at least
$50/month lower within 100 miles among the other 44 evidence
places, and none within 75 miles. The pool therefore expands to
all qualifying ACS places nationally; the radius makes it local.

## Ratified method

- Pool: active incorporated places only (Census Gazetteer 2024
  `FUNCSTAT` A, plus B partially consolidated and F
  consolidated-government balance entities; internal-point
  coordinates `INTPTLAT/INTPTLONG`), valid ACS 2020-2024 B25077
  median (not suppressed or top-coded), relative MOE at most 30%
  (the tool-only band ceiling), at least 500 owner-occupied units
  (ACS B25003), a computable modelled price, and resolved tax and
  insurance anchors. B adds Baton Rouge and Lafayette, LA (#123);
  F keeps featured Indianapolis and Nashville covered. Funnel:
  32,333 gazetteer places, 19,475 incorporated A+B+F, 18,602 valid
  median, 14,924 within the MOE gate, 7,738 at the unit floor,
  7,579 with a modelled price and anchors. The 159 places lost at
  the modelled-price step have missing county HPI beyond the
  ratified 100 bps dropped-share rule or no place-county parts;
  they are excluded, never assigned a substitute county.
- Modelled price: the ratified hybrid. ACS 2020-2024 median
  trended to FHFA county HPI 2025 over the period-average level,
  county growth weighted by owner-occupied units per place-county
  part (`docs/backend/source-snapshot.md` slice 2). Same method
  for origin and candidates, so no place is compared on a
  different vintage.
- Tax anchor: ACS B25103 median real estate taxes paid, place
  when its relative MOE is at most 15%, else county (owner-unit
  weighted across counties, labeled `county-weighted`), state,
  national. Insurance anchor: ACS B25141 with-mortgage
  interpolated median, place when the median-bin count relative
  MOE is at most 30%, else the same fallback chain. Both are the
  ratified seed methods from `assumptions.md`; dollar-year
  trending for the anchors is still an open display blocker and
  applies equally to every place here.
- Monthly comparison basis, identical for every place: modelled
  price with 20% down (PMI zero by the CFPB/Fannie Mae boundary,
  so PMI cannot distort ranking), 30-year term, 721 bps rate as a
  fixed scenario constant (the sample editable estimate, not a
  stored published rate), maintenance 150 bps of price per year,
  plus the tax and insurance anchors. Utilities and HOA are
  excluded, matching the owning-before-utilities total. This
  scenario ranks places; a displayed list must recompute deltas
  from the user budget, cash, and rate through the same ordering.
- Cost-driver explanation fields per row: price (principal and
  interest), tax, insurance, PMI, and maintenance deltas in cents
  per month, summing exactly to the total delta. Tax is often the
  story: for Hamburg, Matamoras, PA is $736/month lower, of which
  tax is -$366 and price -$299. A price-only ranking would hide
  that, which is why price-only was rejected (see sensitivity).
- Distance: haversine great-circle miles between gazetteer
  internal points. Copy must say miles away, never minutes; this
  is not drive time.
- Selection: adaptive radius 10/25/50/75/100 miles, widening only
  until at least three places at least $50/month lower are inside
  (`maxDeltaCents` in `selectNearby`; unset keeps runtime
  behavior). Three shown first, up to two reserves from the same
  radius (existing cap of five). The radius never widens solely
  to fill reserves: widening would let far cheaper places displace
  close shown rows, which is the opposite of nearby. Ordering is
  monthly delta, then distance inside a $25 similar-cost band,
  then relative MOE, then GEOID. Cross-state rows carry the
  neutral note "Different state. Property tax and closing costs
  can differ."

## Coverage (45 origins: Hamburg plus 44 candidates)

Origins with at least three places at least $50/month lower,
expanded pool: 35 of 45 within 25 miles, 43 within 50, 44 within
75, 45 within 100. Any-lower (no $50 threshold) is barely
different: 36/44/44/45, so the $50 threshold costs almost no
coverage and keeps barely-cheaper noise out of the list. Under
the adaptive radius every origin shows three rows: radius 10
miles for 10 origins, 25 for 25, 50 for 8, 75 for 1 (Detroit),
100 for 1 (Las Vegas, whose lower-cost places are across the
Arizona line). All 31 proposed launch-set places show three rows
with none exhausted. Thirty origins fill all five rows, seven
have four, eight have exactly three.

Hamburg (tool-only, shown for method proof): radius 25 miles,
scenario owning $3,054/month at 20% down (not the displayed
sample basis). Nearby: Matamoras, PA, 16.4 miles, -$736/month;
Port Jervis, NY, 17.0 miles, -$410/month; Franklin, NJ, 2.9
miles, -$119/month. No reserves inside 25 miles at the $50
threshold.

## Sensitivity

- Owner-unit floor: 250 units gives a 9,940-place pool and the
  same 43 of 45 coverage at 50 miles; 1,000 units gives 5,470
  places and 42 of 45; 2,500 gives 3,174 places, 35 of 45, and
  one exhausted origin. The 500 floor keeps rural boroughs like
  Matamoras (786 owner units) eligible without admitting the
  noisiest tiny places, and coverage is flat between 250 and 500,
  so the choice is not load-bearing.
- Census-designated places included (FUNCSTAT A+B+F or S): pool
  11,229, coverage 38/44/45/45, adaptive radius tighter. Excluded
  in this version anyway: CDP boundaries are statistical, lake
  and seasonal CDPs dominate cheapest lists near Hamburg on
  second-home medians, and a CDP has no municipal identity for a
  place page. Large suburban CDPs are the known cost of this
  rule and need a ratified inclusion rule before display; the
  sensitivity numbers say coverage does not depend on them.
- Scenario variants, shown-three overlap with the base list:
  3% down with the ratified PMI matrix keeps the same shown set
  for 42 of 45 origins (131 of 135 rows); rate minus 100 bps
  changes nothing, plus 100 bps changes one row. Price-only
  drivers (ignoring tax and insurance) keep the same set for only
  32 of 45 (111 of 135 rows), confirming tax and insurance belong
  in the basis, especially across state lines.

## Decision table

| Decision                                                                                                         | Who                     | Why                                                                                                                                              | Implementation effect                                                                        | Blockers                                             |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Expand the pool to all qualifying ACS places; evidence-only nearby is measured unusable                          | Backend + PM            | 1 of 45 origins finds three lower-cost evidence places at 100 miles; expanded pool gives 45 of 45 under the adaptive radius                      | `scripts/build-nearby-evidence.ts`; pool funnel in the snapshot                              | Display wiring behind the existing display gate      |
| Active incorporated places only; CDPs excluded in this version                                                   | PM + Legal + Backend    | Uniform geography-type rule; CDP medians near Hamburg reflect seasonal lake communities, and CDPs have no municipal place-page identity          | `FUNCSTAT` A+B+F filter; CDP-included sensitivity recorded                                   | Ratified rule for large suburban CDPs before display |
| Relative MOE at most 30% and at least 500 owner-occupied units for pool eligibility                              | Backend + PM            | 30% is the ratified tool-only ceiling; coverage is flat from 250 to 500 units and falls by 2,500, so 500 excludes noise without costing coverage | Constants in `server/utils/nearby-evidence.ts`                                               | Recheck when small-place coverage is proposed        |
| Full owning-cost basis with tax and insurance anchors, fixed 20%-down scenario                                   | Backend + PM + Designer | Price-only ranking changes the shown set for 13 of 45 origins and hides the tax driver users ask about; one scenario keeps places comparable     | `monthlyOwningCost` and `costDriverDeltas`; driver fields per row                            | Displayed deltas must recompute from user inputs     |
| At least $50/month lower to be listed; adaptive radius; reserves never widen the radius                          | PM + Designer + Backend | Any-lower coverage is nearly identical, so the threshold is free honesty; widening for reserves would displace close rows with far ones          | `maxDeltaCents` option in `selectNearby`, default behavior unchanged                         | None in this slice                                   |
| Cost and distance are the only ranking inputs; no demographic, crime, school, score, grade, or steering language | Legal + PM              | Fair-housing guardrail: nearby must never steer; context never changes order                                                                     | Snapshot carries no banned fields, enforced by test; cross-state note is the only annotation | Legal copy review at display wiring                  |

## Blockers before display

The existing display gate applies unchanged: Census and FHFA
attribution placement, dollar-year trending for tax and insurance
anchors, held-out sale-price validation, DynamoDB provisioning
approval (#141), and recomputing deltas from user inputs. Plus
nearby-specific: a CDP inclusion rule, straight-line distance
copy, and designer review of the driver explanation presentation
under the artifact-first loop. Ticket #128 stays open.

## Expansion implementation (Jan 1, 2027, #128)

The count-research decision (`nearby-count-research.md`) is
implemented. The snapshot now ships a per-origin candidate pool,
stratified by tier so cheap farther rows cannot crowd out
same-radius reserves: up to eight cheapest same-radius rows plus
up to eight cheapest farther-annulus rows (next radius step), by
the ratified order and regardless of the $50 scenario threshold,
so rows crossing the threshold under user inputs are already
shipped. Each origin also records `fartherRadiusMiles` and the
scenario farther tier (cap three) for golden checks. Hamburg:
radius 25, farther 50, scenario farther Bangor, PA; Honesdale,
PA; Monticello, NY, each over $1,100/month lower in the scenario,
appended under their own heading and never displacing Matamoras,
Port Jervis, and Franklin.

Runtime pins each real origin to its snapshot radius while deltas
recompute from user inputs, so tier boundaries never move when
inputs shift. Display enforces at least $50 less in both tiers,
same-radius cap five with exact-count show-more, then one
append-only farther tier cap three; the criteria subhead names
threshold, actual straight-line radius, and lowest-first order.
Threshold lowering and a radius control stay rejected. The pool
reaches live display only through the v2 seed reseed
(`evidence-2027-01-01-v2`, runbook in
`docs/backend/dynamodb-runbook.md`); before it publishes, runtime
serves the v1 rows with no farther button.
