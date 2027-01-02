# Launch gate sign-off evidence pack (#119, #135, #142)

Jan 1, 2027. One registry of record per fact: `app/data/site.ts`
renders gate booleans, `data/launch-places.json` stores gate status
strings, and a test pins the two together. Signing a gate records
evidence; it never flips `launchReady` or indexation. Both wait for
Donray's launch decision (#142).

## The 31 proposed launch places

| Gate           | Status   | Evidence                                                                                          | To sign                                                                 |
| -------------- | -------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| uniqueIntro    | Passed   | 31 intros from pool evidence, pairwise gate-passing, PM/designer/legal/marketing reviewed (PRs #206, #207) | Signed Jan 1, 2027                                                      |
| serpReview     | Passed   | All 31 observed Jan 1, 2027; no rank or volume claims (#119)                                      | Signed Jan 1, 2027                                                      |
| dataQuality    | Unsigned | Evidence snapshot backtest: median absolute error 3.91%, p90 9.85% (method check, #123/#174)      | Held-out sale-price validation (#131) or Donray accepts triangulation   |
| nearbyCoverage | Unsigned | Nearby pool covers all 31 origins with 3 shown rows (#128, PR #178); v3 pool reseeded and verified live at ZIP 70506 (#123)         | Per-place row check against the live v3 pool    |
| sourceAndDate  | Unsigned | ACS/FHFA attribution renders next to real figures; vintages in snapshot manifest (#122/#130)      | Data freeze manifest naming snapshot, vintages, and rollback (#142)     |
| legalCopy      | Unsigned | Trust copy truthful, outbound matrix enforced, fair-housing guardrails tested (#130, PR #200)     | Terms operator/contact/liability wording (Donray decision) + final read |

## Reserves and tool-only

13 reserves keep intro/SERP gates `not-written`/`not-run` until
promoted; promotion reruns intro, SERP, and this pack for that place.
Hamburg, NJ is tool-only and never enters the launch set.

## Sign-off procedure

1. Attach the evidence link to the gate row above and the ticket.
2. Flip the boolean in `app/data/site.ts` and the status string in
   `data/launch-places.json` in the same PR; the drift test must pass.
3. `launchReady` stays false and pages stay noindex until Donray
   approves launch and indexation in #142.
