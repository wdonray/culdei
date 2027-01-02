# Data refresh and dependency audit (Jan 2, 2027)

Backend and legal agents audited `bd020b3` read-only. Holds intact:
no money, launch, indexation, Realtor notice, or analytics enabling.

## Data refresh

`npm run data:verify` passed exit 0: schema, hash, row-count,
vintage, staleness, and license checks passed; launch and
assumptions evidence clean diffs beyond retrieval time; BLS
R-CPI-U-RS transcription cross-check passed. Nothing written.

Known gap (legal finding, not fixed here): the refresh gate covers
launch and assumptions snapshots, not the displayed pool/nearby/
validation evidence behind seed v3. Pool licenses are free-text
strings, retrieval dates are hardcoded, and export-seed does not
call the manifest publish gate. Extending the gate to the pool is
the next safe slice before any data freeze.

## Dependencies

`npm audit` could not run: the registry policy denied the audit
endpoint (403). Dependabot alerts are disabled on the repo.
Fallback: OSV batch query over all 629 locked packages.

OSV flagged nuxt/@nuxt/nitro-server 4.7.1, glob 14.0.9,
minimatch 10.2.6, and tar 7.5.24. Checked by hand:

- Nuxt advisories (GHSA-f3x9-2chm-73c8, GHSA-hf59-9xwc-2g4p,
  GHSA-vjh5-4x84-xrqp, GHSA-96x6-fvhx-49hg) are fixed in
  4.6.2/4.6.4; installed 4.7.1 is past the fix. The OSV match is
  the unfixed Nuxt 3 end-of-life range. Not exposed.
- glob/minimatch/tar are build-time transitive packages (via
  @vercel/nft and archiver in Nitro tooling), not shipped runtime
  code paths that process user input. No safe in-range update
  exists; forcing major overrides risks the Amplify build.
  Revisit when Nuxt updates its tooling chain.
- Safe update applied: vue 3.5.48 to 3.5.49 (patch).
- TypeScript latest is a major (7.x); held.

## Fixes in this slice

- Calculation attribution fails closed: a missing ACS/FHFA
  contract now throws instead of silently dropping attribution.
- Attribution contracts and methodology lines added for Census
  2024 Gazetteer (names, locations, distances) and BLS Consumer
  Expenditure Survey (trash seed), which previously had none.
- Third-party notices: `public/licenses.txt` generated from the
  lockfile by `npm run licenses:generate`, linked as Licenses in
  the footer. Covers OFL fonts and vendored Phosphor MIT icons.
- Dependency license posture otherwise clean: no copyleft blocker
  for a hosted service; MPL packages are unmodified build tools.

## Still held for Donray

Terms operator/contact/liability, Realtor notice, launch and
indexation, analytics enabling, any spending (including paid
held-out validation data), TypeScript major upgrade timing.

## Backend follow-up slice

Backend agent P1/P2 findings, safe subset fixed next: freeze
manifest now pins pool/validation/package-lock, emits git SHA,
and exits nonzero on missing files; `/api/places` public-caches
only all-real results; place cache is bounded with expiry sweep;
summary cache is snapshot-keyed; Dynamo region/endpoint env is
validated before signed requests; CI runs Node 22 (matching
Amplify) plus `npm audit --audit-level=high`, and Dependabot
watches npm and Actions weekly. Still open: pool refresh gate,
hash-before-parse downloads, full canonical diff, per-origin
retrieval dates, CSP enforcement after live header verification.

CI `npm audit` then ran for real and failed on tar (high) plus
glob/minimatch (moderate), all build-time transitive. Fixed with
npm overrides to glob ^15.0.21, minimatch ^11.0.33, tar ^8.2.5,
verified by clean `npm ci` and full check; licenses regenerated.

## Pool refresh/license gate slice (Jan 2, 2027)

Backend and legal agents reviewed; P1s implemented:

- Pool, nearby, and validation evidence join the refresh gate
  (`SnapshotKind` +3). `data:verify` downloads and hash-verifies
  pool origins (deduped by URL against launch/assumptions),
  rebuilds pool and nearby in staging, and canonical-diffs all
  rebuilt snapshots; validation is gate-checked as committed and
  never rewritten by refresh.
- Structured licenses only: free-text license strings fail closed
  (`unstructured-license`). Pool/nearby/validation/assumptions
  origins carry `LicenseRecord`s derived from trust contracts
  (`licenseRecordFor`), attribution byte-matched to contracts.
- Origin allowlist per kind: unknown, extra, missing, or
  duplicate origins fail. EIA (cross-check only), Freddie PMMS
  (link-only), and NAIC (never) cannot appear as pool origins.
- Previously unmanifested pool inputs are now origins: BLS
  R-CPI-U-RS constants, BLS CE trash seed, FCC URS internet seed
  (transcribed method, values hash). Nearby gains `sourceId`s.
- Hash-before-parse: builders verify origin bytes against the
  committed snapshot hash before parsing
  (`scripts/origin-fetch.ts`); a changed origin stops the build
  until a human accepts with `CULDEI_ALLOW_ORIGIN_CHANGE=1`.
  Validation API responses hash-check before `JSON.parse`.
- Per-origin retrieval dates: downloads write a sidecar with the
  retrieval date; cache hits reuse the original date, never
  restamp; unknown-age cache fails. Snapshot `retrievedAt` is
  the oldest origin date. Hardcoded builder dates removed.
- Canonical diff: full recursive diff, key order irrelevant,
  retrieval dates ignored, capped with the cap itself reported
  as an anomaly.
- Export fails closed: `export-seed` runs the pool/launch/
  assumptions gate before building items; `dynamo-seed` throws
  instead of defaulting manifest vintage/hash/license.

Still open, held: HMDA builder reproducibility (committed HMDA
aggregates pass the gate; the in-repo builder does not yet emit
them, so a validation rebuild would fail missing-origin until
that lands), BLS CE primary-table verification, FCC 2027 release
proof, CSP enforcement, launch/indexation/Realtor/terms and all
spending decisions for Donray.
