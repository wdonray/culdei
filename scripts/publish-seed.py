#!/usr/bin/env python3
"""Publish a Culdei seed export to DynamoDB (#123, seed v3).

Why a script: snapshot v3 holds ~52k items. BatchWriteItem would
need ~2,100 request files and the publisher IAM policy denies
BatchWriteItem anyway; it allows PutItem under SNAPSHOT#* and
POINTER#current only. This publisher uses PutItem with bounded
concurrency, records progress so an interrupted run resumes where
it stopped, verifies counts, and writes the publish pointer last
with a version condition so readers never see a half-loaded
snapshot and two publishers cannot race.

Run in AWS CloudShell (boto3 and account credentials are already
there) or anywhere the AWS CLI credential chain resolves:

  cd culdei-seed-v3
  python3 publish-seed.py --validate-only   # no AWS calls
  python3 publish-seed.py                   # publish, pointer last
  python3 publish-seed.py --rollback        # pointer back to previous

Options: --table culdei --region us-east-1 --concurrency 25
Progress lives in publish-progress.json beside the export; delete
it only to force a full re-put (puts are idempotent).
"""

import argparse
import gzip
import hashlib
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))


def load_json(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as handle:
        return json.load(handle)


def load_items():
    """Return (items, sha256 of the uncompressed payload bytes)."""
    items = []
    gz_path = os.path.join(HERE, "items.jsonl.gz")
    if os.path.exists(gz_path) and os.path.exists(
        os.path.join(HERE, "items.jsonl")
    ):
        raise SystemExit(
            "Both items.jsonl.gz and items.jsonl exist; remove the "
            "stale one instead of guessing which export to publish."
        )
    opener = gzip.open if os.path.exists(gz_path) else open
    path = gz_path if os.path.exists(gz_path) else os.path.join(HERE, "items.jsonl")
    digest = hashlib.sha256()
    with opener(path, "rb") as handle:
        for raw in handle:
            digest.update(raw)
            line = raw.decode("utf-8").strip()
            if line:
                items.append(json.loads(line))
    return items, digest.hexdigest()


def finance_field_issues(value, where):
    """Budget/cash fields are personal data at any nesting depth."""
    issues = []
    if isinstance(value, dict):
        for name, child in value.items():
            if "budget" in name.lower() or "cash" in name.lower():
                issues.append(f"personal finance field {name} at {where}")
            issues.extend(finance_field_issues(child, f"{where}.{name}"))
    elif isinstance(value, list):
        for index, child in enumerate(value):
            issues.extend(finance_field_issues(child, f"{where}[{index}]"))
    return issues


ALLOWED_SK_PREFIXES = (
    "MANIFEST#",
    "PLACE#",
    "ZIP#",
    "SUMMARY#",
    "NAME#",
    "GEO#",
    "NEARBY#",
    "LAUNCH#",
    "ASSUMPTION#",
)
ATTRIBUTE_TYPES = {"S", "N", "BOOL", "NULL", "L", "M", "SS", "NS", "BS", "B"}
MAX_ITEM_BYTES = 400 * 1024  # DynamoDB item size limit


def attribute_shape_issues(value, where):
    """A marshaled attribute is exactly one type key, recursively."""
    if not isinstance(value, dict) or len(value) != 1:
        return [f"attribute at {where} is not a single typed value"]
    (kind, inner), = value.items()
    if kind not in ATTRIBUTE_TYPES:
        return [f"attribute at {where} has unknown type {kind}"]
    if kind == "M":
        if not isinstance(inner, dict):
            return [f"map at {where} is not an object"]
        issues = []
        for name, child in inner.items():
            issues.extend(attribute_shape_issues(child, f"{where}.{name}"))
        return issues
    if kind == "L":
        if not isinstance(inner, list):
            return [f"list at {where} is not a list"]
        issues = []
        for index, child in enumerate(inner):
            issues.extend(attribute_shape_issues(child, f"{where}[{index}]"))
        return issues
    if kind in ("S", "N", "B") and not isinstance(inner, str):
        return [f"{kind} at {where} is not a string"]
    if kind == "BOOL" and not isinstance(inner, bool):
        return [f"BOOL at {where} is not a boolean"]
    return []


def validate(manifest, items, pointer, items_sha256=None):
    issues = []
    snapshot_id = manifest.get("snapshotId", "")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}", snapshot_id or ""):
        issues.append(f"manifest snapshotId {snapshot_id!r} is not valid")
    expected_digest = manifest.get("itemsSha256")
    if not expected_digest:
        issues.append(
            "manifest has no itemsSha256; regenerate the export "
            "instead of publishing unverified bytes"
        )
    elif items_sha256 is not None and expected_digest != items_sha256:
        issues.append("items payload sha256 does not match manifest")
    if not isinstance(manifest.get("itemCount"), int):
        issues.append("manifest itemCount is not an integer")
        return issues
    if len(items) != manifest["itemCount"]:
        issues.append(
            f"item count {len(items)} != manifest {manifest['itemCount']}"
        )
    seen = set()
    by_type = {}
    zip_70506 = None
    hamburg = None
    for item in items:
        pk = item.get("pk", {}).get("S", "")
        sk = item.get("sk", {}).get("S", "")
        key = (pk, sk)
        if key in seen:
            issues.append(f"duplicate key {pk} {sk}")
        seen.add(key)
        item_type = item.get("itemType", {}).get("S", "")
        by_type[item_type] = by_type.get(item_type, 0) + 1
        if sk == "ZIP#70506":
            zip_70506 = item
        if sk == "PLACE#hamburg-nj":
            hamburg = item
        if pk != f"SNAPSHOT#{snapshot_id}":
            issues.append(f"item pk {pk} is outside snapshot {snapshot_id}")
        if not sk.startswith(ALLOWED_SK_PREFIXES):
            issues.append(f"item sk {sk} has an unknown prefix")
        if "expiresAt" in item:
            issues.append(f"snapshot item {pk} {sk} must never expire")
        item_snapshot = item.get("snapshotId", {}).get("S")
        if item_snapshot is not None and item_snapshot != snapshot_id:
            issues.append(f"item {pk} {sk} snapshotId is {item_snapshot}")
        for gsi_sk in ("gsi1sk", "gsi2sk"):
            value = item.get(gsi_sk, {}).get("S")
            if value is not None and not value.startswith(
                f"SNAP#{snapshot_id}#"
            ):
                issues.append(
                    f"item {pk} {sk} {gsi_sk} points outside the snapshot"
                )
        issues.extend(finance_field_issues(item, f"{pk} {sk}"))
        if len(json.dumps(item).encode("utf-8")) > MAX_ITEM_BYTES:
            issues.append(f"item {pk} {sk} exceeds the 400 KB limit")
        for field, value in item.items():
            if "budget" in field.lower() or "cash" in field.lower():
                issues.append(f"personal finance field {field} in {pk} {sk}")
            issues.extend(
                attribute_shape_issues(value, f"{pk} {sk} {field}")
            )
            if len(issues) > 50:
                return issues + ["too many issues; stopping early"]
    if not isinstance(manifest.get("itemCountsByType"), dict):
        issues.append("manifest itemCountsByType is missing")
        return issues
    for item_type, expected in manifest["itemCountsByType"].items():
        if by_type.get(item_type, 0) != expected:
            issues.append(
                f"{item_type} count {by_type.get(item_type, 0)} != {expected}"
            )
    if set(by_type) != set(manifest["itemCountsByType"]):
        issues.append(
            f"item types {sorted(by_type)} != manifest "
            f"{sorted(manifest['itemCountsByType'])}"
        )
    if hamburg is None:
        issues.append("hamburg-nj place missing")
    elif hamburg.get("zip", {}).get("S") != "07419":
        issues.append("hamburg-nj zip missing")
    if zip_70506 is None:
        issues.append("ZIP 70506 resolution missing")
    else:
        candidates = zip_70506.get("candidates", {}).get("L", [])
        names = [
            candidate.get("M", {}).get("name", {}).get("S", "")
            for candidate in candidates
        ]
        if names != ["Lafayette", "Scott"]:
            issues.append(f"ZIP 70506 candidates {names} != Lafayette, Scott")
        if zip_70506.get("kind", {}).get("S") != "choice":
            issues.append("ZIP 70506 kind is not choice")
    pointer_snapshot = pointer.get("currentSnapshotId", {}).get("S")
    if pointer_snapshot != manifest["snapshotId"]:
        issues.append("pointer snapshot does not match manifest")
    if pointer.get("pk", {}).get("S") != "POINTER#current":
        issues.append("pointer pk is not POINTER#current")
    previous = pointer.get("previousSnapshotId", {}).get("S")
    if previous is not None and previous == pointer_snapshot:
        issues.append("pointer previous snapshot equals current")
    if pointer.get("sk", {}).get("S") != "PUBLISH":
        issues.append("pointer sk is not PUBLISH")
    for field, value in pointer.items():
        issues.extend(attribute_shape_issues(value, f"pointer {field}"))
    return issues


