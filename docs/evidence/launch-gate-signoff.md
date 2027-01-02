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
| nearbyCoverage | Passed   | Per-place row check below against the v3 pool (7,579 places), reseeded and verified live Jan 1, 2027 (#128, #123) | Signed Jan 1, 2027 overnight |
| sourceAndDate  | Passed   | Source/date manifest below scoped to snapshot `evidence-2027-01-01-v3`; attribution renders next to real figures (#122/#130) | Signed Jan 1, 2027 overnight for v3 only; pointer change reopens |
| legalCopy      | Unsigned (condition named) | Terms published Jan 2, 2027 with Donray's decisions: Donray Williams named individual operator in New Jersey, $100 liability cap with lawful carveouts, New Jersey law, no arbitration; same operator/contact line on Privacy; outbound matrix enforced, fair-housing guardrails tested (#130, #136) | Activate contact@culdei.com mailbox (Spaceship Spacemail Pro $18.88/2 yr, awaiting Donray spend approval), swap the one-line placeholder wording in app/data/site.ts to the active address, test send/reply, then final read. One-hour New Jersey lawyer review of Terms/Privacy still recommended before launch; gate signs only after mailbox swap and final read |

## Nearby per-place row check (Jan 1, 2027 overnight)

Checked from `data/nearby-evidence.json`, the evidence the v3 seed
was exported from (v3 verified live at ZIP 70506 and Hamburg), and
pinned by `tests/launch-readiness.test.ts`: all 31 proposed-launch
origins have at least 3 nearby rows, every row at least $50/month
lower (`monthlyDeltaCents <= -5000`) and inside its pinned
straight-line radius, none exhausted. Radius counts: 10 mi for 7
origins, 25 mi for 19, 50 mi for 5. Row counts: 3 rows for 5
origins, 4 for 5, 5 for 21. Tightest row clears the threshold at
-$56.70/month (Scranton, PA, inside 10 mi). Deltas recompute from
user inputs at runtime; this gate signs coverage, not a user list.

## Source/date manifest (snapshot-scoped, not a launch freeze)

Evidence for the gate only. Launch freeze acceptance stays a
Donray decision (#142), sequenced after the held-out gate.

- Published snapshot `evidence-2027-01-01-v3` (52,399 items,
  pointer last, verified live Jan 1, 2027); rollback
  `evidence-2027-01-01-v2` via `publish-seed.py --rollback`
  (`docs/backend/dynamodb-runbook.md`).
- Vintages: ACS 2020-2024 5-year (B25077, B25003, B25103, B25141,
  B25132/B25133/B25134), ACS 2015-2019 validation pool, FHFA annual
  county HPI all-transactions through 2025 (workbook Mar 31, 2026),
  Census 2024 Gazetteer, Census 2020 ZCTA relationship files, BLS
  R-CPI-U-RS 2015-2024. Public domain, attribution next to figures;
  NAIC never stored, Freddie Mac link-only.
- Evidence inputs at main `27fe1c3` (sha256):
  launch-evidence-snapshot `1bac3111fc1947c1e4c102a7a21ecd93b131f3f58e441bde52f0a1e4efd733ff`;
  assumptions-evidence `bc1dbb7f0967826266aae69aeea07304e4e4a87de88b86e7b19d302445f0e9cf`;
  nearby-evidence `470bfd19cfc60f89e38858765fe5df899fdbff4ccc7726a63bc3bae84acb3689`;
  pool-evidence `4b4d313e1063090e0521890af5ee6bd7e8c8de1e642a9e14d825f36467fac9bc`;
  launch-set-proposal `671589c0a06e19246c33cb9e2c8341c0de84704ceea220c60fe43e5c44088a1e`;
  source-snapshot `0f2507e730632516fcedcbe24ed03794cf23588ffb6b7d655b0b414d14bcbcae`;
  evidence-gates `c6be596ce0ac83ccab1fb046656ba9ff499e02908aba8ec22f7a1579947cd9cf`.
- Reopen rule: publishing another snapshot or changing a vintage
  returns this gate to unsigned until the manifest is regenerated
  (`node scripts/data-freeze-manifest.mjs`) and re-signed.

## Exact remaining gaps

- `dataQuality`: no held-out sale-price validation. Next sources
  NJ SR1A license and Florida records request, or Donray accepts
  the triangulated harness / approves paid data (#131).
- `legalCopy`: Terms are published (Jan 2, 2027) naming Donray
  Williams as individual operator in New Jersey with a $100
  liability cap, New Jersey law, and no arbitration. The gate
  stays unsigned for one exact reason: contact@culdei.com is
  planned but not active, and the published placeholder says so
  plainly rather than presenting a dead address as monitored.
  Signing needs mailbox activation (Donray spend approval for
  Spaceship Spacemail Pro, $18.88/2 years), the one-line
  placeholder swap in `app/data/site.ts`, a tested send/reply,
  and a final read. A one-hour New Jersey lawyer review of
  Terms and Privacy is still recommended before launch. Until
  then there is no route for legal or privacy notices, and the
  Corrections form must not be used for them (no contact fields,
  no reply).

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
