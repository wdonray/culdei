# DynamoDB runbook (ticket #125, BE-004)

Status Jan 1, 2027 (#140/#141): Donray approved AWS setup. Table
`culdei` is provisioned in us-east-1 (on-demand, pk/sk, `gsi1-zip`,
`gsi2-state`, PITR on, deletion protection on, TTL `expiresAt`).
Seed pointer `evidence-2027-01-01-v3` (#123 any-ZIP coverage:
7,579 pool places, ZIP index over 33,791 ZCTAs, county/state
fallbacks) was reseeded and verified live Jan 1, 2027 evening:
ZIP 70506 offers Lafayette + Scott as a choice. Snapshot v2
`evidence-2027-01-01-v2` is the rollback target. Policy `culdei-runtime` is attached to the Amplify SSR
compute role `culdei-ssr-compute-role`, and no access keys exist.
AWS Budget `culdei-cost` ($5/month, DynamoDB-scoped) exists with
50/100/200% actual-cost alerts to the owner email. Amplify environment variables are
build-time only and never reach the SSR Lambda (found Jan 1, 2027:
env vars set, health still `sample-seed`), so runtime config
defaults to table `culdei` / us-east-1 whenever Lambda role
credentials are present. Baking `.env.production` in amplify.yml
was evaluated and rejected as primary: it duplicates config into
build artifacts and still needs a redeploy per change, while the
code default is one tested branch with explicit override/disable. No
public launch, Realtor notice, or indexation. (culdei.com/www were
connected Jan 1, 2027; that changed no launch gate.)

## Design decision

Single table `culdei`, on-demand billing, string `pk`/`sk`, two
sparse GSIs populated only by place items. Snapshot-owned items live
under `SNAPSHOT#<snapshotId>` so snapshots are immutable: publish is
one conditional pointer write, rollback is the same write reversed.
The Dec 31 `PLACE#<id>/META` keying was replaced because publishing
overwrote prior place items, making rollback restore nothing.

| PK                     | SK                    | Item                           |
| ---------------------- | --------------------- | ------------------------------ |
| `POINTER#current`      | `PUBLISH`             | Publish pointer + version      |
| `SNAPSHOT#<id>`        | `MANIFEST#<sourceId>` | Source manifest + license      |
| `SNAPSHOT#<id>`        | `PLACE#<placeId>`     | Place record (pool + fallback) |
| `SNAPSHOT#<id>`        | `NEARBY#<originId>`   | Nearby rows for one origin     |
| `SNAPSHOT#<id>`        | `ZIP#<zip>`           | ZIP resolution candidates      |
| `SNAPSHOT#<id>`        | `SUMMARY#coverage`    | Coverage counts + featured     |
| `SNAPSHOT#<id>`        | `NAME#<two letters>`  | Name-search shard              |
| `SNAPSHOT#<id>`        | `GEO#<lat>_<lon>`     | Nearest-place geo shard        |
| `SNAPSHOT#<id>`        | `LAUNCH#<placeId>`    | Launch membership + rank       |
| `SNAPSHOT#<id>`        | `ASSUMPTION#<key>`    | Assumption registry entry      |
| `CONFIG#<key>`         | `META`                | Site configuration             |
| `CORRECTION#<placeId>` | `<isoTimestamp>`      | Correction report (180d TTL)   |
| `ANALYTICS#<date>`     | `EVENT#<iso>#<rand>`  | Analytics event (400d TTL)     |

Access patterns (GetItem/Query only, never Scan): current snapshot
(pointer + manifest query), place by slug (GetItem), ZIP resolution
(GSI1 `gsi1-zip`: `ZIP#<zip>` -> `SNAP#<id>#<placeId>`, one query
returns the ZIP-index item with every candidate), places by state
(GSI2 `gsi2-state`: `STATE#<st>` -> `SNAP#<id>#<name-key>#<id>`,
alphabetical, paginated 50/page with a cursor; county/state
fallback records carry no GSI2 key and stay out of browse), bare
name search (one `NAME#<two letters>` shard GetItem), covered
places (one `SUMMARY#coverage` GetItem), nearest place (only the
`GEO#` shards covering the radius), nearby by origin (GetItem),
launch set and assumptions (Query with SK prefix). No runtime path
scans the pool; pre-v3 snapshots take bounded legacy reads capped
at 501 items. Snapshot id inside GSI sort keys means a ZIP/state
query filters to the published snapshot in the key condition, so
retained old snapshots never leak into current reads.

Rules in every transport:

- Budget and cash are calculated, never stored or logged.
  `assertNoPersonalFinanceFields` rejects budget/cash fields at any
  depth before write, including analytics and corrections. The one
  exact exception is the analytics `cash_band` enum property
  (ready/close/a-ways-off), which is a band, never an amount.
- Pure numbers only: integer cents, basis points, tenths of a mile,
  microdegrees. Frontend formats by locale.
- Publish/rollback are conditional writes on pointer `version`
  (optimistic concurrency). Two racing publishers: exactly one wins,
  proven in parity tests on both transports.
- Staleness: `resolveCurrentSnapshot` flags manifests retrieved
  over 400 days ago and pointers naming missing snapshots. Runtime
  must surface the date truthfully or fall back, never silently
  serve stale data as current.
- TTL only on corrections (180 days) and analytics events
  (400 days). Snapshot items never expire; pruning retained
  snapshots is a deliberate publisher-side decision, not TTL.
- Item size guard at write time against the 400 KB limit.

## Item sizes (real evidence records, Jan 1, 2027)

Seed v3 items built from committed snapshots: 52,399 items,
~109 MB marshaled. Places 10,019 avg 961 B (max 1,126 B), nearby
7,579 avg 9,019 B (max 10,086 B), ZIP index 33,791 avg 868 B (max
6,325 B), name shards 225 avg 5,075 B (max 30,613 B), geo shards
728 avg 1,153 B (max 15,331 B), coverage summary 15,777 B, 19
manifests, 31 launch memberships, 6 assumptions. Largest item is
under 8% of the 400 KB limit. Four retained snapshots with GSI
projections stay well inside the 25 GB free storage tier.

## Local development (dynalite)

`dynalite` is a devDependency. Parity tests start it on an
ephemeral port and run the identical repository suite as the
in-memory transport (`tests/dynamo.test.ts`): ZIP/state search,
snapshot isolation, publish/rollback, concurrent publishers,
stale/missing manifests, nearby, launch set.

Manual seed (refuses non-local endpoints):

```bash
npx dynalite --port 8000
npm run data:seed-local   # 52,399 evidence items (v3) + publish pointer
```

The HTTP transport (`server/utils/dynamo-http.ts`) is SigV4-signed
DynamoDB JSON API over fetch, no AWS SDK dependency, so the Amplify
bundle carries no SDK and no EMFILE-style tracing risk. Credentials
are dummy locally; in production they come from the runtime role.

## Cost model ($5/month target)

us-east-1 on-demand list rates checked Jan 1, 2027: $0.125 per
million read request units, $0.625 per million write request units,
storage $0.25/GB-month (first 25 GB free), PITR $0.20/GB-month.
Model in `estimateMonthlyCost`, asserted in tests:

| Scenario                                 | Est. monthly |
| ---------------------------------------- | ------------ |
| Launch: 100k reads, monthly pool publish | ~$0.02       |
| Spike: 10M reads, 4 publishes            | ~$0.68       |
| Abuse: 100M reads                        | ~$6.26       |

On-demand has no hard spend cap, so the $5 target is enforced by
controls, not hope: CloudWatch billing alarms at $5 and $10,
per-IP API throttling on calculate/search routes, no Scan
permission in any role, and public-page caching so reads scale
with cache misses, not page views. Revisit only with real traffic.

## IAM (least privilege)

Policy documents in `docs/backend/iam/` (replace REGION/ACCOUNT at
provisioning; no long-lived access keys, roles only):

- `runtime-policy.json`: every Allow is leading-key scoped.
  GetItem on `POINTER#current`; GetItem/Query on `SNAPSHOT#*`;
  Query on the ZIP/state GSIs under `ZIP#*`/`STATE#*`; PutItem
  only under `CORRECTION#*` and `ANALYTICS#*` (analytics enabled
  Jan 2, 2027, #129; the deployed runtime policy must carry the
  `ANALYTICS#*` grant or event writes are denied and dropped),
  ReturnValues NONE; deny ceiling on everything except
  GetItem/Query/PutItem. UpdateItem stays denied, so analytics
  counts are event items counted by Query, never atomic counters.
- `publisher-policy.json`: PutItem only under `SNAPSHOT#*` and
  `POINTER#current`; verification reads scoped to the same keys;
  same deny ceiling. Rollback needs no DeleteItem and does not
  depend on export files; it verifies the previous snapshot
  before swapping. Residual: `SNAPSHOT#*` allows overwriting a
  live snapshot in place; per-publish snapshot scoping is the
  stricter option when applying. Verify GSI LeadingKeys and
  ReturnValues conditions in IAM Policy Simulator before applying.
- The live `culdei-runtime` policy created Jan 1, 2027 predates
  this scoping (its PutItem has no leading-key condition).
  Applying the scoped documents is a Donray-gated AWS account
  step; verify corrections intake and ZIP 70506 after applying.
  `tests/iam-policies.test.ts` pins the documents.

## Remaining AWS steps (Jan 1, 2027)

Provisioning, seed v3, runtime role, and budget alerts are done
(status above) and verified live Jan 1, 2027: health reports
`dataMode: live`, Hamburg shows ACS/FHFA attribution, ZIP `07419`
resolves. Remaining AWS work is launch-gated: CloudWatch alarms
need an SNS topic, and any domain or indexation change needs
Donray approval (#142). Do not create access keys; the runtime
reads role credentials Lambda injects. Amplify env vars do not
reach the SSR runtime; table/region default in code when role
credentials exist (see below). Redeploy after config-code change.

## Seed load and v3 reseed (CloudShell)

Generate the export from committed snapshots (no credentials are
read or written by the generator):

```bash
npm run data:export-seed -- --out ~/workspace/culdei-seed-v3
```

The v3 export holds 52,399 items in `items.jsonl.gz` (marshaled
PutItem payloads), plus `publish-pointer.json`, `manifest.json`
(snapshot `evidence-2027-01-01-v3`, previous
`evidence-2027-01-01-v2`), and `publish-seed.py`. BatchWriteItem
would be 2,096 chunks of 25 and is denied by the publisher policy,
so the scripted publisher is the load path: concurrent PutItem
(default 25 workers, adaptive retries), resumable through
`publish-progress.json`, publish pointer last with a version
condition. Snapshots are immutable, so v3 loads beside v2 and
readers never see a half-loaded snapshot; v2 remains the rollback
target.

Executed Jan 1, 2027 and verified live (ZIP 70506). The same
procedure is the reference for the next reseed: upload the export
directory to CloudShell, then:

```bash
cd culdei-seed-v3
python3 publish-seed.py --validate-only
python3 publish-seed.py
```

If the publish is interrupted, rerun `python3 publish-seed.py`;
completed items are skipped. The pointer must then name
`evidence-2027-01-01-v3` with previous `evidence-2027-01-01-v2`.
Verify: health reports live data, ZIP `70506` offers Lafayette
and Scott as a choice, and the Hamburg result keeps nearby
Matamoras, Port Jervis, Franklin first with the farther tier
(Bangor, Honesdale, Monticello). Rollback:
`python3 publish-seed.py --rollback` swaps current/previous with
the same version condition; any-ZIP coverage then returns to the
v2 45-place behavior and nothing else changes.

## Runtime configuration and fallback

Real data is enabled when role credentials are present
(`server/utils/runtime-data.ts`): table defaults to `culdei`,
`CULDEI_DYNAMODB_TABLE` overrides it, and
`CULDEI_DYNAMODB_TABLE=off` forces labeled sample. Region
comes from `CULDEI_DYNAMODB_REGION` or `AWS_REGION` (default
us-east-1); `CULDEI_DYNAMODB_ENDPOINT` overrides the endpoint for
local dynalite only. Unconfigured, unreachable, unpublished,
missing-place, or stale (manifests over 400 days) all fall back
to labeled sample seeds: stale real data is never served as
current and sample data is never labeled real. Snapshot and
place reads cache in memory for 60 seconds per warm instance.

## Rollback

1. Read `POINTER#current`, note `previousSnapshotId`.
2. `rollbackSnapshot()` conditional-writes the pointer swapped,
   version + 1.
3. Verify Hamburg golden numbers against the restored snapshot.
4. Leave bad snapshot items for diagnosis; fix forward with a new
   snapshot, never edit published items.

## Blockers

Snapshot pruning policy (how
many retained) is a publisher decision at first real publish;
storage math above assumes 4. Held-out sale-price validation is
still open, so accuracy claims stay method-check only.
