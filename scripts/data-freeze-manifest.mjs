// Data freeze manifest prep (#142). Prints a JSON inventory of the
// evidence inputs a launch freeze must pin: file hashes, snapshot
// ids found in data, and the golden values tests protect. Read-only:
// it never writes, publishes, or freezes anything. Run at freeze
// time and paste the output into the freeze record on #142.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const FILES = [
  "data/pool-evidence.json",
  "data/validation-evidence.json",
  "package-lock.json",
  "data/launch-evidence-snapshot.json",
  "data/assumptions-evidence.json",
  "data/nearby-evidence.json",
  "data/launch-set-proposal.json",
  "data/launch-places.json",
  "data/source-snapshot.json",
  "data/evidence-gates.json",
];

const inventory = FILES.map((file) => {
  const path = join(process.cwd(), file);
  if (!existsSync(path)) return { file, present: false };
  const bytes = readFileSync(path);
  return {
    file,
    present: true,
    bytes: statSync(path).size,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
});

console.log(
  JSON.stringify(
    {
      purpose: "launch data freeze manifest (prep only, not a freeze)",
      gitSha: execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(),
      inventory,
      freezeRecordMustAlsoName: [
        "published DynamoDB snapshot id and pointer version",
        "rollback snapshot id",
        "ACS and FHFA vintages from the snapshot manifest",
        "Hamburg golden: owning $3,483.49, lender $3,063.30, minimum cash $33,248.71 at $3,500 budget / $50,000 cash",
        "ZIP 70506 resolution check on the live domain",
        "noindex header verified on culdei.com before any indexation flip",
      ],
    },
    null,
    2,
  ),
);

if (inventory.some((entry) => !entry.present)) {
  console.error("Freeze manifest incomplete: missing files above.");
  process.exit(1);
}
