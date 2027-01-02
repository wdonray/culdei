// Payload budget gate (#139). Runs against the production build in
// .output/public and fails when client payload regresses past the
// budget. Budgets carry headroom over the Jan 2, 2027 measured build
// (133,735 total JS gzip after vendoring regular-weight icons);
// raise one only with a measured reason in the PR.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";

const BUDGETS = {
  // All client JS chunks, gzip. The result chunk loads on submit,
  // so initial-route JS is smaller than this total.
  // Raised 140,000 to 141,000 Jan 2, 2027 (#136): measured
  // 140,564 after same-origin analytics (#239) plus published
  // Terms legal copy landed together; copy trimmed first.
  // Raised to 145,500 Jan 2, 2027 (#232-#236): measured 145,016;
  // the increase is two new lazy trust routes not loaded on the
  // home page (/version and /analytics chunks) plus the refresh
  // prompt and env-gated Sentry reporter in the main chunk.
  // Largest chunk (initial route) stays under its 82,000 budget.
  // Raised to 147,000 Jan 2, 2027 (#187): price tier selector in
  // the lazy result chunk plus methodology price-level copy;
  // trimmed first; measured 146,506.
  // Raised to 152,000 Jan 2, 2027 (#143): compare places in its
  // own lazy chunk loaded only after a result; card markup deduped
  // first; measured 151,407. Largest (initial) chunk unchanged.
  totalJsGzip: 152_000,
  largestJsGzip: 82_000,
  totalCssGzip: 22_000,
  // Every emitted font subset, raw woff2. Browsers download only
  // the subsets their unicode ranges match.
  totalFonts: 170_000,
  ogImage: 26_000,
};

const assetsDir = join(process.cwd(), ".output", "public", "_nuxt");
let files;
try {
  files = readdirSync(assetsDir, { recursive: true }).map(String);
} catch {
  console.error(
    "perf-budget: .output/public/_nuxt missing; run npm run build first",
  );
  process.exit(1);
}

const gzipSize = (name) => gzipSync(readFileSync(join(assetsDir, name))).length;
const js = files.filter((f) => f.endsWith(".js") || f.endsWith(".mjs"));
const css = files.filter((f) => f.endsWith(".css"));
const fonts = files.filter((f) => f.endsWith(".woff2"));

if (js.length === 0 || css.length === 0 || fonts.length === 0) {
  console.error(
    `perf-budget: empty client build (js=${js.length} css=${css.length} fonts=${fonts.length})`,
  );
  process.exit(1);
}
const brotliSize = (name) =>
  brotliCompressSync(readFileSync(join(assetsDir, name))).length;
console.log(
  `info totalJsBrotli: ${js.reduce((sum, f) => sum + brotliSize(f), 0)} bytes`,
);
for (const name of [...js].sort((a, b) => gzipSize(b) - gzipSize(a)).slice(0, 5)) {
  console.log(`info js ${name}: ${gzipSize(name)} gzip bytes`);
}
const measured = {
  totalJsGzip: js.reduce((sum, f) => sum + gzipSize(f), 0),
  largestJsGzip: Math.max(...js.map(gzipSize)),
  totalCssGzip: css.reduce((sum, f) => sum + gzipSize(f), 0),
  totalFonts: fonts.reduce(
    (sum, f) => sum + statSync(join(assetsDir, f)).size,
    0,
  ),
  ogImage: statSync(
    join(process.cwd(), ".output", "public", "og-default.png"),
  ).size,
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
