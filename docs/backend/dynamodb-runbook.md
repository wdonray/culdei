# DynamoDB runbook (ticket #125, BE-004)

Status Jan 1, 2027 (#140/#141): Donray approved AWS setup. Table
`culdei` is provisioned in us-east-1 (on-demand, pk/sk, `gsi1-zip`,
`gsi2-state`, PITR on, deletion protection on, TTL `expiresAt`).
Seed pointer `evidence-2027-01-01` (v1) is loaded; the v2 reseed
below (`evidence-2027-01-01-v2`, nearby candidate pool for #128)
must publish before the farther tier can render live, and until it
does runtime serves v1 nearby rows with no farther button. Policy
`culdei-runtime` is attached to the Amplify SSR compute role
`culdei-ssr-compute-role`, and no access keys exist. AWS Budget
`culdei-cost` ($5/month, DynamoDB-scoped) exists; alert recipients
are pending email confirmation. Amplify environment variables are
build-time only and never reach the SSR Lambda (found Jan 1, 2027:
env vars set, health still `sample-seed`), so runtime config
defaults to table `culdei` / us-east-1 whenever Lambda role
credentials are present. Baking `.env.production` in amplify.yml
was evaluated and rejected as primary: it duplicates config into
build artifacts and still needs a redeploy per change, while the
code default is one tested branch with explicit override/disable. No
culdei.com domain, public launch, Realtor notice, or indexation.

## Design decision

Single table `culdei`, on-demand billing, string `pk`/`sk`, two
sparse GSIs populated only by place items. Snapshot-owned items live
under `SNAPSHOT#<snapshotId>` so snapshots are immutable: publish is
one conditional pointer write, rollback is the same write reversed.
The Dec 31 `PLACE#<id>/META` keying was replaced because publishing
overwrote prior place items, making rollback restore nothing.

| PK                     | SK                    | Item                         |
| ---------------------- | --------------------- | ---------------------------- |
| `POINTER#current`      | `PUBLISH`             | Publish pointer + version    |
| `SNAPSHOT#<id>`        | `MANIFEST#<sourceId>` | Source manifest + license    |
| `SNAPSHOT#<id>`        | `PLACE#<placeId>`     | Place record (pool + launch) |
| `SNAPSHOT#<id>`        | `NEARBY#<originId>`   | Nearby rows for one origin   |
| `SNAPSHOT#<id>`        | `LAUNCH#<placeId>`    | Launch membership + rank     |
| `SNAPSHOT#<id>`        | `ASSUMPTION#<key>`    | Assumption registry entry    |
| `CONFIG#<key>`         | `META`                | Site configuration           |
| `CORRECTION#<placeId>` | `<isoTimestamp>`      | Correction report (180d TTL) |
| `ANALYTICS#<date>`     | `AGGREGATE#<name>`    | Daily aggregates (400d TTL)  |

Access patterns (GetItem/Query only, never Scan): current snapshot
(pointer + manifest query), place by slug (GetItem), place by ZIP
(GSI1 `gsi1-zip`: `ZIP#<zip>` -> `SNAP#<id>#<placeId>`), places by
state (GSI2 `gsi2-state`: `STATE#<st>` -> `SNAP#<id>#ZIP#<zip>#<id>`),
nearby by origin (GetItem), launch set and assumptions (Query with
SK prefix). Snapshot id inside GSI sort keys means a ZIP/state query
filters to the published snapshot in the key condition, so retained
old snapshots never leak into current reads.

Rules in every transport:

- Budget and cash are calculated, never stored or logged.
  `assertNoPersonalFinanceFields` rejects budget/cash fields at any
  depth before write, including analytics and corrections.
- Pure numbers only: integer cents, basis points, tenths of a mile,
  microdegrees. Frontend formats by locale.
- Publish/rollback are conditional writes on pointer `version`
  (optimistic concurrency). Two racing publishers: exactly one wins,
  proven in parity tests on both transports.
- Staleness: `resolveCurrentSnapshot` flags manifests retrieved
  over 400 days ago and pointers naming missing snapshots. Runtime
  must surface the date truthfully or fall back, never silently
  serve stale data as current.
- TTL only on corrections (180 days) and analytics aggregates
  (400 days). Snapshot items never expire; pruning retained
  snapshots is a deliberate publisher-side decision, not TTL.
- Item size guard at write time against the 400 KB limit.

## Item sizes (real evidence records, Jan 1, 2027)

Seed items built from committed snapshots (v2, nearby candidate
pool included): 45 places avg 640 B (max 711 B), 45 nearby avg
5,618 B (max 5,894 B), 31 launch memberships avg 138 B, 6
assumptions avg 527 B, 7 manifests avg 844 B. Largest item is
~1.5% of the 400 KB limit. The 7,570-place
nearby pool at ~700 B/place with 4 retained snapshots and both GSI
projections is ~0.05 GB, inside the 25 GB free storage tier.

## Local development (dynalite)

`dynalite` is a devDependency. Parity tests start it on an
ephemeral port and run the identical repository suite as the
in-memory transport (`tests/dynamo.test.ts`): ZIP/state search,
snapshot isolation, publish/rollback, concurrent publishers,
stale/missing manifests, nearby, launch set.

Manual seed (refuses non-local endpoints):

```bash
npx dynalite --port 8000
npm run data:seed-local   # 134 evidence items (v2) + publish pointer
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

- `runtime-policy.json`: GetItem/Query on table + both GSIs;
  PutItem only under `CORRECTION#*`/`ANALYTICS#*` leading keys;
  explicit deny on Scan/Delete/batch/admin.
- `publisher-policy.json`: PutItem only under `SNAPSHOT#*`,
  `POINTER#current`, `CONFIG#*`; GetItem/Query for verification;
  same deny block. Rollback needs no DeleteItem.

## Remaining AWS steps (Jan 1, 2027)

Provisioning is done (status above). Remaining, in order:

1. Confirm the `culdei-cost` budget alert email so alerts deliver.
2. Load the seed export (below) into table `culdei`.
3. Attach policy `culdei-runtime` to the Amplify app's Lambda
   execution role (the SSR compute role). Do not create access
   keys; the runtime reads role credentials from the environment
   (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
   `AWS_SESSION_TOKEN`) that Lambda injects.
4. Amplify env vars do not reach the SSR runtime; table/region
   default in code when role credentials exist (see below).
   Redeploy after any config-code change.
5. Verify: `GET /api/health` reports real data mode, Hamburg
   result shows ACS/FHFA source line with attribution, ZIP search
   `07419` resolves Hamburg, and the budget alarm exists.

## Seed load and v2 reseed (CloudShell or CLI)

Generate the export from committed snapshots (no credentials are
read or written by the generator):

```bash
npm run data:export-seed -- --out ~/workspace/culdei-seed-v2
```

The v2 export holds 134 items in `batch-01.json` through
`batch-06.json` (at most 25 PutRequests each, the DynamoDB
batch-write limit), plus `publish-pointer.json` and
`manifest.json` (snapshot `evidence-2027-01-01-v2`, previous
`evidence-2027-01-01`, pointer version 2). Item count is unchanged
from v1; each of the 45 NEARBY items now carries the stratified
candidate pool (up to eight same-radius plus eight farther-annulus
rows) and `fartherRadiusMiles` instead of only the top five.
Snapshots are immutable, so v2 loads beside v1 and the pointer
moves last; v1 remains the rollback target. Upload the export
directory to CloudShell (or run where AWS CLI credentials for the
account already exist), then:

```bash
cd culdei-seed-v2
for f in batch-*.json; do
  aws dynamodb batch-write-item --region us-east-1 \
    --request-items "file://$f"
done
```

After each file, confirm the response has empty
`UnprocessedItems`; retry only the unprocessed items if any
appear. When every batch is clean, publish last:

```bash
aws dynamodb batch-write-item --region us-east-1 \
  --request-items file://publish-pointer.json
aws dynamodb get-item --region us-east-1 --table-name culdei \
  --key '{"pk":{"S":"POINTER#current"},"sk":{"S":"PUBLISH"}}'
```

The pointer must name `evidence-2027-01-01-v2` with previous
`evidence-2027-01-01`. Writing the pointer last means readers never
see a half-loaded snapshot; before it, runtime keeps serving the
v1 nearby rows (same first three, no farther tier). After publish,
verify the Hamburg result: nearby radius 25 with Matamoras, Port
Jervis, Franklin first, and a farther button offering three places
within 50 straight-line miles (Bangor, Honesdale, Monticello).
Rollback is the pointer write reversed to v1; the farther button
then disappears and nothing else changes.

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

Seed load, runtime-policy attachment, Amplify env vars, and
budget-alert confirmation remain (above); until they finish the
preview shows labeled sample data. Snapshot pruning policy (how
many retained) is a publisher decision at first real publish;
storage math above assumes 4. Held-out sale-price validation is
still open, so accuracy claims stay method-check only.
