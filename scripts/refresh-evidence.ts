/**
 * Automated refresh for the evidence snapshots (ticket #122):
 * launch, assumptions, pool, and nearby are downloaded,
 * hash-verified, rebuilt, and diffed; validation evidence is
 * gate-checked as committed. The pool behind the displayed seed
 * is inside the gate, not beside it.
 *
 * One command, from the repo root:
 *   npm run data:verify    download origins, rebuild into temp,
 *                          validate, diff vs committed, report.
 *                          Writes nothing in the repo.
 *   npm run data:refresh   same, then replace the committed
 *                          snapshots, but only when validation
 *                          passes and every diff anomaly has been
 *                          reviewed (--accept-anomalies).
 *
 * Options (pass after --, e.g. npm run data:verify -- --offline):
 *   --write             replace committed snapshots after the gate
 *   --accept-anomalies  a human reviewed the diff report anomalies
 *   --offline           reuse the cache instead of downloading
 *   --cache-dir <dir>   origin cache, outside the repo
 *                       (default ~/.cache/culdei-refresh; /tmp is a
 *                       small tmpfs on this VM and cannot hold the
 *                       roughly 280 MB of origins)
 *   --skip-bls-check    skip the BLS API cross-check of the
 *                       transcribed R-CPI-U-RS constants
 *
 * Exit code is nonzero on any validation failure (hash mismatch,
 * schema drift, row-count, vintage, staleness, license) or on an
 * unreviewed anomaly. Raw origins are cached outside the repo and
 * never committed. Nothing here is displayed, scheduled, or sent
 * to DynamoDB; rollback is a git revert of the snapshot commit
 * (runbook: docs/backend/source-snapshot.md).
 *
 * BLS R-CPI-U-RS is the one manual source: BLS blocks automated
 * download of the workbook (403 Access Denied) and the series is
 * not in the BLS public API, so the annual averages stay
 * transcribed constants in scripts/build-launch-evidence.ts. This
 * script cross-checks their cumulative growth against CPI-U annual
 * averages from the lawful BLS public API instead. FRED is never
 * used: its terms prohibit storing series content.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import {
  assessRefresh,
  blsCrossCheckIssue,
  sha256Hex,
  type OriginHashCheck,
  type RefreshIssue,
  type SnapshotKind,
} from "../server/utils/evidence-refresh";

const SNAPSHOT_FILES: Record<SnapshotKind, string> = {
  "launch-evidence": "data/launch-evidence-snapshot.json",
  "assumptions-evidence": "data/assumptions-evidence.json",
  "pool-evidence": "data/pool-evidence.json",
  "nearby-evidence": "data/nearby-evidence.json",
  "validation-evidence": "data/validation-evidence.json",
};

/** Snapshots rebuilt in staging; validation is gate-checked as
 * committed (its API pulls are a separate builder run) and never
 * rewritten by refresh. */
const REBUILT_KINDS: readonly SnapshotKind[] = [
  "launch-evidence",
  "assumptions-evidence",
  "pool-evidence",
  "nearby-evidence",
];

