// Payload budget gate (#139). Runs against the production build in
// .output/public and fails when client payload regresses past the
// budget. Budgets carry headroom over the Jan 1, 2027 measured
// build; raise one only with a measured reason in the PR.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const BUDGETS = {
  // All client JS chunks, gzip. The result chunk loads on submit,
  // so initial-route JS is smaller than this total.
  totalJsGzip: 150_000,
  largestJsGzip: 85_000,
  totalCssGzip: 22_000,
  // Every emitted font subset, raw woff2. Browsers download only
  // the subsets their unicode ranges match.
  totalFonts: 170_000,
  ogImage: 26_000,
};

const assetsDir = join(process.cwd(), ".output", "public", "_nuxt");
let files;
try {
  files = readdirSync(assetsDir);
} catch {
  console.error(
    "perf-budget: .output/public/_nuxt missing; run npm run build first",
  );
  process.exit(1);
}

const gzipSize = (name) => gzipSync(readFileSync(join(assetsDir, name))).length;
const js = files.filter((f) => f.endsWith(".js"));
const css = files.filter((f) => f.endsWith(".css"));
const fonts = files.filter((f) => f.endsWith(".woff2"));

const measured = {
  totalJsGzip: js.reduce((sum, f) => sum + gzipSize(f), 0),
  largestJsGzip: Math.max(...js.map(gzipSize)),
  totalCssGzip: css.reduce((sum, f) => sum + gzipSize(f), 0),
  totalFonts: fonts.reduce(
    (sum, f) => sum + statSync(join(assetsDir, f)).size,
    0,
  ),
  ogImage: statSync(join(process.cwd(), "public", "og-default.png")).size,
};

let failed = false;
for (const [key, budget] of Object.entries(BUDGETS)) {
  const value = measured[key];
  const ok = value <= budget;
  if (!ok) failed = true;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${key}: ${value} bytes (budget ${budget})`,
  );
}
if (failed) {
  console.error("perf-budget: payload budget exceeded");
  process.exit(1);
}
