# Assumption inputs: evidence and ratified seed methods (#124)

Jan 1, 2027 slice. Every displayed assumption input was checked
against free public sources. Machine-readable record:
`data/assumptions-evidence.json`, built by
`scripts/build-assumptions-evidence.ts` from ACS 2020-2024 5-year
table-based summary files (origin URLs and SHA-256 in the snapshot;
raw files cached outside the repo, never committed). Pure helpers
and decision constants: `server/utils/assumptions-evidence.ts`,
tested in `tests/assumptions-evidence.test.ts`.

Nothing here is displayed. Runtime still serves the labeled sample
seeds. Every ratified value that would move the Hamburg sample
($3,727 owning, $3,274 lender, $35,108 minimum cash) is recorded
below as a pending display-gate change with its quantified delta.
No published mortgage rate is stored or cached. NAIC and insurer
rate-card values were read as cross-checks only and are not stored:
their terms do not license storing or republishing their tables.

## Label truthfulness audit (fixed in this slice, copy only)

Runtime before this slice labeled every place "ACS 2020-2024 plus
FHFA modeled estimate" and the result "Sources: ACS, FHFA", next to
"Sample data". The audit in the snapshot (`seedLabelAudit`) shows
only Hamburg's tax seed equals its ACS B25103 median ($8,553);
Allentown, Matamoras, Port Jervis, and Bethlehem seeds differ from
their ACS medians and Sussex's ACS median is top-coded. No ACS or
FHFA value is displayed yet, so the label overclaimed provenance.

Designer/PM copy fix, no number change, artifact-first justification
recorded here for the core-flow artifact: the place source label is
now "Culdei sample seed. Real ACS and FHFA data is not displayed
yet", the result source line drops "Sources: ACS, FHFA", the place
chip reads "Source: sample data", and the methodology page says the
sample uses sample numbers while real data is checked, with ACS and
FHFA named as planned sources. Full-page desktop and 390px
screenshots were captured for the PR. When real data is wired, the
label flips back only with Census and FHFA attribution in place.

Other runtime labels checked and kept: rate "Editable estimate. Not
a lender quote or a stored published rate"; insurance, closing,
maintenance, PMI, and utilities registry entries labeled sample
seeds with low confidence; utilities $285 is user-editable. One
scope gap remains: $285 covers roughly electricity, gas, and
water/sewer at national medians and silently omits trash and
internet (see Utilities). It stays until the display gate, labeled
a sample seed, and the ratified basket is recorded below.

## Decision table

| Input | Verdict | Source, vintage, geography | Seed method and fallback | Confidence | Blocked |
| --- | --- | --- | --- | --- | --- |
| Property tax | Ratified method | ACS B25103 median real estate taxes paid, 2020-2024 5-year, 2024 dollars, place/county/state/national | Anchor to the median tax itself at the modeled price; proportional scaling only for user prices away from the anchor. Fallback user, place, county, state, national, built-in; place gate relative MOE at most 15%; suppressed or top-coded medians never used | Medium-high where the gate passes | Dollar-year trend factor; display wiring |
| Homeowners insurance | Ratified method | ACS B25141 insurance bins, with-mortgage owners, interpolated median, 2020-2024, place/county/state/national | Interpolated median anchored at modeled price, editable estimate, never a quote. Fallback as tax; gate median-bin count relative MOE at most 30% | Medium-low | NAIC table storage needs written permission or a legal determination; dollar-year trend; display wiring |
| Closing costs | Ratified default | CFPB 2-5% planning range; NJ/PA/NY primary authorities | All-in 250 bps of price. State adder only for verified buyer-paid taxes after base/adder double-count decomposition; seller-paid excluded. NJ buyer adder is zero | Medium | Decomposition, HMDA component validation, 47 states unverified |
| Mortgage rate | Blocked storage | Freddie Mac PMMS, link only | Editable estimate plus text link to the PMMS page. Never label the stored estimate a published average | Low (user assumption) | Freddie syndication terms unread; FRED storage expressly prohibited |
| Utilities | Ratified method | ACS B25132/B25133/B25134 charged-household bins; EIA state bill cross-check; BLS CE trash; FCC Urban Rate Survey internet | Basket electricity + gas (or other fuel, never both) + water/sewer + trash + internet. Fallback user, place (5,000+ occupied units), county, state, national, built-in | Medium county/state, low place, low-medium trash | AWWA paywalled; no free local trash/internet; BLS split and EIA gas use need primary verification; display wiring |
| PMI | Ratified matrix | CFPB and Fannie Mae boundary; LTV matrix 25/40/60/85 bps of loan per year | Zero at or below 80% LTV; credit-agnostic planning estimate assuming roughly good credit; copy must say lower credit can cost multiples more | Medium-high shape, low per borrower | No rate-card republication license; display wiring |

