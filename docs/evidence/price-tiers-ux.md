# Price tiers UX research and build decision (#187, Jan 2, 2027)

Panel: PM, designer, backend/data, marketing, legal. Donray
reclassified tiers as a verdict-changing user-selected home
scenario, like editable price: "if possible and gives a better
user experience sure." This record is the research gate from
`validation-and-price-tiers.md`; bedrooms stay deferred and
bathrooms rejected (`bedrooms-research.md`).

## Verdict: build, gated

| Question | Answer | Evidence |
| --- | --- | --- |
| Does a tier selector help? | Yes, in the result only | It answers the exact Hamburg misread ("typical is not the home I would buy") with published quartiles instead of a guessed size factor. Competitors solve a max price or take a price directly; none offers place quartiles, so this is differentiation, not imitation |
| Entry form? | No | Breaks empty start and asks a question users cannot answer before seeing the typical result |
| Labels | Lower / Typical / Higher segments, full names Lower-priced, Typical (median-priced), Higher-priced homes | Never starter, family, luxury, cheap, or affordable; price level is not size, bedrooms, quality, or condition, said at point of use |
| Default | Typical, always | The golden typical result is unchanged; a tier is an explicit scenario the user picks |
| Verdict gaming | Allowed, disclosed | Picking Lower to get a better verdict is the user's scenario, like entering a lower price. Headline, price line, share, print, and preview name the tier so a shared result cannot pose as typical |
| Your price | Mutually exclusive, status line | Entering a price in Assumptions replaces the tier and says so; clearing it returns to Typical. Never silent |
| Nearby | Stays typical modeled, says so | Nearby rows never inherit the origin tier; the nearby subhead discloses the typical basis when the origin is non-typical |
| Unavailable tiers | Selector hidden, no apology copy | Sample seeds, suppressed quartiles, and pre-tier snapshots show the typical result exactly as before |
| County/state fallback | Tiers under their own name when gated in | County and state quartiles are published for that geography; never a county tier under a place name |
| Place pages / SEO | No tier claims | Unchanged; tiers are a tool scenario, not page content |

## Pool coverage (measured Jan 2, 2027)

ACS 2020-2024 B25076/B25077/B25078 summary files joined to the
7,579-place pool, 2,402 counties, and 38 states in
`data/pool-evidence.json`, both-or-none gate in
`shared/price-tiers.ts` (present, uncapped, ordered, relative
MOE at most 30%; indexable band at most 15%):

| Geography | Total | Available | Indexable band | Tool-only band | Suppressed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Places | 7,579 | 6,715 (88.6%) | 4,809 (63.5%) | 1,906 | 864 (767 MOE over 30%, 97 sentinel) |
| Counties | 2,402 | 2,358 (98.2%) | 2,090 (87.0%) | 268 | 44 |
| States | 38 | 38 (100%) | 38 | 0 | 0 |

Availability falls as median MOE rises (places with median
relative MOE over 15%: 765 of 1,154 available), so suppression
concentrates exactly where the survey is weakest. That is the
honest behavior: no selector beats a noisy quartile. Tier
ratios across available places: lower/median p10 0.61, median
0.73, p90 0.81; higher/median p10 1.22, median 1.35, p90 1.56.
Hamburg modeled: lower $260,163, typical $336,153, higher
$453,430 (quartile times the same frozen trend factor as the
median, 11967 bps).

## Quartile backtest (gate 2)

Method: for gate-passing pool places, grow the ACS 2015-2019
quartile by the place's own median growth to ACS 2020-2024 and
compare with the published 2020-2024 quartile. This tests the
one assumption tier modelling adds: quartiles move with the
median trend factor. It is a method check on survey estimates,
not a sale-price accuracy claim, and no correction is fitted.
The 2019 vintage is nominal while 2020-2024 is inflation
adjusted; using the median growth ratio cancels that level
difference, leaving quartile ratio drift.

| Quartile | n | Signed median | Median abs | p90 abs | Within 10% |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lower (B25076), available | 6,687 | +0.72% | 5.45% | 16.62% | 74.1% |
| Lower, indexable band | 4,786 | +0.23% | 4.56% | 12.78% | 82.3% |
| Higher (B25078), available | 6,687 | +0.60% | 4.99% | 14.77% | 78.6% |
| Higher, indexable band | 4,786 | +0.77% | 4.34% | 11.98% | 85.0% |

Reading: no material signed drift; typical drift about 5% over
five years, smaller than the tier spacing itself (lower about
27% under typical, higher about 35% over). The held-out sale
tracks (deed -4.6% in 51 places, HMDA -10.7% in 2,181
counties) remain median estimand findings; they neither
validate nor invalidate quartiles, and no tier accuracy claim
is made anywhere.

## Competitor patterns

NerdWallet, Zillow, Redfin, Realtor.com, Bankrate, and
SmartAsset affordability tools take income, debts, and down
payment, or a home price directly, and solve a maximum price;
scenario tables vary rate, not place price level. Listing
portals keep price bands in search filters, separate from
affordability. Culdei cannot copy the max-price pattern
without abandoning its budget-first verdict, and a quartile
selector is the honest place-level version of "what if the
home costs less or more than typical here." Segmented control
follows Apple HIG: one choice among closely related options,
equal-width segments, short noun labels, selected state clear
without color alone, 44px targets.

## Risks and mitigations

- Confusion with bedrooms or listing tiers: helper line says
  price level is not size or bedrooms; quartile meaning in
  plain words ("a quarter of owner homes here are valued
  below this price" for Lower, mirrored for Higher).
- False precision: tier prices are modeled from survey
  quartiles with the same trend as the median; copy says
  modeled, not a listing or sale price, and the survey range
  line still describes the median estimate only.
- Tax and insurance scale with tier price at the place
  effective rate, same as your price, so a higher-priced home
  does not keep the typical tax bill. Disclosed in
  Assumptions provenance.
- Persistence: tier is session scenario state, not saved with
  place/budget/cash; restoring saved inputs returns to
  Typical, and changing place resets to Typical. A shared
  copy summary names the tier; the URL carries no tier.
- Layout shift: selector occupies a reserved slot in the
  result provenance area; switching tiers recomputes in place
  without scroll or focus movement.

## Revisit gates

Tier claims on place pages, nearby at the origin tier, and
p10/p90 or slider variants stay rejected or deferred until a
post-launch baseline shows tier use and comprehension, and a
second holdout supports any accuracy wording. If tier use is
near zero after launch, remove the selector rather than
promote it.
