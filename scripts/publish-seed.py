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
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))


def load_json(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as handle:
        return json.load(handle)


def load_items():
    items = []
    gz_path = os.path.join(HERE, "items.jsonl.gz")
    opener = gzip.open if os.path.exists(gz_path) else open
    path = gz_path if os.path.exists(gz_path) else os.path.join(HERE, "items.jsonl")
    with opener(path, "rt", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                items.append(json.loads(line))
    return items


def validate(manifest, items, pointer):
    issues = []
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
        for field in item:
            if "budget" in field.lower() or "cash" in field.lower():
                issues.append(f"personal finance field {field} in {pk} {sk}")
    for item_type, expected in manifest["itemCountsByType"].items():
        if by_type.get(item_type, 0) != expected:
            issues.append(
                f"{item_type} count {by_type.get(item_type, 0)} != {expected}"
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
    return issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--table", default="culdei")
    parser.add_argument("--region", default="us-east-1")
    parser.add_argument("--concurrency", type=int, default=25)
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    args = parser.parse_args()

    manifest = load_json("manifest.json")
    items = load_items()
    pointer = load_json("publish-pointer.json")
    issues = validate(manifest, items, pointer)
    if issues:
        print("Export validation failed:")
        for issue in issues:
            print(f"- {issue}")
        return 1
    print(
        f"Export valid: {len(items)} items, snapshot "
        f"{manifest['snapshotId']}, coverage {manifest['zipCoverage']}."
    )
    if args.validate_only:
        return 0

    import boto3
    from botocore.config import Config
    from botocore.exceptions import ClientError

    client = boto3.client(
        "dynamodb",
        region_name=args.region,
        config=Config(retries={"max_attempts": 10, "mode": "adaptive"}),
    )

    def current_pointer():
        result = client.get_item(
            TableName=args.table,
            Key={"pk": {"S": "POINTER#current"}, "sk": {"S": "PUBLISH"}},
            ConsistentRead=True,
        )
        return result.get("Item")

    if args.rollback:
        current = current_pointer()
        if not current or "previousSnapshotId" not in current:
            print("No previous snapshot recorded; nothing to roll back.")
            return 1
        version = int(current["version"]["N"])
        rolled = dict(current)
        rolled["currentSnapshotId"] = current["previousSnapshotId"]
        rolled["previousSnapshotId"] = current["currentSnapshotId"]
        rolled["version"] = {"N": str(version + 1)}
        client.put_item(
            TableName=args.table,
            Item=rolled,
            ConditionExpression="version = :version",
            ExpressionAttributeValues={":version": {"N": str(version)}},
        )
        print(
            f"Rolled back to {rolled['currentSnapshotId']['S']} "
            f"(pointer version {version + 1})."
        )
        return 0

    progress_path = os.path.join(HERE, "publish-progress.json")
    done = set()
    if os.path.exists(progress_path):
        with open(progress_path, encoding="utf-8") as handle:
            progress = json.load(handle)
        if progress.get("snapshotId") == manifest["snapshotId"]:
            done = set(progress.get("doneIndexes", []))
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
                with open(progress_path, "w", encoding="utf-8") as handle:
                    json.dump(
                        {
                            "snapshotId": manifest["snapshotId"],
                            "doneIndexes": sorted(done),
                        },
                        handle,
                    )
                print(f"Put {completed[0]} of {len(items)} items.")
        return index

    started = time.time()
    with ThreadPoolExecutor(max_workers=args.concurrency) as executor:
        futures = [
            executor.submit(put_one, index) for index in range(len(items))
        ]
        for future in as_completed(futures):
            future.result()  # raises on failure; progress file resumes
    with open(progress_path, "w", encoding="utf-8") as handle:
        json.dump(
            {"snapshotId": manifest["snapshotId"], "doneIndexes": sorted(done)},
            handle,
        )
    print(
        f"All {len(items)} items put in {time.time() - started:.0f}s. "
        "Moving the publish pointer last."
    )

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