Decided by backend + product-manager + legal within Donray's
general guidance. No spending, accounts, launch, or personal data.

## Per-input evidence

### Property tax

ACS table B25103, "Mortgage Status by Median Real Estate Taxes
Paid", owner-occupied units, is the seed source. Hamburg borough
(GEOID 3429220) median $8,553 ± $983, relative MOE 11.5%, passes
the 15% gate; Sussex County $8,568 ± $102; New Jersey $9,590;
United States $3,119. All 45 launch candidates plus Hamburg pass
the place gate in the snapshot.

Method matters more than the number. The median tax is what
existing owners paid on their homes, in 2024 dollars. Anchoring to
it directly keeps Hamburg at $8,553, a $0 monthly delta. The
rejected alternative, effective rate (median tax over median
value, 3.045% for Hamburg) times the HPI-trended modeled price,
gives $11,053 a year, +$208 a month, and double-counts price
appreciation into a levy-driven bill. Dollar-year trending from
2024 dollars to the display year still needs a ratified factor; do
not trend by FHFA HPI.

### Homeowners insurance

ACS table B25141 publishes yearly insurance cost bins by mortgage
status, not a median; the seed is the interpolated with-mortgage
median, a derived estimate that must be labeled as such. Hamburg
place fails the reliability gate (median-bin count MOE about 60%),
so Sussex County resolves: $1,130 a year. New Jersey $1,280,
United States $1,308. Caveats: self-reported fire, hazard, and
flood premium; the under-$100 bin includes no-policy responses and
depresses medians. 44 of 45 candidates pass the place gate.

NAIC's latest free report (2023 data, published July 2026) was read
as a cross-check and is consistent with the current $1,550 seed
magnitude, but it is copyrighted with no reproduction, storage, or
transmission without written permission. Free to download is not
free to store. The ratified seed therefore uses public-domain ACS;
NAIC state bands stay blocked on permission or a legal
determination. Flood and wind-only policies stay out of scope.

Pending Hamburg delta if wired: insurance $1,550 to $1,130 a year,
-$35 a month on owning and lender totals.

### Closing costs

CFPB: closing costs excluding down payment typically range from
2-5% of the purchase price, and early numbers are not precise.
The 250 bps all-in default sits inside that range and stays.
New Jersey's realty transfer fee is seller-paid, including the
graduated fee above $1M since July 10, 2025, so Hamburg's buyer
adder is zero and the Hamburg delta is $0. PA and NY authorities
are in `insurance-pmi-closing.md` with two gaps found this slice:
PA's cited page does not state the value base or contractual
split, and NY's page does not state who pays and omits the
separate transfer tax. No state adder may be modeled until those
close and the base/adder double-count is resolved: the all-in
default already embeds an average transfer-tax load, so adding a
full state tax on top overstates. HMDA public loan-level data
(total loan costs, sections A+B+C only) can validate the loan-cost
component by state later; it excludes transfer taxes, prepaids,
escrow, and owner's title, so it is not an all-in table. FHFA NMDB
loan-level data is restricted and not usable. 47 states remain
unverified; no 50-state claim.

### Mortgage rate

Storage is blocked under both routes as currently designed. FRED
terms prohibit storing, caching, archiving, or redistributing
series content, and the MORTGAGE30US series is Freddie Mac
copyrighted material whose permission runs to FRED, not Culdei.
Freddie Mac's own terms license publishing automatically updated
PMMS data on a website subject to syndication terms, which were
not located or read in this slice; that licenses their feed, not
copying a weekly value into Culdei's database. Ratified behavior
until syndication terms are read and cleared: editable estimate,
text link to https://www.freddiemac.com/pmms, no logo, no implied
endorsement, never label the stored estimate a published average.
Hamburg delta $0.