interface Origin {
  id: string;
  url: string;
  expectedSha256: string;
  cacheSubdir: "launch" | "assumptions" | "pool";
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** Every downloadable origin the committed manifests record. */
function committedOrigins(
  launch: Record<string, unknown>,
  assumptions: Record<string, unknown>,
  pool: Record<string, unknown>,
): Origin[] {
  const origins: Origin[] = [];
  const sources = Array.isArray(launch.sources) ? launch.sources : [];
  for (const source of sources) {
    if (typeof source !== "object" || source === null) continue;
    const record = source as Record<string, unknown>;
    // The BLS source has no origin file hash: it is transcribed,
    // not downloaded (see header). Everything else must verify.
    if (typeof record.originFileSha256 !== "string") continue;
    origins.push({
      id: String(record.snapshotId),
      url: String(record.originUrl),
      expectedSha256: record.originFileSha256,
      cacheSubdir: "launch",
    });
  }
  const assumptionOrigins = Array.isArray(assumptions.origins)
    ? assumptions.origins
    : [];
  for (const origin of assumptionOrigins) {
    if (typeof origin !== "object" || origin === null) continue;
    const record = origin as Record<string, unknown>;
    origins.push({
      id: `assumptions ${String(record.table)}`,
      url: String(record.url),
      expectedSha256: String(record.sha256),
      cacheSubdir: "assumptions",
    });
  }
  const poolSources = Array.isArray(pool.sources) ? pool.sources : [];
  for (const source of poolSources) {
    if (typeof source !== "object" || source === null) continue;
    const record = source as Record<string, unknown>;
    // Transcribed origins have no downloadable file; their values
    // hash is gate-checked in the snapshot validation.
    if (record.retrievalMethod === "transcribed") continue;
    origins.push({
      id: `pool ${String(record.source)}`,
      url: String(record.originUrl),
      expectedSha256: String(record.contentHash),
      cacheSubdir: "pool",
    });
  }
  // Dedupe by URL: pool, launch, and assumptions share ACS/FHFA
  // origins; one download verifies all of them.
  const byUrl = new Map<string, Origin>();
  for (const origin of origins) {
    const existing = byUrl.get(origin.url);
    if (existing && existing.expectedSha256 !== origin.expectedSha256) {
      throw new Error(
        `Conflicting committed hashes for ${origin.url}: ` +
          `${existing.id} vs ${origin.id}. Snapshots disagree; ` +
          "review before refreshing.",
      );
    }
    byUrl.set(origin.url, existing ?? origin);
  }
  return [...byUrl.values()];
}

async function downloadOrigins(
  origins: readonly Origin[],
  cacheDir: string,
  offline: boolean,
): Promise<OriginHashCheck[]> {
  const checks: OriginHashCheck[] = [];
  for (const origin of origins) {
    const dir = join(cacheDir, origin.cacheSubdir);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, basename(new URL(origin.url).pathname));
    let bytes: Buffer;
    if (offline) {
      if (!existsSync(path)) {
        throw new Error(
          `--offline but ${path} is not in the cache. ` +
            "Run once without --offline to populate it.",
        );
      }
      bytes = readFileSync(path);
      console.log(`cache  ${origin.id} (${bytes.length} bytes)`);
    } else {
      const response = await fetch(origin.url, {
        headers: {
          "user-agent":
            "Culdei evidence refresh (contact: donrayxwilliams@gmail.com)",
        },
      });
      if (!response.ok) {
        throw new Error(
          `Download failed HTTP ${response.status}: ${origin.url}. ` +
            "The source is unreachable; nothing was verified or written.",
        );
      }
      bytes = Buffer.from(await response.arrayBuffer());
      writeFileSync(path, bytes);
      writeFileSync(
        `${path}.meta.json`,
        `${JSON.stringify(
          {
            url: origin.url,
            sha256: sha256Hex(bytes),
            retrievedAt: new Date().toISOString().slice(0, 10),
          },
          null,
          1,
        )}\n`,
      );
      console.log(`fetch  ${origin.id} (${bytes.length} bytes)`);
    }
    checks.push({
      id: origin.id,
      url: origin.url,
      expectedSha256: origin.expectedSha256,
      actualSha256: sha256Hex(bytes),
    });
  }
  return checks;
}

/**
 * Rebuild both snapshots into a temp staging directory by running
 * the existing builders with the staging dir as cwd, so the repo
 * copies are untouched until the gate passes.
 */
function rebuildSnapshots(repoRoot: string, cacheDir: string): string {
  mkdirSync(cacheDir, { recursive: true });
  const staging = mkdtempSync(join(cacheDir, "stage-"));
  mkdirSync(join(staging, "data"), { recursive: true });
  for (const file of [
    "launch-places.json",
    "launch-evidence-snapshot.json",
    "assumptions-evidence.json",
    "pool-evidence.json",
    "nearby-evidence.json",
    "launch-set-proposal.json",
  ]) {
    copyFileSync(join(repoRoot, "data", file), join(staging, "data", file));
  }
  const buildDir = join(staging, "build");
  execFileSync(
    join(repoRoot, "node_modules/.bin/tsc"),
    [
      "scripts/build-launch-evidence.ts",
      "scripts/build-assumptions-evidence.ts",
      "scripts/build-pool-evidence.ts",
      "scripts/build-nearby-evidence.ts",
      "--outDir",
      buildDir,
      "--module",
      "commonjs",
      "--target",
      "es2022",
      "--moduleResolution",
      "node",
      "--esModuleInterop",
      "--skipLibCheck",
    ],
    { cwd: repoRoot, stdio: "inherit" },
  );
  const today = new Date().toISOString().slice(0, 10);
  const env = { ...process.env, CULDEI_RETRIEVED_AT: today };
  execFileSync(
    process.execPath,
    [
      join(buildDir, "scripts/build-launch-evidence.js"),
      join(cacheDir, "launch"),
    ],
    { cwd: staging, stdio: "inherit", env },
  );
  execFileSync(
    process.execPath,
    [
      join(buildDir, "scripts/build-assumptions-evidence.js"),
      join(cacheDir, "assumptions"),
    ],
    { cwd: staging, stdio: "inherit", env },
  );
  execFileSync(
    process.execPath,
    [join(buildDir, "scripts/build-pool-evidence.js"), join(cacheDir, "pool")],
    { cwd: staging, stdio: "inherit", env },
  );
  execFileSync(
    process.execPath,
    [
      join(buildDir, "scripts/build-nearby-evidence.js"),
      join(cacheDir, "pool"),
    ],
    { cwd: staging, stdio: "inherit", env },
  );
  return staging;
}

/**
 * Lawful BLS cross-check: CPI-U annual averages from the BLS
 * public API (no key needed at this volume, one request). The
 * R-CPI-U-RS series itself is not in the API and its workbook
 * download is blocked, so this verifies the transcription's
 * cumulative growth, never the levels. An unreachable API is
 * reported as a failure to verify, not silently skipped.
 */
