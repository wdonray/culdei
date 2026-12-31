# DynamoDB runbook (ticket #125, BE-004)

Status: design and local adapter only. **No AWS resources exist and none
may be created without Donray's explicit approval** (spending and
account setup are his decisions). This runbook is the exact plan to
execute after that approval; until then the in-memory repository in
`server/utils/dynamo.ts` is the local stand-in.

## Table design

Single table `culdei`, on-demand billing, partition key `pk` (string),
sort key `sk` (string). One GSI, `gsi1-search`, partition key `gsi1pk`,
sort key `gsi1sk`, projection ALL, populated only by place items.

| PK                       | SK                 | Item                                           |
| ------------------------ | ------------------ | ---------------------------------------------- |
| `PLACE#<placeId>`        | `META`             | Place record for the published snapshot        |
| `SNAPSHOT#<snapshotId>`  | `MANIFEST`         | Ingestion manifest incl. license record        |
| `POINTER#current`        | `PUBLISH`          | Publish pointer: current/previous id + version |
| `CONFIG#<key>`           | `META`             | Site configuration                             |
| `ASSUMPTION#<key>`       | `META`             | Assumption registry entry (cents/bps + source) |
| `CORRECTION#<placeId>`   | `<isoTimestamp>`   | User correction report (no personal finance)   |
| `ANALYTICS#<yyyy-mm-dd>` | `AGGREGATE#<name>` | Daily aggregate counters only                  |

GSI1 keys for places: `gsi1pk = STATE#<state>`,
`gsi1sk = ZIP#<zip>#<placeId>`, so state/ZIP search is a Query, never a
Scan.

Rules that hold in every adapter:

- Budget and cash are calculated, never stored or logged.
  `assertNoPersonalFinanceFields` rejects any item carrying a
  budget/cash field at any depth before write.
- Money is integer cents, rates are integer basis points. The frontend
  formats; the table stores pure numbers.
- Snapshots are immutable. Publishing moves `POINTER#current` with a
  conditional write on `version` (optimistic concurrency); rollback
  moves it back. Snapshot items are never edited in place.
- Analytics items are aggregates (counts, bands) with no per-user
  figures.

## Local development (dynalite)

The repository contract (`CuldeiRepository`) is tested against
`InMemoryRepository`, which mirrors DynamoDB semantics that matter
here: copy-on-write/read, partition query ordering, GSI search
ordering, and conditional pointer writes. No dynalite or AWS SDK
dependency is added yet; adding one is a deliberate decision for the
provisioning step, not a drive-by.

To run dynalite locally for manual checks (throwaway, not a repo
dependency):

```bash
mkdir -p /tmp/dynalite && cd /tmp/dynalite
npm install dynalite
node -e "require('dynalite')().listen(8000, () => console.log('up'))"
```

Point a DocumentClient at `http://localhost:8000` with dummy
credentials. The item mappers in `server/utils/dynamo.ts` produce plain
document items that dynalite stores unchanged.

## Provisioning (gated on Donray approval)

Do not run any of this until Donray approves AWS setup and spending.

1. Create the table: on-demand, `pk`/`sk` string keys, GSI
   `gsi1-search` (`gsi1pk`/`gsi1sk`), point-in-time recovery on,
   deletion protection on, server-side encryption with the AWS-owned
   key.
2. Create two IAM roles (below). No long-lived access keys; the Nitro
   runtime and the ingestion job assume roles.
3. Set a CloudWatch billing alarm at $5/month and a second at $10,
   plus a per-table consumed-capacity alarm. The $5/month figure is a
   target with alerts and throttles, not a guaranteed hard cap:
   on-demand DynamoDB has no hard spend cap, so the alarm plus API
   throttling is the control.
4. Throttle the calculate/search API routes (per-IP rate limit) so a
   traffic spike cannot turn into a storage bill.
5. Load the first snapshot through the ingestion gate
   (`validateManifest` must pass), write place items, then move the
   publish pointer with a conditional write.
6. Verify: read the pointer, query one place, run the Hamburg golden
   check against stored data, confirm the billing alarm exists.

## IAM (least privilege)

Runtime role (Nitro API, read-mostly):

- `dynamodb:GetItem`, `dynamodb:Query` on the table and `gsi1-search`.
- `dynamodb:PutItem` only for `CORRECTION#*` and `ANALYTICS#*`
  partition keys (condition on `dynamodb:LeadingKeys`).
- No `Scan`, no `DeleteItem`, no table administration.

Publisher role (ingestion job only):

- `dynamodb:PutItem` for `PLACE#*`, `SNAPSHOT#*`, `ASSUMPTION#*`,
  `CONFIG#*`.
- `dynamodb:PutItem` on `POINTER#current` with a condition expression
  on `version` for publish/rollback.
- `dynamodb:GetItem`, `dynamodb:Query` for verification reads.
- No `DeleteItem`: rollback is a pointer move, never a delete.

## Cost shape

On-demand pricing is per request; at MVP traffic (place reads served
from a small published snapshot, writes only on publish and aggregate
counters) expected storage and request cost is well under the
$5/month target. The risks are a traffic spike (mitigated by API
throttling and the billing alarm) and accidental scans (prevented by
IAM: no `Scan` permission). Revisit reserved capacity only with real
traffic data; do not pre-buy.

## Rollback

1. Read `POINTER#current` and note `previousSnapshotId`.
2. Conditional-write the pointer with current/previous swapped and
   `version + 1` (the `rollbackSnapshot` transition in
   `server/utils/ingestion.ts`).
3. Verify the Hamburg golden numbers against the restored snapshot.
4. Leave the bad snapshot items in place for diagnosis; fix forward
   with a new snapshot, never by editing published items.
