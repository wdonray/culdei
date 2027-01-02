/**
 * Shared origin fetching for evidence builders (#122 P1).
 *
 * Hash-before-parse: downloaded or cached bytes are hashed and,
 * when the committed snapshot recorded a hash for this origin,
 * verified against it before any parser sees them. A mismatch
 * stops the build; accepting a changed origin is an explicit
 * human decision (CULDEI_ALLOW_ORIGIN_CHANGE=1) after review.
 *
 * Per-origin retrieval dates: a download records today's date
 * (or the CULDEI_RETRIEVED_AT override the refresh script sets)
 * in a sidecar next to the cached file; a cache hit reuses the
 * sidecar's original date, never restamps. A cache file with no
 * sidecar is trusted only when its hash matches the committed
 * snapshot, and then it inherits the committed retrieval date.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface FetchedOrigin {
  buffer: Buffer;
  retrievedAt: string;
  retrievalMethod: "download" | "cache";
  sha256: string;
}

export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

interface Sidecar {
  url: string;
  sha256: string;
  retrievedAt: string;
}

function readSidecar(path: string): Sidecar | null {
  const sidecarPath = `${path}.meta.json`;
  if (!existsSync(sidecarPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(sidecarPath, "utf8")) as Sidecar;
    return parsed.sha256 && parsed.retrievedAt ? parsed : null;
  } catch {
    return null;
  }
}

export async function fetchOriginChecked(
  cacheDir: string,
  origin: { file: string; url: string },
  expected?: { sha256?: string; retrievedAt?: string },
): Promise<FetchedOrigin> {
  const candidates = [
    join(cacheDir, origin.file),
    join(homedir(), ".cache/culdei-nearby", origin.file),
    join(homedir(), ".cache/culdei-refresh/launch", origin.file),
    join(homedir(), ".cache/culdei-refresh/assumptions", origin.file),
    join(homedir(), ".cache/culdei-refresh/pool", origin.file),
  ];
  const verify = (buffer: Buffer): string => {
    const hash = sha256Hex(buffer);
    if (
      expected?.sha256 &&
      hash !== expected.sha256 &&
      process.env.CULDEI_ALLOW_ORIGIN_CHANGE !== "1"
    ) {
      throw new Error(
        `Origin hash mismatch for ${origin.url}: got ${hash}, ` +
          `committed snapshot recorded ${expected.sha256}. The ` +
          "origin changed or the download is corrupt; review " +
          "before parsing, then rerun with " +
          "CULDEI_ALLOW_ORIGIN_CHANGE=1 to accept.",
      );
    }
    return hash;
  };
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    const buffer = readFileSync(path);
    const hash = verify(buffer);
    const sidecar = readSidecar(path);
    if (sidecar && sidecar.sha256 === hash) {
      return {
        buffer,
        retrievedAt: sidecar.retrievedAt,
        retrievalMethod: "cache",
        sha256: hash,
      };
    }
    if (expected?.sha256 === hash && expected.retrievedAt) {
      return {
        buffer,
        retrievedAt: expected.retrievedAt,
        retrievalMethod: "cache",
        sha256: hash,
      };
    }
    throw new Error(
      `Cached origin ${path} has no retrieval sidecar and does ` +
        "not match the committed snapshot hash; its age is " +
        "unknown. Delete it to re-download with provenance.",
    );
  }
  const response = await fetch(origin.url, {
    headers: { "User-Agent": "Culdei evidence builder (culdei.com)" },
  });
  if (!response.ok) {
    throw new Error(`Download failed ${response.status}: ${origin.url}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const hash = verify(buffer);
  const retrievedAt =
    process.env.CULDEI_RETRIEVED_AT ?? new Date().toISOString().slice(0, 10);
  const path = join(cacheDir, origin.file);
  writeFileSync(path, buffer);
  const sidecar: Sidecar = { url: origin.url, sha256: hash, retrievedAt };
  writeFileSync(`${path}.meta.json`, `${JSON.stringify(sidecar, null, 1)}\n`);
  return { buffer, retrievedAt, retrievalMethod: "download", sha256: hash };
}

/** Oldest per-origin retrieval date; staleness binds the oldest. */
export function oldestRetrievedAt(dates: readonly string[]): string {
  return [...dates].sort()[0] ?? new Date().toISOString().slice(0, 10);
}
