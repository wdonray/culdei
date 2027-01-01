# Calculation engine audit (#126)

Jan 1, 2027 slice. Engine: `server/utils/calculation.ts`, contract
bounds in `shared/contracts.ts`, frontend bands in
`app/composables/verdict.ts`. Property and boundary tests:
`tests/calculation-properties.test.ts` (deterministic LCG seeds, no
new dependency). Hamburg golden unchanged: owning $3,727/mo
(372746 cents), lender $3,274/mo (327371), minimum cash $35,108
(3510830).

## Settled rules verified

- Pure integer cents and basis points in every money field; safe
  integers across randomized contract-valid requests.
- Monthly bands: comfortable at or under 90% of budget, tight to
  budget, Stretch to exactly +10%, Over above. Cash: ready when
  covered, close within exactly 5% shortfall, otherwise not yet.
- Two totals: lender (principal and interest, tax, insurance, PMI)
  and owning before utilities (lender plus maintenance and HOA).
  Utilities are editable, sit below the owning total, user override
  including zero wins, and never change the owning total.
- Cash solver: minimum cash is 3% down plus closing plus $5,000
  buffer plus three months of lender cost at the minimum-down loan.
  Exact to the cent: minimum minus one cent leaves a one-cent gap,
  for every seed place. Down payment grows with cash and caps at
  20%; excess cash never raises monthly cost.
- Monotonicity: more cash never raises monthly cost or the gap;
  higher rate never lowers monthly cost; HOA adds exactly to owning
  and never to lender; higher price never lowers monthly cost.
- Amortization: 360 months, payment rounded to cents, zero rate and
  zero loan handled, golden vectors $300,000 at 6% = $1,798.65 and
  $100,000 at 7.21% = $679.47.
- Contract bounds: budget $100 to $50,000, cash $0 to $1,000,000,
  rate 0 to 2000 bps, utilities and HOA $0 to $5,000, integer cents
  only, NaN and infinity rejected.

## Defects fixed

1. Frontend/backend band divergence at odd-cent boundaries. The
   frontend rounded `budget * 1.1`, so budget $3,500.05 with owning
   $3,850.06 read Stretch in the headline while the backend verdict
   said over-budget. Both sides now use integer cross-multiplication
   (`owning * 10 <= budget * 11`, `gap * 20 <= needed`,
   `owning * 10 <= budget * 9`), pinned by a 2,000-case agreement
   property. Zero or negative budget is never comfortable.
2. PMI boundary used the rounded 20% down cap. When 20% of price
   rounds down, down payment at the cap can still leave LTV a
   fraction over 80% with no PMI charged. PMI now keys on exact
   LTV (`5 * loan > 4 * price`), zero at or under 80%.

## Pending, not wired

Flat 50 bps PMI stays in the runtime. The ratified 25/40/60/85 bps
LTV matrix (#124, `server/utils/assumptions-evidence.ts`) wires only
at the display gate; quantified Hamburg delta is recorded in
`docs/evidence/assumptions.md` (+$28/mo PMI, +$308 minimum cash,
before the offsetting insurance delta). No displayed number moved
in this slice.
