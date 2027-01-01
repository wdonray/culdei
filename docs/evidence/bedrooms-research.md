# Bedrooms/baths input research (#187, Jan 1, 2027)

Research only. No code, form, or calculation change is authorized by
this document. Five agent perspectives (PM, designer, backend/data,
marketing, legal) plus primary-source checks. Trigger: a real user
test in Hamburg, NJ where a $30,000 budget typo (real budget $3,000)
and $170,000 cash produced "Comfortable" at $3,269/month and $35,108
cash needed on sample data, while the user's actual target (4-bed /
2-bath near Hamburg/Vernon/Newton/West Milford) listed around
$610,000 median excluding luxury, with a personal 35%-down rule
implying about $232,000 cash. First reaction: "So is this site not
accurate?" Donray challenged whether adding bedrooms/baths would
reduce accuracy and invent confusion, and whether prior suggestions
were backed by agent research. They were judgment; this is the
research.

## Answer in plain English

Yes, it is a risk. A bedroom selector would make the answer look
personalized to a 4-bedroom home while the underlying number is a
regional ratio applied to a town median. That is the same trust
failure as the test, repeated with more confidence. Bathrooms have
no usable local data at all. The honest fixes are labels, an
editable price, a budget sanity hint, and surfacing the range we
already model. Bedrooms are deferred behind evidence gates;
bathrooms are rejected.

## What the data actually supports

- **No ACS place table gives median home value by bedrooms.**
  Exhaustive scan of 2024 ACS 5-year variable metadata (detailed,
  subject, profile): bedroom concepts are counts (B25041, B25042
  tenure by bedrooms, B25137) and median *rent* by bedrooms
  (B25031, renter universe). Value concepts are B25075 (value bins),
  B25076/77/78 (quartiles/median, all owner-occupied), and value by
  age/mortgage/units/income. No value-by-bedrooms cross-tab exists
  at any geography. No ACS summary variable mentions bathrooms;
  PUMS `BATH` is only bathtub/shower yes/no.
- **PUMS can compute a bedroom ratio, at PUMA geography only.**
  `VALP` (owner-estimated value), `BDSP`, `WGTP` plus 80 replicate
  weights. PUMAs hold at least 100,000 people; Sussex County is its
  own PUMA. Computed from 2020-2024 5-year PUMS (owner-occupied,
  inflation-adjusted): Sussex all-owner median about $365,000
  (n=3,170; published county median $369,400), 4-bedroom median
  about $463,000 (n=875), ratio **1.270, 90% CI [1.211, 1.328]**.
  New Jersey statewide ratio 1.215. Detached-only Sussex 1.212.
  Specification spread (about 0.08) exceeds sampling error:
  geography and structure choices move the answer 5-8% before
  place-level transport error, which is unmeasured.
- **The bedroom factor closes only about 40% of the Hamburg gap.**
  $363,500 modelled typical price times 1.270 is about $462,000,
  still 1.32x below the $610,000 listing comparator. The residual
  is mostly comparator mismatch: Hamburg's ACS base median is
  $280,900 ± $24,577 over a stock that is 44% 2-bedroom, 36%
  3-bedroom, only 15% 4-bedroom owner units and 39% detached,
  while $610,000 is current asking prices for 4-bed/2-bath homes
  across pricier neighboring towns, inventory-selected and
  lingering-listing biased. Stacking bedroom × bath × detached
  factors to manufacture closeness double-counts correlated size
  and quality proxies.
- **AHS cannot support place-level bathrooms.** The American
  Housing Survey collects full/half baths, bedrooms, and value,
  but public geography is national, division, top-15 metros, and
  selected states (2023 excludes New Jersey). No county, place, or
  PUMA estimate is possible.
- **Accuracy cost if adopted now:** +27% price for a 4-bedroom
  selection is roughly +$496/month principal and interest at 20%
  down, 6.5%, 30 years, easily flipping the verdict, on total
  uncertainty (sampling about ±5%, specification/transport
  ±8-10% or more) wider than the displayed range logic. Applying
  a PUMA ratio to a place median also commits an ecological
  fallacy: the place median already reflects its own bedroom mix.
  There is no place-level truth by bedrooms to backtest against,
  and held-out sale-price validation is already an open gate in
  `modelled-price.md`.

## Competitor and search patterns

- No major affordability calculator (NerdWallet, Zillow, Redfin,
  Realtor.com, Bankrate, SmartAsset) asks bedrooms or baths. They
  solve a max price from income/debts/down payment, or take home
  price directly. Bedrooms are a listing-search filter; portals
  keep the two separate.
- Bedroom search intent is listing-led: aggregators and agent
  pages with MLS or ZHVI-by-bedroom data Culdei has excluded or
  does not hold. There is no observed bedroom-affordability-verdict
  intent to capture.
- Cash intent is "cash to close" (down + closing + reserves,
  itemized). One unexplained "cash needed" number invites misread
  against loan minimums or personal rules.
- Equity/exit intent is a separate query class (net proceeds,
  stress tests), secondary to affordability.

## Decision table

