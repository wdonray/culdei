# DynamoDB runbook (ticket #125, BE-004)

Status Jan 1, 2027: schema, repository, local dynalite parity, seed
script, IAM policies, and cost model are built and tested. **No AWS
resources exist and none may be created without Donray's explicit
approval** (#141; spending and account setup are his decisions).
Runtime still serves labeled sample seeds; nothing here is displayed.

## Design decision

Single table `culdei`, on-demand billing, string `pk`/`sk`, two
sparse GSIs populated only by place items. Snapshot-owned items live
under `SNAPSHOT#<snapshotId>` so snapshots are immutable: publish is
one conditional pointer write, rollback is the same write reversed.
The Dec 31 `PLACE#<id>/META` keying was replaced because publishing
overwrote prior place items, making rollback restore nothing.

| PK                     | SK                    | Item                          |
| ---------------------- | --------------------- | ----------------------------- |
| `POINTER#current`      | `PUBLISH`             | Publish pointer + version     |
| `SNAPSHOT#<id>`        | `MANIFEST#<sourceId>` | Source manifest + license     |
| `SNAPSHOT#<id>`        | `PLACE#<placeId>`     | Place record (pool + launch)  |
| `SNAPSHOT#<id>`        | `NEARBY#<originId>`   | Nearby rows for one origin    |
| `SNAPSHOT#<id>`        | `LAUNCH#<placeId>`    | Launch membership + rank      |
| `SNAPSHOT#<id>`        | `ASSUMPTION#<key>`    | Assumption registry entry     |
| `CONFIG#<key>`         | `META`                | Site configuration            |
| `CORRECTION#<placeId>` | `<isoTimestamp>`      | Correction report (180d TTL)  |
| `ANALYTICS#<date>`     | `AGGREGATE#<name>`    | Daily aggregates (400d TTL)   |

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

Seed items built from committed snapshots: 45 places avg 505 B
(max 535 B), 45 nearby avg 1,144 B (max 1,300 B), 31 launch
memberships avg 132 B, 6 assumptions avg 521 B, 7 manifests avg
838 B. Largest item is ~0.3% of the 400 KB limit. The 7,570-place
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
npm run data:seed-local   # 134 evidence items + publish pointer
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

| Scenario                                   | Est. monthly |
| ------------------------------------------ | ------------ |
| Launch: 100k reads, monthly pool publish   | ~$0.02       |
| Spike: 10M reads, 4 publishes              | ~$0.68       |
| Abuse: 100M reads                          | ~$6.26       |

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

## Provisioning checklist (gated on #141 Donray approval)

Do not run any of this until Donray approves AWS setup and spending.

1. Create table `culdei`: on-demand, `pk`/`sk`, GSIs `gsi1-zip` and
   `gsi2-state` (projection ALL), PITR on, deletion protection on,
   AWS-owned-key encryption, TTL on `expiresAt`.
2. Create runtime and publisher roles from `docs/backend/iam/`.
3. Billing alarms $5/$10 plus consumed-capacity alarm; API
   throttling verified before the pointer first moves.
4. Load snapshot through the evidence gate (`npm run data:verify`
   clean), seed items, conditional publish, verify pointer +
   Hamburg golden + one ZIP query + billing alarm exists.
5. Display wiring is a separate gate (attribution, display
   ratification); provisioning alone displays nothing.

## Rollback

1. Read `POINTER#current`, note `previousSnapshotId`.
2. `rollbackSnapshot()` conditional-writes the pointer swapped,
   version + 1.
3. Verify Hamburg golden numbers against the restored snapshot.
4. Leave bad snapshot items for diagnosis; fix forward with a new
   snapshot, never edit published items.

## Blockers

Provisioning, IAM creation, alarms, and any spending wait on #141.
Display wiring waits on attribution placement and display
ratification. Snapshot pruning policy (how many retained) is a
publisher decision at first real publish; storage math above
assumes 4.