async function blsCrossCheck(
  launch: Record<string, unknown>,
): Promise<RefreshIssue[]> {
  const transcribed = (
    Array.isArray(launch.rCpiURsAnnualAverages)
      ? launch.rCpiURsAnnualAverages
      : []
  ) as { year: number; annualAverage: number }[];
  if (transcribed.length < 2) {
    return [
      {
        code: "bls-cross-check",
        message: "No transcribed R-CPI-U-RS rows found to cross-check.",
      },
    ];
  }
  const years = transcribed.map((row) => row.year);
  const url =
    "https://api.bls.gov/publicAPI/v2/timeseries/data/CUUR0000SA0" +
    `?startyear=${Math.min(...years)}&endyear=${Math.max(...years)}` +
    "&annualaverage=true";
  let payload: {
    Results?: {
      series?: {
        data?: { year: string; period: string; value: string }[];
      }[];
    };
  };
  try {
    const response = await fetch(url, {
      headers: {
        "user-agent":
          "Culdei evidence refresh (contact: donrayxwilliams@gmail.com)",
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    payload = (await response.json()) as typeof payload;
  } catch (error) {
    return [
      {
        code: "bls-cross-check-unreachable",
        message:
          `BLS public API cross-check could not run (${String(error)}). ` +
          "The transcribed R-CPI-U-RS constants are unverified this run; " +
          "rerun when the API is reachable or pass --skip-bls-check " +
          "with the reason recorded in the refresh PR.",
      },
    ];
  }
  const annual = new Map<number, number>();
  for (const point of payload.Results?.series?.[0]?.data ?? []) {
    if (point.period === "M13") {
      annual.set(Number(point.year), Number(point.value));
    }
  }
  const issue = blsCrossCheckIssue(transcribed, annual);
  if (!issue) {
    console.log(
      "bls    R-CPI-U-RS transcription cross-check passed " +
        "(cumulative growth vs CPI-U annual averages, BLS public API).",
    );
    return [];
  }
  return [issue];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const acceptAnomalies = args.includes("--accept-anomalies");
  const offline = args.includes("--offline");
  const skipBls = args.includes("--skip-bls-check");
  const cacheFlag = args.indexOf("--cache-dir");
  const cacheDir =
    cacheFlag >= 0 && args[cacheFlag + 1]
      ? args[cacheFlag + 1]!
      : join(homedir(), ".cache/culdei-refresh");
  const repoRoot = process.cwd();

  const committed = Object.fromEntries(
    (Object.keys(SNAPSHOT_FILES) as SnapshotKind[]).map((kind) => [
      kind,
      readJson(join(repoRoot, SNAPSHOT_FILES[kind])),
    ]),
  ) as Record<SnapshotKind, Record<string, unknown>>;

  const origins = committedOrigins(
    committed["launch-evidence"],
    committed["assumptions-evidence"],
    committed["pool-evidence"],
  );
  console.log(
    `${origins.length} downloadable origins; BLS R-CPI-U-RS is ` +
      "transcribed (manual source, cross-checked separately).",
  );
  const originChecks = await downloadOrigins(origins, cacheDir, offline);

  const staging = rebuildSnapshots(repoRoot, cacheDir);
  const rebuilt = {
    ...Object.fromEntries(
      REBUILT_KINDS.map((kind) => [
        kind,
        readJson(join(staging, SNAPSHOT_FILES[kind])),
      ]),
    ),
    // Validation evidence is gate-checked as committed; refresh
    // never rewrites it (separate API builder, HMDA held).
    "validation-evidence": committed["validation-evidence"],
  } as Record<SnapshotKind, Record<string, unknown>>;

  const assessment = assessRefresh({
    committed,
    rebuilt,
    originChecks,
    now: new Date(),
    acceptAnomalies,
  });
  const blsIssues = skipBls
    ? []
    : await blsCrossCheck(rebuilt["launch-evidence"]);
  if (skipBls) {
    console.log("bls    cross-check skipped by --skip-bls-check.");
  }

  console.log(`\n${assessment.report}`);
  for (const issue of blsIssues) {
    console.log(`  FAIL [${issue.code}] ${issue.message}`);
  }

  const ok = assessment.ok && blsIssues.length === 0;
  if (!ok) {
    const anomalyCount = Object.values(assessment.diffs).reduce(
      (sum, diff) => sum + (diff?.anomalies.length ?? 0),
      0,
    );
    console.error(
      "\nRefresh gate FAILED. Nothing was written. " +
        (assessment.issues.length > 0 || blsIssues.length > 0
          ? "Fix the validation failures above first."
          : `${anomalyCount} anomaly(ies) need human review; ` +
            "rerun with --accept-anomalies once reviewed."),
    );
    process.exit(1);
  }

  if (write) {
    for (const kind of REBUILT_KINDS) {
      copyFileSync(
        join(staging, SNAPSHOT_FILES[kind]),
        join(repoRoot, SNAPSHOT_FILES[kind]),
      );
      console.log(`wrote  ${SNAPSHOT_FILES[kind]}`);
    }
    console.log(
      "Committed snapshots updated. Review the git diff, run " +
        "npm run check, and land as its own PR; rollback is a " +
        "git revert of that commit.",
    );
  } else {
    console.log(
      "\nRefresh gate passed (verify mode; nothing written). " +
        "Use npm run data:refresh to update the committed snapshots.",
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