### Utilities

ACS publishes component bins, not medians: B25132 electricity
(monthly), B25133 gas (monthly), B25134 water and sewer (yearly),
B25135 other fuel (yearly), occupied units. Seeds use
charged-household interpolated medians; "not charged" includes
included-in-rent and paid-by-someone-else, so all-occupied medians
understate a buyer. Selected monthly owner costs (B25088) bundle
mortgage, tax, insurance, and utilities with no split; never add a
utilities seed on top of an SMOC-derived total. Trash and internet
are not in SMOC.

Hamburg place (1,537 occupied units) is too small to serve raw:
its $90 electricity median sits far below county, state, and the
EIA New Jersey average bill ($128.13 a month, EIA-861 Table 5A,
2024). Place utilities therefore require 5,000+ occupied units,
and Hamburg resolves at Sussex County: electricity $138, gas
$105, water/sewer $58 a month. Gas is conditional on gas service;
other fuel is the alternative branch, never summed with gas (44%
of Sussex County households pay for other fuel). Trash $23 a month
is the BLS Consumer Expenditure all-household anchor and may
already sit inside property tax or HOA dues, so it needs a
set-to-zero path; its detailed split still needs primary-table
verification. Internet $85 a month is the FCC Urban Rate Survey
2027 national median list rate; urban tracts and list prices only,
national seed only. AWWA water rates are now a paid subscription
and EPA only republishes a 2014 survey, so ACS is the water
source or nothing.

Ratified Hamburg basket: $409 a month. Pending delta versus the
$285 sample seed: +$124 a month, shown below the owning total, so
it does not move the $3,727 headline; it moves the with-utilities
figure. Candidate-place median basket in the snapshot is $382.

### PMI

Boundary verified: PMI is typically required below 20% down and
not required at 20% down (CFPB); Fannie Mae requires mortgage
insurance above 80% LTV. The provisional LTV matrix 25/40/60/85
bps is ratified over the flat 50 bps runtime assumption. It tracks
a public insurer rate card's roughly 720-739 credit row closely
(internal benchmark only; no rate-card values stored or
republished, no republication license verified). Flat 50
understates PMI exactly in the minimum-cash case Culdei headlines
and overstates it at low LTV. Copy must say the estimate assumes
roughly good credit and varies by credit score and down payment;
lower credit can cost multiples more, so a ±25 bps sensitivity at
high LTV is narrow on the upside.

Hamburg pending deltas if wired: the displayed sample loan is
$337,218 at about 92.9% LTV, so PMI moves from $141 to $169 a
month, +$28. At 97% LTV the matrix adds $103 a month versus flat
50; at 90% it subtracts $27; at 85% it subtracts $64; at 80% both
are zero. Minimum cash moves through the three-month reserve:
+$308.

## Hamburg sample impact (pending display-gate change)

Displayed sample is unchanged by this slice: owning $3,727,
lender $3,274, minimum cash $35,108, utilities seed $285.

If every ratified value were wired at once: tax $0, insurance
-$35, PMI +$28, closing $0, rate $0, for owning and lender
-$7 a month (to about $3,720 / $3,267); minimum cash +$308 (PMI
reserve effect); utilities +$124 a month below the total. Exact
cents are in the snapshot. Wiring waits for the display gate:
dollar-year trending, attribution placement, and the remaining
blockers in `docs/backend/source-snapshot.md`.

## Remaining blockers

- Dollar-year trend factor for ACS tax and insurance anchors.
- NAIC storage permission or legal determination (cross-check only
  until then).
- Closing base/adder decomposition, PA/NY citation gaps, HMDA
  component validation, 47-state citations.
- Freddie Mac syndication terms; FRED route closed.
- BLS trash split and EIA gas use per customer primary
  verification; no free local trash, internet, or water rates.
- Display wiring for every input, with attribution, behind the
  existing display gate. Ticket #124 stays open.
