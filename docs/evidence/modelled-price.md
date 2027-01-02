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
- ACS multiyear dollar values are inflation-adjusted to the final
  period year with R-CPI-U-RS annual averages, but reported home
  values joined that treatment only starting with the 2022
  releases; earlier 5-year home values pool unadjusted nominal
  reported values. A 5-year estimate remains a period estimate.
  Sources: Census user note 2023-07,
  https://www.census.gov/programs-surveys/acs/technical-documentation/user-notes/2023-07.html
  and https://www.census.gov/help/topics/faq.are-dollar-estimates-adjusted-in-acs-multiyear-tables.html
- Purchase-Only HPI coverage excludes, by construction, cash sales, FHA/VA and
  other government-insured loans, loans above the conforming limit, and
  non-single-family properties. Expanded-Data HPI adds FHA transactions and
  county recorder records but is published for states/divisions/nation, not as
  the county series. Same FHFA FAQ as above.

## Provisional method (builders may code behind the gate)

1. Base: ACS 5-year median home value for the place, with estimate, 90% MOE,
   vintage, and GEOID stored per place.
2. Trend (ratified Jan 1, 2027, #123 slice 2; pending display-gate
   change, interim midpoint still in runtime evidence): multiply by the
   period-average hybrid factor. Census adjusts reported home values to
   final-year dollars only from the 2022 releases
   (https://www.census.gov/programs-surveys/acs/technical-documentation/user-notes/2023-07.html),
   so a 5-year median is a period estimate whose final year is a unit of
   account, not a price-level date. The factor to a current year is
   HPI(current) over the mean of the five period years' HPI levels each
   scaled by R-CPI-U-RS final/year; between vintages it is the ratio of
   period levels, with no CPI scaling for pre-2022 vintages. Store the
   annual index values, CPI factors, and years; never store only the
   result. Multi-county places weight county HPI growth by
   owner-occupied units per place-county part (ACS B25003), base-vintage
   weights for backtests and current-vintage weights for current
   estimates; never pick one county. Evidence and sensitivity:
   `docs/backend/source-snapshot.md` slice 2.
3. Label every output a modelled estimate with source and date. The ACS base
   is owner-estimated value of owner-occupied units; the HPI trend reflects
   repeat transactions on conforming single-family properties. That mismatch
   is disclosed, not hidden: the result is a planning estimate, not a market
   price, appraisal, or listing price.

## Gates (machine-readable in `data/evidence-gates.json`)

Ratified Jan 1, 2027 by backend + PM + legal on the 45-place
evidence in `data/launch-evidence-snapshot.json` (#123): one
uncertainty gate, the relative margin of error.

- Relative MOE `= MOE90 / estimate`, on the current ACS vintage.
  - `<= 0.15`: eligible for a launch place page if all other gates pass.
  - `0.15 < relative MOE <= 0.30`: tool-only, wider-range quality label.
  - `> 0.30`, missing MOE, or missing/suppressed county HPI: excluded from
    place pages; tool-only only if PM/backend/legal explicitly keep it with
    the wider-range label, otherwise excluded. Never silently substitute a
    neighboring county, state HPI, or a guessed value.
- Coefficient of variation `CV = (MOE90 / 1.645) / estimate` is a
  recorded diagnostic only, not a gate. At the same numeric
  thresholds CV is looser by the 1.645 factor: a place with a 20%
  MOE would pass a CV publish band while its 90% interval is plus
  or minus a fifth of the estimate. The displayed range propagates
  the MOE itself, so gating on relative MOE keeps the gate and the
  range from disagreeing.
- Why no loosening: on the same current vintage all 45 places pass
  both formulas with wide margin (CV 0.40% to 5.32%, relative MOE
  0.67% to 8.75%, zero band disagreements), so the distribution
  gives no evidence that either threshold is too strict for launch
  candidates. The thresholds bind only for small places, which is
  where the stricter formula matters. Backtest error in this
  sample is not sorted by uncertainty: the highest-CV place
  (Hamburg) sits near the median error, and the largest error
  (Buffalo, -17.45%) has a CV of 2.02%. Uncertainty gating is a
  precision label, not an error predictor, and must not be sold
  as one.
- County HPI must be the true county series for the place's county. A metro,
  state, or division index may be shown only if labeled as such and the place
  is tool-only. Multi-county places use the ratified owner-occupied-unit
  weighted county index (slice 2); a missing part weight, or missing HPI
  for parts above 100 bps cumulative weight share, blocks the place.
- Rural/small places (Hamburg-class) default to tool-only regardless of
  uncertainty band until PM, marketing, and legal re-ratify with the
  evidence in hand.
- Thresholds 0.15 / 0.30 are planning cutoffs chosen for this gate, not
  Census-published reliability grades.

## Blocked

- The county HPI rerun now covers the six sample seed places
  (`data/source-snapshot.json`) and the 44 launch candidates plus
  Hamburg (`data/launch-evidence-snapshot.json`), both
  non-displayed: 45 of 45 backtested under the weighted index
  (12 multi-county), interim midpoint median absolute error
  5.11%, p90 14.20%, max 18.76%, signed median -3.63% against the
  non-overlapping 2020-2024 ACS median; ratified period-average
  hybrid signed median -0.80%, median absolute 3.91%, max 15.19%
  on the same places. No displayed place-level modelled price,
  including the Hamburg seed values already in the repo, is
  verified or changed by either slice, the hybrid is a pending
  display-gate change, and no candidate is launch-ready.
- No validation against held-out sale prices has been done yet.
  Triangulated harness and exact next sources are pre-registered in
  `docs/evidence/validation-and-price-tiers.md` (#131). The
  error distribution above is a method check against a later ACS
  survey estimate, not an accuracy claim; do not publish accuracy
  percentages from it.
