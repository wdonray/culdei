# Backend widening wave: traceability and decisions

Tickets #122 (BE-001), #123 (BE-002), #124 (BE-003), #125 (BE-004),
#128 (BE-007). Source of truth: PRD Space `housing-cost-website-prd`,
backend spec `culdei-backend-spec-2`, frontend spec
`culdei-frontend-spec`, approved design checkpoints. This wave widens
the backend honestly: it builds the gates, registries, and ordering
rules real data must pass, without inventing national data. The
Hamburg sample slice and its golden numbers (Stretch, owning
$3,727/mo, lender $3,274/mo, minimum cash $35,108) are unchanged and
locked by an exact-cents test.

## What landed where

| Ticket | Module                            | Tests                       |
| ------ | --------------------------------- | --------------------------- |
| #122   | `server/utils/ingestion.ts`       | `tests/ingestion.test.ts`   |
| #123   | `server/utils/eligibility.ts`     | `tests/eligibility.test.ts` |
| #124   | `server/utils/assumptions.ts`     | `tests/assumptions.test.ts` |
| #125   | `server/utils/dynamo.ts`, runbook | `tests/dynamo.test.ts`      |
| #128   | `server/utils/nearby.ts`          | `tests/nearby.test.ts`      |

Shared contract changes are additive only: optional
`utilitiesCents` on the request (seed fallback when omitted),
`crossState`/`crossStateNote` on nearby rows, `utilitiesSource` plus
the assumption `registry` in the response, and `nearbyRadiusMiles`.
No frontend files changed.

## Decision table

| Decision                                                                                                                                              | Who             | Why                                                                | Implementation effect                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Publish blocked by missing/restrictive license, stale snapshot, hash or row-count mismatch                                                            | Backend + Legal | Unlicensed or unverifiable data must never reach a verdict         | `validateManifest` gates `publishSnapshot`; failed validation leaves the pointer untouched |
| Snapshots immutable; publish/rollback move a versioned pointer                                                                                        | Backend         | Reproducibility and safe rollback                                  | `PublishState` transitions; conditional pointer write in the repository                    |
| MOE gates: indexable at or under 15% relative MOE, tool-only to 30%, ineligible above; missing MOE caps at tool-only                                  | Backend + PM    | No false precision; unknown uncertainty is not zero uncertainty    | `evaluateEligibility` thresholds as named constants                                        |
| Backtest error over 20% downgrades, over 35% ineligible; validation data never displayed                                                              | Backend + Legal | Model must earn trust; held-out data is not a price                | `toDisplayPrice` projection structurally excludes validation fields                        |
| Geography fallback ZCTA, place, county, state; state caps at tool-only                                                                                | Backend + PM    | Finest honest geography wins                                       | `chooseGeography`                                                                          |
| Assumptions are integer cents/bps with source, date, confidence; rate stays an editable estimate until published-rate storage permission is confirmed | Backend + Legal | Provenance over false authority; no stored rate without permission | `validateAssumptions`; registry served in the calculate response                           |
| Utilities fallback: user override, place seed, state seed, national seed, built-in default; error only after all fail                                 | Backend + PM    | A missing seed should not break the tool; the user always wins     | `resolveUtilities`; omitted utilities resolve to the labeled sample seed                   |
| Nearby order is cost, then distance, then uncertainty; similar-cost band of $25 decided by distance; adaptive radius 10 to 100 miles                  | Backend + Legal | No steering: context/scores are not inputs and cannot affect order | `sortNearby`/`selectNearby`; cross-state rows carry a neutral tax/closing note             |
| DynamoDB single-table design with in-memory local adapter; provisioning, IAM, and cost plan documented only                                           | Backend         | No AWS setup or spending without Donray approval                   | `docs/backend/dynamodb-runbook.md`; budget/cash fields rejected on write                   |

## Honest limits and blockers

- Real ACS/FHFA rows for the six seed places now land as a
  non-displayed snapshot with manifest, license, vintage, and a
  golden backtest (`docs/backend/source-snapshot.md`,
  `data/source-snapshot.json`). The sample places remain the
  displayed labeled seeds; the snapshot changes no displayed value.
  The automated downloader, national crosswalk, and display
  ratification are still open, and the CV versus relative-MOE gate
  conflict recorded there must be reconciled before display.
- #125 local tests run against the in-memory adapter, not dynalite.
  Adding dynalite plus an AWS SDK dependency is deferred to the
  provisioning decision; the runbook documents the throwaway local
  dynalite setup and the exact gated provisioning steps.
- Utilities seeds beyond the labeled sample default do not exist yet;
  the chain is ready for place/state/national seeds from ingestion.
- Nothing here launches, spends, provisions AWS, sends a Realtor
  notice, or uses the `ready` label.
