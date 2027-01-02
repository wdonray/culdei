# Future-version gates: V1.x, V2, V3 (#143-#145)

Research Jan 1, 2027 by PM, designer, marketing, backend, and legal agents.
This record authorizes no build, spending, account, email collection,
monetization, or launch. It is general research, not legal advice.

Baseline: any-ZIP real data and Places browse are live, but Culdei is
pre-launch and noindex, analytics are off, and held-out price validation is
open. Traffic gates below therefore start only after Donray approves launch
and privacy-safe aggregate counters. Common baseline: 8 weeks post-launch or
1,000 completed verdicts, whichever is later. Count events only, never
budget, cash, income, or place entered.

Settled rules every feature inherits: core verdict free with no account or
paywall; no scores, grades, rankings, or winner; context never affects
verdict, nearby order, alerts, pricing, or recommendations; no listings,
referrals, or settlement compensation; budget and cash are not stored or
logged; disclosure at point of use for any future paid link.

## Decision table

| Feature | Verdict | Measurable gate before build |
| --- | --- | --- |
| V1.x sensitivity ("What changes this?") | Adopt, first | Assumptions opens at least 10% of verdicts or Stretch/Over at least 40%. Presets only: rate plus/minus 1 point, price plus/minus 10% with basis named. Survey-range low/high presets rejected Jan 2, 2027 (MOE endpoints are not sale-price scenarios; see validation-and-price-tiers.md). Deltas shown, original verdict focal, scenarios not forecasts, no new tab. |
| V1.x compare 2-3 user-chosen places | Adopt, moved first by Donray Jan 2, 2027; shipped same day (docs/evidence/compare-places.md) | At least 15% of verdict sessions check a second place or 20% click a nearby place. User order never sorted, identical inputs and vintages, no winner. |
| V1.x curated comparison pages | Defer | Indexed place pages earn impressions first; pilot at most 5 pairs, each passing the unique-intro gate with pair-specific cost-driver analysis. Programmatic pairs rejected. |
| V1.x 28/36 income check | Defer; guide first | At least 20% of guide or support demand asks what budget or income; comprehension test shows at least 80% understand it never overrides the user budget. Never a verdict input, no pass/fail. |
| V1.x context and crime | Reject in-product numbers; keep official links | Reconsider only with lawful place-matched source covering at least 95% of the pool, 3 years, reporting-completeness disclosure, funded legal review, opt-in panel, identical presentation. FBI cautions against ranking jurisdictions; HUD's Apr 2026 letter permits consistent truthful sharing but binds neither courts nor state agencies, and the settled no-score rule is stricter. |
| V2 local saved shortlist | Adopt local-first | No traffic gate. Place IDs only in this browser, cap 10, recompute on restore, clear-all, share text excludes amounts. |
| V2 accounts and cloud saved | Defer | At least 20% of weekly users return in a later week and local-save use is material; Donray approves personal-data use, operator/contact wording, deletion and export process, and a cost model at twice the users within the approved budget. Stored money is a separate unchecked opt-in. |
| V2 watch and email alerts | Defer | Data refresh at least quarterly and at least 5% of watched places move at least $50/month or flip verdict per refresh; at least 500 explicit opt-ins; Donray approves provider cost and a postal-address solution that is not his home. One-click unsubscribe, cost-change triggers only. |
| V2 rent-vs-buy | Adopt gated, separate tool | Core traction baseline met; lawful place-level rent coverage validated like price; design leads with break-even rent, a too-close band, and sensitivity, never a single winner or recommendation. Guide first. |
| V2 map | Defer; reject score choropleth | At least 30% of sessions browse Places or check multiple places; tile cost within approved budget with self-hosted or contracted tiles, attribution, privacy-copy update, full table equivalent, neutral pins, no heatmap. |
| V3 plans and premium | Defer; reject core paywall | At least 10,000 monthly users, 1,000 repeat users, and 2-3% signalling willingness to pay; Donray approves monetization, tax, refunds, and support. Premium sells depth only: exports, more scenarios, history. |
| V3 widget | Defer | At least 10 qualified embed requests or proven launch traffic; terms require attribution, unmodified verdict and context, snapshot date, rate limits, accessibility, no lead capture, kill switch. |
| V3 ads and affiliate | Reject settlement, listings, lender leads; defer contextual ads and non-settlement affiliate | Donray decision; at least 50,000 pageviews/month; category blocklist; no targeting by place, budget, or cash; point-of-use disclosure; no effect on verdict, order, or links. Disclosure does not cure settlement referral fees. |

## Safe slices now, in order

1. This gate record and ticket updates. No code, no money, no launch.
2. Sensitivity presets, artifact-first, when V1.x starts: designer artifact,
   scenario calculations that skip nearby recompute, privacy sentinel tests,
   Hamburg golden unchanged, zero layout shift, axe zero.
3. Local saved shortlist and place switching that preserves numbers.
4. Crime-link clarification copy: reported data, agency area may differ
   from this place. No safety score.

Explicitly not now: income fields, crime numbers, accounts, email, map
tiles, payments, ads, affiliate links, or any stored-money change.

## Donray decisions queued, one at a time when relevant

1. Operator, contact, and liability wording. Blocks accounts, email, and
   all monetization.
2. Personal-data approval and postal-address solution. Blocks accounts
   and email.
3. Monetization approval and whether paid legal review is ever acceptable.
   Blocks premium, ads, and affiliate.

## Remaining audit, Jan 1, 2027

29 open tickets, all with milestones: #118-#145 roadmap plus #187. V1.x,
V2, and V3 are the last three gates and depend on launch traction that does
not exist yet. Launch blockers remain in `docs/launch-readiness.md`:
held-out validation, unique intros, SERP review, corrections intake,
alarms, manual screen-reader journey, and Donray launch decisions. Future
features must not displace those blockers.
