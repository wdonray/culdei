import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * publish-seed.py integrity guards: the publisher must refuse
 * tampered or unverified export bytes before any AWS call.
 * --validate-only exercises the full validation path offline.
 */

const SNAPSHOT = "evidence-2027-01-01-v3";

function fixture(mutate?: (files: Record<string, string>) => void) {
  const dir = mkdtempSync(join(tmpdir(), "culdei-seed-"));
  copyFileSync("scripts/publish-seed.py", join(dir, "publish-seed.py"));
  const items = [
    {
      pk: { S: `SNAPSHOT#${SNAPSHOT}` },
      sk: { S: "PLACE#hamburg-nj" },
      itemType: { S: "place" },
      zip: { S: "07419" },
    },
    {
      pk: { S: `SNAPSHOT#${SNAPSHOT}` },
      sk: { S: "ZIP#70506" },
      itemType: { S: "zip-resolution" },
      kind: { S: "choice" },
      candidates: {
        L: [
          { M: { name: { S: "Lafayette" } } },
          { M: { name: { S: "Scott" } } },
        ],
      },
    },
  ];
  const jsonl = items.map((item) => JSON.stringify(item)).join("\n") + "\n";
  const files: Record<string, string> = {
    "items.jsonl": jsonl,
    "manifest.json": JSON.stringify({
      snapshotId: SNAPSHOT,
      itemCount: items.length,
      itemsSha256: createHash("sha256").update(jsonl).digest("hex"),
      itemCountsByType: { place: 1, "zip-resolution": 1 },
      zipCoverage: {},
    }),
    "publish-pointer.json": JSON.stringify({
      pk: { S: "POINTER#current" },
      sk: { S: "PUBLISH" },
      currentSnapshotId: { S: SNAPSHOT },
    }),
  };
  mutate?.(files);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

function validate(dir: string): { ok: boolean; output: string } {
  try {
    const output = execFileSync(
      "python3",
      [join(dir, "publish-seed.py"), "--validate-only"],
      { encoding: "utf8" },
    );
    return { ok: true, output };
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string };
    return {
      ok: false,
      output: `${failed.stdout ?? ""}${failed.stderr ?? ""}`,
    };
  }
}

describe("publish-seed integrity guards", () => {
  it("accepts a well-formed export with matching digest", () => {
    const result = validate(fixture());
    expect(result.ok).toBe(true);
    expect(result.output).toContain("Export valid");
  });

  it("refuses tampered item bytes", () => {
    const dir = fixture((files) => {
      files["items.jsonl"] = files["items.jsonl"]!.replace("07419", "07418");
    });
    const result = validate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("sha256 does not match");
  });

  it("refuses an export with no digest", () => {
    const dir = fixture((files) => {
      const manifest = JSON.parse(files["manifest.json"]!);
      delete manifest.itemsSha256;
      files["manifest.json"] = JSON.stringify(manifest);
    });
    const result = validate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("no itemsSha256");
  });

  it("refuses items outside the snapshot or with expiry", () => {
    const dir = fixture((files) => {
      const lines = files["items.jsonl"]!.trim().split("\n");
      const first = JSON.parse(lines[0]!);
      first.pk = { S: "CORRECTION#x" };
      first.expiresAt = { N: "123" };
      lines[0] = JSON.stringify(first);
      files["items.jsonl"] = lines.join("\n") + "\n";
      const manifest = JSON.parse(files["manifest.json"]!);
      manifest.itemsSha256 = createHash("sha256")
        .update(files["items.jsonl"])
        .digest("hex");
      files["manifest.json"] = JSON.stringify(manifest);
    });
    const result = validate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("outside snapshot");
    expect(result.output).toContain("must never expire");
  });

  it("refuses a pointer that is not POINTER#current/PUBLISH", () => {
    const dir = fixture((files) => {
      const pointer = JSON.parse(files["publish-pointer.json"]!);
      pointer.pk = { S: "POINTER#other" };
      files["publish-pointer.json"] = JSON.stringify(pointer);
    });
    const result = validate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("pointer pk");
  });

  it("refuses nested finance fields and cross-snapshot GSI keys", () => {
    const dir = fixture((files) => {
      const lines = files["items.jsonl"]!.trim().split("\n");
      const first = JSON.parse(lines[0]!);
      first.meta = { M: { budgetCents: { N: "1" } } };
      first.gsi2sk = { S: "SNAP#other-snapshot#hamburg#hamburg-nj" };
      lines[0] = JSON.stringify(first);
      files["items.jsonl"] = lines.join("\n") + "\n";
      const manifest = JSON.parse(files["manifest.json"]!);
      manifest.itemsSha256 = createHash("sha256")
        .update(files["items.jsonl"])
        .digest("hex");
      files["manifest.json"] = JSON.stringify(manifest);
    });
    const result = validate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("personal finance field");
    expect(result.output).toContain("points outside the snapshot");
  });

  it("refuses when both items files exist", () => {
    const dir = fixture((files) => {
      files["items.jsonl.gz"] = "stale";
    });
    const result = validate(dir);
    expect(result.ok).toBe(false);
    expect(result.output).toContain("Both items.jsonl.gz");
  });
});
