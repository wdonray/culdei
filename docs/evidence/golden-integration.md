# Golden integration traceability (#140)

Jan 1, 2027 audit slice. No launch or indexation change.

| Matrix row | Source | Pinned by |
| --- | --- | --- |
| Hamburg real golden, nearby/farther deltas | PRD verdict/nearby, backend snapshot | tests/real-data.test.ts, tests/golden-integration.test.ts |
| Hamburg sample golden, nearby order/deltas | Sample fallback rule | tests/golden-integration.test.ts, e2e/golden.spec.ts |
| 31 proposed launch places, exact cents/verdict/radius/nearby/farther | Launch set proposal #119 | tests/golden-integration.test.ts |
| Live snapshot coverage consistency, search normalization | Backend runtime contract | tests/golden-integration.test.ts |
| Seed composition, eligibility vs launch gate | Dynamo runbook, launch gate #135 | tests/golden-integration.test.ts, scripts/export-seed.ts validation |
| Site registry vs launch-places.json, no launchReady | Launch gate #135 | tests/golden-integration.test.ts |
| Share privacy, your-price exclusion, dirty marker | Trust contracts #130 | tests/components.test.ts |
| Print panels/tiers, controls hidden, light forcing | Frontend print rule | e2e/golden.spec.ts |
| Homepage form spacing, reserved clear slot, one-line status | Designer artifact, never-lost.md | e2e/golden.spec.ts, screenshots |

Open blockers, not hidden: ZIP search beyond Hamburg needs the
sourced ZIP/ZCTA crosswalk (#123); held-out sale-price validation;
per-place intros, SERP review, and legal copy before any launch
(#119/#135/#142). Ticket stays open until acceptance passes.