def make_client(region):
    import boto3
    from botocore.config import Config

    return boto3.client(
        "dynamodb",
        region_name=region,
        config=Config(retries={"max_attempts": 10, "mode": "adaptive"}),
    )


def read_pointer(client, table):
    result = client.get_item(
        TableName=table,
        Key={"pk": {"S": "POINTER#current"}, "sk": {"S": "PUBLISH"}},
        ConsistentRead=True,
    )
    return result.get("Item")


def rollback(client, table):
    """Emergency rollback: never depends on export files being healthy."""
    from botocore.exceptions import ClientError

    current = read_pointer(client, table)
    if not current or "previousSnapshotId" not in current:
        print("No previous snapshot recorded; nothing to roll back.")
        return 1
    previous_id = current["previousSnapshotId"]["S"]
    summary = client.get_item(
        TableName=table,
        Key={
            "pk": {"S": f"SNAPSHOT#{previous_id}"},
            "sk": {"S": "PLACE#hamburg-nj"},
        },
        ConsistentRead=True,
    ).get("Item")
    if not summary:
        print(
            f"Previous snapshot {previous_id} has no Hamburg place item; "
            "refusing to roll back to an incomplete snapshot."
        )
        return 1
    version = int(current["version"]["N"])
    rolled = dict(current)
    rolled["currentSnapshotId"] = current["previousSnapshotId"]
    rolled["previousSnapshotId"] = current["currentSnapshotId"]
    rolled["version"] = {"N": str(version + 1)}
    try:
        client.put_item(
            TableName=table,
            Item=rolled,
            ConditionExpression="version = :version",
            ExpressionAttributeValues={":version": {"N": str(version)}},
        )
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            print("Pointer changed under us; re-run rollback safely.")
            return 1
        raise
    print(f"Rolled back to {previous_id} (pointer version {version + 1}).")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--table", default="culdei")
    parser.add_argument("--region", default="us-east-1")
    parser.add_argument("--concurrency", type=int, default=25)
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.concurrency <= 100:
        parser.error("--concurrency must be between 1 and 100")
    if not re.fullmatch(r"[A-Za-z0-9_.-]{3,255}", args.table):
        parser.error("--table is not a valid DynamoDB table name")
    if not re.fullmatch(r"[a-z]{2}(-[a-z]+)+-[0-9]", args.region):
        parser.error("--region is not a valid AWS region")

    if args.rollback:
        return rollback(make_client(args.region), args.table)

    manifest = load_json("manifest.json")
    if manifest.get("tableName") and args.table != manifest["tableName"]:
        parser.error(
            f"--table {args.table} != manifest tableName "
            f"{manifest['tableName']}"
        )
    items, items_sha256 = load_items()
    pointer = load_json("publish-pointer.json")
    issues = validate(manifest, items, pointer, items_sha256)
    if issues:
        print("Export validation failed:")
        for issue in issues:
            print(f"- {issue}")
        return 1
    print(
        f"Export valid: {len(items)} items, snapshot "
        f"{manifest['snapshotId']}, coverage {manifest.get('zipCoverage')}."
    )
    if args.validate_only:
        return 0

    from botocore.exceptions import ClientError

    client = make_client(args.region)

    def current_pointer():
        return read_pointer(client, args.table)

    progress_path = os.path.join(HERE, "publish-progress.json")

    def write_progress():
        # Atomic replace: a crash mid-write must not corrupt resume state.
        tmp_path = progress_path + ".tmp"
        with open(tmp_path, "w", encoding="utf-8") as handle:
            json.dump(
                {
                    "snapshotId": manifest["snapshotId"],
                    "itemsSha256": items_sha256,
                    "table": args.table,
                    "region": args.region,
                    "doneIndexes": sorted(done),
                },
                handle,
            )
        os.replace(tmp_path, progress_path)

    done = set()
    if os.path.exists(progress_path):
        with open(progress_path, encoding="utf-8") as handle:
            progress = json.load(handle)
        if progress.get("snapshotId") == manifest["snapshotId"]:
            if progress.get("table") not in (None, args.table) or progress.get(
                "region"
            ) not in (None, args.region):
                print(
                    "Progress file belongs to another table/region; "
                    "refusing to skip items."
                )
                return 1
            if progress.get("itemsSha256") not in (None, items_sha256):
                print(
                    "Progress file belongs to different export bytes; "
                    "refusing to skip items. Delete publish-progress.json "
                    "to force a full re-put."
                )
                return 1
            indexes = progress.get("doneIndexes", [])
            if not all(
                isinstance(index, int) and not isinstance(index, bool) and 0 <= index < len(items)
                for index in indexes
            ):
                print("Progress file has out-of-range indexes; refusing.")
                return 1
            done = set(indexes)
    print(f"Resuming with {len(done)} of {len(items)} items already put.")

    lock = threading.Lock()
    completed = [len(done)]

    def put_one(index):
        if index in done:
            return index
        client.put_item(TableName=args.table, Item=items[index])
        with lock:
            done.add(index)
            completed[0] += 1
            if completed[0] % 500 == 0 or completed[0] == len(items):
                write_progress()
                print(f"Put {completed[0]} of {len(items)} items.")
        return index

    started = time.time()
    with ThreadPoolExecutor(max_workers=args.concurrency) as executor:
        futures = [
            executor.submit(put_one, index) for index in range(len(items))
        ]
        for future in as_completed(futures):
            future.result()  # raises on failure; progress file resumes
    write_progress()
    print(
        f"All {len(items)} items put in {time.time() - started:.0f}s. "
        "Verifying stored count before moving the pointer."
    )
    stored = 0
    start_key = None
    while True:
        query = {
            "TableName": args.table,
            "KeyConditionExpression": "pk = :pk",
            "ExpressionAttributeValues": {
                ":pk": {"S": f"SNAPSHOT#{manifest['snapshotId']}"}
            },
            "Select": "COUNT",
            "ConsistentRead": True,
        }
        if start_key:
            query["ExclusiveStartKey"] = start_key
        page = client.query(**query)
        stored += page.get("Count", 0)
        start_key = page.get("LastEvaluatedKey")
        if not start_key:
            break
    if stored != len(items):
        print(
            f"Stored count {stored} != export count {len(items)}; "
            "pointer untouched. Re-run to resume."
        )
        return 1
    print(f"Stored count verified: {stored}. Moving pointer last.")

    current = current_pointer()
    if current and current.get("currentSnapshotId", {}).get("S") == manifest[
        "snapshotId"
    ]:
        print(f"Pointer already names {manifest['snapshotId']}; done.")
        return 0
    version = int(current["version"]["N"]) if current else 0
    new_pointer = dict(pointer)
    new_pointer["version"] = {"N": str(version + 1)}
    if current and "currentSnapshotId" in current:
        new_pointer["previousSnapshotId"] = current["currentSnapshotId"]
    try:
        if current:
            client.put_item(
                TableName=args.table,
                Item=new_pointer,
                ConditionExpression="version = :version",
                ExpressionAttributeValues={":version": {"N": str(version)}},
            )
        else:
            client.put_item(
                TableName=args.table,
                Item=new_pointer,
                ConditionExpression="attribute_not_exists(pk)",
            )
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            print("Pointer changed under us; re-run to publish safely.")
            return 1
        raise
    print(
        f"Published {manifest['snapshotId']} (pointer version "
        f"{version + 1}, previous "
        f"{new_pointer.get('previousSnapshotId', {}).get('S')})."
    )
    print(
        "Verify: health dataMode live, ZIP 70506 offers Lafayette "
        "and Scott, Hamburg nearby Matamoras/Port Jervis/Franklin."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
