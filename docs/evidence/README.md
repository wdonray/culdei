# Evidence gates (Phase 0)

Tickets: #118 (evidence gates), #119 (launch places). As of 2026-12-31.
This directory is the builder-facing record. It changes no calculation math,
publishes no place page, and authorizes no launch, spending, AWS work, or
Realtor notice.

## Status legend

- **Verified** — primary/free source checked on 2026-12-31 and cited below.
- **Provisional** — planning assumption builders may code against behind a
  gate; must be replaced or re-ratified before the launch data freeze.
- **Blocked** — must not be claimed until the named work is done. A failed or
  blocked gate means tool-only or excluded, never guessed.

## Decision table

| Decision                                                                                                                                | Who                    | Why                                                                                    | Implementation effect                                                                              | Blockers                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Modelled price = ACS 5-year median value trended by FHFA annual county HPI, gated by ACS coefficient of variation                       | PM + backend + legal   | ACS is the free place-level base; FHFA HPI is an index, not a price level              | `data/evidence-gates.json` thresholds; pipeline must emit CV, vintage, HPI year per place          | True county HPI rerun not run (blocked)                         |
| Rural / Hamburg-class small places default to tool-only                                                                                 | PM + marketing + legal | Small-sample ACS error and thin repeat-sales county indexes                            | Hamburg is `tool-only` in `data/launch-places.json`; no launch page                                | Re-ratification only if every gate passes                       |
| Insurance = state band anchored to NAIC HO-3 averages, shown as an editable estimate                                                    | Backend + legal        | NAIC is the free regulator-collected source; place-level quotes are not free or stable | Provisional bps envelope in `data/evidence-gates.json`                                             | NAIC state table not yet extracted (blocked for verified bands) |
| PMI = LTV-stepped planning matrix, credit-agnostic, never a quote                                                                       | Backend + legal        | CFPB: PMI varies by down payment and credit score; flat 50 bps hides LTV steps         | Provisional matrix in `data/evidence-gates.json`; backend adopts only in its own ticket with tests | No insurer rate-card validation                                 |
| Closing = CFPB 2–5% planning range, default 2.5%; state adders only with a primary citation; seller-paid taxes excluded from buyer cash | Backend + legal        | Prevents inventing 50-state precision                                                  | Representative NJ/PA/NY authorities cited; 47 states explicitly unverified                         | 50-state table incomplete (blocked)                             |
| 31 proposed launch places + 13 reserves, none launch-ready; intros and SERP done, four gates unsigned                                                                | Marketing + PM + legal | 25–50 quality-gated pages, no scaled thin pages                                        | `data/launch-places.json` gates must all pass before any status change                             | Gate sign-off evidence pack: docs/evidence/launch-gate-signoff.md              |

## Files

- `modelled-price.md` — ACS + FHFA method, limits, rural/county gates.
- `insurance-pmi-closing.md` — insurance bands, PMI matrix, closing citations.
- `assumptions.md` — every assumption input: ratified seed methods,
  fallback order, Hamburg deltas, label audit (#124, Jan 1, 2027).
  Snapshot: `../../data/assumptions-evidence.json`.
- `launch-places.md` — candidate selection, diversity, intro and SERP gates.
- `nearby.md` — nearby lower-cost pool, comparison basis, coverage, sensitivity (#128, Jan 1, 2027). Snapshot: `../../data/nearby-evidence.json`.
- `future-gates.md` — V1.x/V2/V3 decision table and measurable gates (#143-#145, Jan 1, 2027). Authorizes no build, spending, or launch.
- `../../data/evidence-gates.json` — machine-readable thresholds/assumptions.
- `../../data/launch-places.json` — machine-readable candidates and gates.

## Traceability

PRD Space `housing-cost-website-prd`; backend spec `culdei-backend-spec-2`
(ACS plus FHFA core, backend computes math, integer cents); marketing rule
(25–50 quality-gated place pages, no thin pages, no invented metrics); legal
rule (context never affects verdict/order/alerts/pricing/recommendations; no
safety/school/diversity scores or rankings; no paid legal review, free public
data or link out). Exact PRD section numbers were not in the ticket bodies, so
none are invented here; the coordinator should pin section numbers when the
PRD Space is next edited.
