# Modelled price: ACS + FHFA validation limits (#118)

## Verified (primary sources, checked 2026-12-31)

- ACS estimates are survey estimates with published margins of error at 90%
  confidence. Rural and small places rely on 5-year estimates; smaller samples
  mean larger margins of error, and 5-year estimates are less current because
  they pool five years of data. Consecutive 5-year releases overlap, so they
  must not be treated as independent yearly observations.
  Source: U.S. Census Bureau, _Understanding and Using American Community
  Survey Data: What Users of Data for Rural Areas Need to Know_ (2020 update,
  ch. 2): https://cdn.www.census.gov/content/dam/Census/library/publications/2020/acs/acs_rural_handbook_2020_ch02.pdf
- The FHFA HPI is a weighted repeat-sales index of price _change_, not a price
  level. The flagship Purchase-Only index uses purchase transactions with
  mortgages purchased or securitized by Fannie Mae or Freddie Mac. The Annual
  HPI used for very small geographies (counties, ZIP codes, census tracts)
  uses All-Transactions data (adds refinance appraisal values) and, in FHFA's
  own words, "should be considered developmental."
  Source: FHFA, _House Price Index Frequently Asked Questions_:
  https://www.fhfa.gov/faqs/hpi
- Purchase-Only HPI coverage excludes, by construction, cash sales, FHA/VA and
  other government-insured loans, loans above the conforming limit, and
  non-single-family properties. Expanded-Data HPI adds FHA transactions and
  county recorder records but is published for states/divisions/nation, not as
  the county series. Same FHFA FAQ as above.

## Provisional method (builders may code behind the gate)

1. Base: ACS 5-year median home value for the place, with estimate, 90% MOE,
   vintage, and GEOID stored per place.
2. Trend: multiply by FHFA annual county HPI(year) / HPI(ACS period midpoint
   year). Store both index values and years; never store only the result.
3. Label every output a modelled estimate with source and date. The ACS base
   is owner-estimated value of owner-occupied units; the HPI trend reflects
   repeat transactions on conforming single-family properties. That mismatch
   is disclosed, not hidden: the result is a planning estimate, not a market
   price, appraisal, or listing price.

## Gates (machine-readable in `data/evidence-gates.json`)

- Coefficient of variation `CV = (MOE90 / 1.645) / estimate`.
  - `CV <= 0.15`: eligible for a launch place page if all other gates pass.
  - `0.15 < CV <= 0.30`: tool-only, wider-range quality label.
  - `CV > 0.30`, missing MOE, or missing/suppressed county HPI: excluded from
    place pages; tool-only only if PM/backend/legal explicitly keep it with
    the wider-range label, otherwise excluded. Never silently substitute a
    neighboring county, state HPI, or a guessed value.
- County HPI must be the true county series for the place's county. A metro,
  state, or division index may be shown only if labeled as such and the place
  is tool-only.
- Rural/small places (Hamburg-class) default to tool-only regardless of CV
  until PM, marketing, and legal re-ratify with the rerun evidence in hand.
- Thresholds 0.15 / 0.30 are provisional planning cutoffs chosen for this
  gate, not Census-published reliability grades. Re-ratify them against the
  actual CV distribution in the county rerun before data freeze.

## Blocked

- The true county HPI rerun has now been run for the six sample seed
  places only, as a non-displayed snapshot and backtest
  (`docs/backend/source-snapshot.md`): five single-county places
  backtested within the 20% downgrade band against the non-overlapping
  2020-2024 ACS median, and Bethlehem is blocked as a multi-county
  place. No displayed place-level modelled price, including the
  Hamburg seed values already in the repo, is verified or changed by
  that slice.
- No validation against held-out sale prices has been done. Do not claim
  accuracy percentages until a rerun reports error by CV band and by
  rural/metro class.
