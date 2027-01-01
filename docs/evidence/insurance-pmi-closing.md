# Insurance bands, PMI matrix, closing citations (#118)

Updated Jan 1, 2027 (#124): see `docs/evidence/assumptions.md` for
the ratified methods and `data/assumptions-evidence.json` for the
snapshot. The ACS B25141 interpolated median replaces the NAIC
state-band plan as the seed source; NAIC is a cross-check only
because its terms require written permission to store or
reproduce its tables. The PMI matrix below is ratified. Closing
keeps the 250 bps all-in default; no state adder until the
base/adder double-count is decomposed.

## Homeowners insurance

### Verified

- NAIC publishes regulator-collected homeowners data: the _Dwelling Fire,
  Homeowners Owner-Occupied, and Homeowners Tenant and Condominium/Cooperative
  Unit Owner's Insurance Report_ (2022 data release) gives national and
  state-specific premium and exposure information and average cost by policy
  form and amount of insurance. NAIC warns that underwriting costs, repair
  costs, state laws, and coverage requirements differ by state, so direct
  state-by-state comparison is difficult.
  Source: https://content.naic.org/article/naic-releases-homeowners-insurance-report-2022
- NAIC's later MCAS analysis (2018–2024) is released by NAIC zone, not by
  state, because company-level data is confidential; average premium per
  policy rose in every region over that period. Zone data cannot anchor a
  state band.
  Source: https://content.naic.org/resource-center/mcas-homeowners-insurance-report

### Provisional

- Method: state band anchored to the latest free NAIC HO-3 average premium
  for the state, scaled by modelled price relative to the state's average
  amount of insurance once that table is extracted. Display as an estimate
  and an editable assumption, never as a quote.
- Planning envelope until extraction: 35 / 50 / 90 bps of modelled price per
  year (low / typical / high), in `data/evidence-gates.json`. This envelope
  is a builder placeholder consistent with the current seed magnitude; it is
  not state-verified and must not be published as a state band.

### Blocked

- NAIC state table storage is blocked on written permission or a
  legal determination: the latest free report (2023 data, July
  2026, https://content.naic.org/sites/default/files/publication-hmr-zu-homeowners-report.pdf)
  is copyrighted with no reproduction, storage, or transmission
  without written permission. It was read Jan 1, 2027 as a
  cross-check only; no NAIC values are stored in this repo. The
  ratified seed is the public-domain ACS B25141 interpolated
  median (Sussex County $1,130 a year for Hamburg).
  Flood, wind-only, and other peril-specific policies are out of scope and
  must not be folded silently into the band.

## Private mortgage insurance (PMI)

### Verified

- PMI is typically required on a conventional loan when the down payment is
  below 20% of the purchase price; at 20% down, PMI is not required. Rates
  vary by down payment amount and credit score. Monthly premium is the most
  common payment form.
  Sources: CFPB, https://www.consumerfinance.gov/ask-cfpb/what-is-private-mortgage-insurance-en-122/
  and https://www.consumerfinance.gov/ask-cfpb/what-is-mortgage-insurance-and-how-does-it-work-en-1953/
- Fannie Mae requires primary mortgage insurance (or another charter-compliant
  credit enhancement) for a conventional first mortgage with LTV above 80%
  when purchased/securitized; purchase LTV uses the lower of sales price or
  appraised value.
  Source: Fannie Mae Selling Guide B7-1-01 (04/02/2025):
  https://selling-guide.fanniemae.com/sel/b7-1-01/provision-mortgage-insurance
- Standard MI coverage percentages step up with LTV (12% at 80.01–85, 25% at
  85.01–90, 30% at 90.01–95, 35% at 95.01–97 for 30-year mortgages), which is
  why a flat premium rate across LTV is structurally wrong.
  Source: Fannie Mae MI primer (2017, coverage structure, not current pricing):
  https://capitalmarkets.fanniemae.com/sites/g/files/koqyhd216/files/migrated-files/resources/file/mbs/pdf/mi-primer-presentation.pdf

### Provisional planning matrix (credit-agnostic, never a quote)

Annual bps of loan amount, in `data/evidence-gates.json`:
80–85 LTV: 25 bps; 85–90: 40 bps; 90–95: 60 bps; 95–97: 85 bps.
Zero at or below 80 LTV. Ratified Jan 1, 2027 (#124) over the flat
50 bps runtime assumption, with boundary tests in
`tests/assumptions-evidence.test.ts`; display wiring is a pending
display-gate change (Hamburg sample +$28 a month, minimum cash
+$308 through the reserve). Because real PMI varies by credit
score, copy must say the figure is an estimate that varies by credit and
down payment.

### Blocked

- No insurer rate-card validation or licensing check has been done. Do not
  present any cell as an insurer's rate.

## Closing costs

### Verified

- CFPB planning guidance: closing costs (excluding down payment) typically
  range from 2–5% of the home purchase price; none of the early numbers are
  precise.
  Source: https://www.consumerfinance.gov/owning-a-home/prepare/determine-your-down-payment/
- CFPB fee research: many closing costs are fixed rather than proportional,
  title insurance premiums typically range from 0.5–1% of purchase price, and
  median total loan costs rose sharply 2021–2023. A single percentage is a
  planning approximation, weakest at low prices.
  Source: https://files.consumerfinance.gov/f/documents/cfpb_rfi-closing-costs_2024-05.pdf

### Representative state authorities (verified 2026-12-31)

| State | Buyer-relevant rule                                                                                                                                                                                                                                                                                                                                                                                                      | Primary source                                                                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NJ    | Realty Transfer Fee is imposed on the seller; since July 10, 2025 the graduated fee above $1M is also seller liability. Exclude NJ transfer fee from buyer cash-to-close (contract can shift it privately; default assumption must not).                                                                                                                                                                                 | NJ Division of Taxation guide: https://www.nj.gov/treasury/taxation/documents/pdf/guides/Buying-or-Selling-a-Home-in-New-Jersey.pdf and July 9, 2025 memo: https://www.nj.gov/treasury/taxation/pdf/other_forms/lpt/GraduatedPercentFeePolicies.pdf |
| PA    | State realty transfer tax is 1% of value; a local realty transfer tax is commonly collected alongside it by the county Recorder of Deeds, so the combined rate is locality-specific. Buyer/seller split is contractual; any default split must be labeled an assumption.                                                                                                                                                 | PA Department of Revenue: https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/realty-transfer-tax and https://www.pa.gov/agencies/revenue/resources/tax-rates                                                                   |
| NY    | Mortgage recording tax is charged on the mortgage debt, not the price: basic 50¢ + special additional 25¢ + additional 25¢ (30¢ in the Metropolitan Commuter Transportation District) per $100, plus possible city/county tax of 25–50¢ per $100; first $10,000 of principal is deducted for the additional tax on one/two-family residences. Outside NYC this is roughly 1.00–1.05% of the loan before local additions. | NY Tax Department (reviewed Dec 30, 2025): https://www.tax.ny.gov/pit/mortgage/mtgidx.htm                                                                                                                                                           |

### Provisional

- Default 250 bps of price (current seed), planning range 200–500 bps.
- State adder only where a primary authority above (or a future cited row)
  supports it, computed on the correct base (price vs loan), with seller-paid
  items excluded from buyer cash. NY-style mortgage recording tax must be
  modeled on the loan amount if adopted, not folded into a price percentage
  without disclosure.

### Blocked — incomplete 50-state coverage

- Only NJ, PA, and NY are verified above. **The 50-state closing-cost
  citation table is incomplete: 47 states are unverified.** Do not claim
  50-state coverage in copy, tickets, or data. Each added state needs a
  primary authority (statute, revenue department, or regulator), the tax/fee
  base, who legally pays, local add-ons, and a checked date.