| Proposal | Verdict | Order | Why / evidence | Accuracy cost | Confusion risk |
| --- | --- | --- | --- | --- | --- |
| Bedrooms input affecting price/verdict | **Defer** behind evidence gates | V1.x research | No ACS place source; PUMS PUMA ratio 1.270 closes only ~40% of Hamburg gap; no competitor does it in affordability | High: ±8-10%+ unvalidated swing on headline | High: reads as "price of a 4-bed here" |
| Baths input | **Reject** | Never as price input | No local source; AHS geography national/metro only; PUMS has no bath count | Unsubstantiable | High: false precision |
| Typical-home label | **Adopt, strengthen** | First | Label must carry qualifier: median-priced owner home, all sizes/types, modeled, not a listing, with range/source/vintage adjacent. Bare "typical" caused the misread | None; reduces claim risk | Low |
| Minimum-cash label | **Adopt concept, reject bare label** | First | "Cash needed to buy" plus composition line (down % + closing + reserve). "Minimum cash to close" alone reads as recommended/sufficient and hides reserves not paid at closing | None | Low with composition; medium-high bare |
| Budget/cash sanity hint | **Adopt, non-blocking** | First | Typo caused false "Comfortable." Soft hint with yearly equivalent and extra-zero check, reserved space, never blocks or judges | None | Low soft; high if modal |
| Editable price | **Adopt** in result/Assumptions, not entry | First slice | Competitor norm; honest bridge to the $610k the user actually faces; provenance label switches to "Your price" with reset; nearby stays modelled basis and says so. Pair with lifting the 20% down-payment cap so a 35%-down plan is expressible | None; user-owned input | Medium; state must travel with verdict |
| Price range | **Adopt surfacing** | First | Already modelled from MOE; promote next to price, rounded, called modeled range, not likely range or listing min/max | None | Low-medium |
| Price tiers (ACS distribution) | **Research, then build if gates pass** | After trust slice | B25075 percentile tiers are the legitimate substitute for bedrooms; plain percentile labels only, never starter/family/luxury; per-tier MOE gates | Medium until gated | Medium-high if named as home types |
| Equity/exit panel | **Defer panel; adopt equity-at-purchase line** | Second | Loan amount and share owned are pure arithmetic. Full sell-clear/stress panel is advice-adjacent, needs selling-cost and price-change assumptions, and Donray's 35% rule is a personal scenario, not a default. If built: factual, editable selling-cost %, no pass/fail, no score, point-of-use disclaimer | Low for line; medium for panel | High as fifth tab/third axis; medium disclosed in Cash |

## Guardrails if bedrooms are ever revisited

Bedrooms only, never baths. Optional user-selected scenario,
collapsed disclosure, default typical home unchanged. PUMA factor
shrunk toward state factor for small samples, normalized for place
bedroom mix, range widened by ratio CI plus transport allowance,
labeled modeled from regional data, suppressed when cells are
thin. Only after bedroom-stratified held-out sale validation.
Neutral labels ("4 bedrooms"), no household or occupancy questions,
no family/starter copy, uniform math, nearby order by modelled
cost only.

Settled-rule note (legal): `.agents/legal.md` says context never
affects verdict, nearby order, or pricing. A bedroom/tier input is
defensible only reclassified in writing as a user-selected home
scenario like editable price. That amendment is Donray's call
before any such build.

Cheaper confusion fix available now: local stock context next to
the modelled price, for example that the typical owner home in
Hamburg is 2-3 bedrooms and the median covers all owner homes, not
4-bedroom listings (B25042 shares, gated like other figures).

## Sources

- ACS variable metadata: https://api.census.gov/data/2024/acs/acs5/variables.json
- ACS tables B25042/B25075/B25077: https://data.census.gov/table/ACSDT5Y2024.B25042 and table-based summary files under https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/
- PUMS dictionary, user guide, topcodes, bulk file: https://www2.census.gov/programs-surveys/acs/tech_docs/pums/data_dict/PUMS_Data_Dictionary_2020-2024.txt , https://www2.census.gov/programs-surveys/acs/tech_docs/pums/2020_2024ACS_PUMS_User_Guide.pdf , https://www2.census.gov/programs-surveys/acs/data/pums/2024/5-Year/csv_hnj.zip
- AHS geography limits: https://www.census.gov/help/topics/faq.what-is-the-smallest-unit-of-geography-identified-in-the-ahs.html
- Owner-estimate bias: https://www.federalreserve.gov/econres/notes/feds-notes/comparing-model-based-estimates-with-owner-occupant-estimates-20181011.html
- Competitors: https://www.nerdwallet.com/mortgages/calculators/how-much-house-can-i-afford , https://www.redfin.com/how-much-house-can-i-afford , https://smartasset.com/mortgage/how-much-house-can-i-afford
- CFPB down payment/closing/cushion: https://www.consumerfinance.gov/owning-a-home/prepare/determine-your-down-payment/
- FTC substantiation/disclosures: https://www.ftc.gov/business-guidance/resources/advertising-faqs-guide-small-business
- Census citation/API terms: https://www.census.gov/about/policies/citation.html , https://www.census.gov/data/developers/about/terms-of-service.html
- Form/calculator UX: https://developer.apple.com/design/human-interface-guidelines/entering-data , https://www.nngroup.com/articles/recommendations-calculator/ , https://service-manual.nhs.uk/design-system/components/hint-text
