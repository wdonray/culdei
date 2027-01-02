// Production-shape performance proof (#139). Measures real HTTP
// responses from a running server (local preview by default, or
// PERF_PROOF_BASE_URL for the deployed preview) and fails when a
// route regresses past its budget or loses a required header.
// This is a proof tool, not a CI gate: CI keeps the payload budget
// (scripts/perf-budget.mjs); run this against a deployed build
// before launch and after performance-sensitive changes.
//
//   npm run build && npm run preview -- --port 4173 &
//   npm run perf:proof
//   PERF_PROOF_BASE_URL=https://culdei.com npm run perf:proof
//
// Budgets are generous ceilings for a warm server on a normal
// connection; they catch order-of-magnitude regressions, not noise.
// Each route is fetched twice and the faster run is judged, so a
// cold Lambda start does not fail the proof.

const BASE = (process.env.PERF_PROOF_BASE_URL ?? "http://127.0.0.1:4173")
  .replace(/\/$/, "");

export const ROUTES = [
  { path: "/", maxMs: 2_500, maxBytes: 120_000 },
  { path: "/places", maxMs: 2_500, maxBytes: 160_000 },
  { path: "/places/hamburg-nj", maxMs: 2_500, maxBytes: 160_000 },
  { path: "/api/health", maxMs: 1_500, maxBytes: 2_000 },
  {
    path: "/api/places?q=70506",
    maxMs: 1_500,
    maxBytes: 20_000,
  },
  {
    path: "/api/covered-places?state=LA",
    maxMs: 1_500,
    maxBytes: 40_000,
  },
];

export function judgeRoute(route, runs) {
  const best = runs.reduce((a, b) => (a.ms <= b.ms ? a : b));
  const problems = [];
  if (best.status !== 200) problems.push(`status ${best.status}`);
  if (best.ms > route.maxMs) {
    problems.push(`${best.ms}ms over ${route.maxMs}ms budget`);
  }
  if (best.bytes > route.maxBytes) {
    problems.push(`${best.bytes} bytes over ${route.maxBytes} budget`);
  }
  return { best, problems };
}

async function measure(url) {
  const started = performance.now();
  const response = await fetch(url, {
    headers: { "accept-encoding": "gzip" },
    redirect: "manual",
  });
  const body = await response.arrayBuffer();
  return {
    status: response.status,
    ms: Math.round(performance.now() - started),
    bytes: body.byteLength,
    robots: response.headers.get("x-robots-tag"),
    cspReportOnly: response.headers.get(
      "content-security-policy-report-only",
    ),
  };
}

async function main() {
  console.log(`perf-proof against ${BASE}`);
  let failed = false;
  for (const route of ROUTES) {
    const runs = [await measure(BASE + route.path), await measure(BASE + route.path)];
    const { best, problems } = judgeRoute(route, runs);
    // Header proof only applies to the deployed edge; a local
    // preview server does not send Amplify custom headers.
    const isLocal = BASE.includes("127.0.0.1") || BASE.includes("localhost");
    if (!isLocal && !best.robots?.includes("noindex")) {
      problems.push("missing noindex X-Robots-Tag (launch hold)");
    }
    if (!isLocal && !best.cspReportOnly) {
      problems.push("missing Content-Security-Policy-Report-Only");
    }
    if (problems.length) failed = true;
    console.log(
      `${problems.length ? "FAIL" : "ok  "} ${route.path}: ` +
        `${best.ms}ms, ${best.bytes} bytes, status ${best.status}` +
        (problems.length ? ` (${problems.join("; ")})` : ""),
    );
  }
  if (failed) {
    console.error("perf-proof: budget or header failure");
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
