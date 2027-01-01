# Backend test suite (#131, BE-010)

Traceability: PRD Space `housing-cost-website-prd`, backend spec
`culdei-backend-spec-2`, frontend spec `culdei-frontend-spec`,
approved design checkpoints. This file records what the suite
proves and where; it is not a coverage vanity metric.

## Gates

- `npm run check` runs `test:coverage` (Vitest v8) over
  `server/utils/**` and `shared/**` with CI-blocking floors:
  statements 90, branches 82, functions 94, lines 90. Floors sit
  just under measured coverage (92/85/96/93 on Jan 1, 2027) so a
  regression fails CI without inviting filler tests.
- Nitro route handlers (`server/api/**`) and Vue are covered by
  Playwright e2e (`e2e/api-contract.spec.ts`, `e2e/hamburg.spec.ts`),
  not unit coverage.
- Formatted-string regression is CI-blocking two ways: backend
  source may not import a money formatter, and the calculate
  response is deep-walked asserting integer cents/bps and no
  formatted money string anywhere (`tests/backend-hardening.test.ts`).
- Privacy regression is CI-blocking: sentinel budget/cash/place
  values must not survive scrubbing, redaction, analytics, error
  reports, or log lines, including formatted money and bare paths.

## Audit outcome (Jan 1, 2027)

Two independent audits (calculation/Dynamo/nearby and
API/privacy/ingestion) found real defects, fixed with tests in
`tests/backend-hardening.test.ts`:

- Scrubbing leaked formatted money (`$3,500.00`), bare place paths,
  and uppercase URLs; analytics accepted prototype event names.
- Rate-limit identity accepted non-IP hops; a rewound clock could
  double-refill a bucket; `api-guard` had no behavioral tests.
- Corrupt stored place/nearby items (negative price, bad
  `dataMode`) could serve as real data; a future-dated manifest
  never went stale; real-mode search silently fell back to sample
  places on no-match.
- Dynamo HTTP lost status on non-JSON errors, could loop forever
  on a stuck pagination key, and missed conditional-check failures
  without `__type`.
- Evidence diff treated zero/null/formatted-string to real cents
  as no anomaly; snapshot validation could throw on type drift
  and missed duplicate place ids and live `runtimeDisplay`.
- Manifest validation accepted rollover dates, userinfo origins,
  empty license names, and future license reviews.
- Listing-link validation accepted port/userinfo homepages;
  corrections accepted contiguous phone numbers; sample-mode PMI
  assumption showed 50 bps when no PMI was charged.

## Deferred, with reason

- Held-out sale-price validation remains open (#118/#123); no
  accuracy claim beyond method checks.
- Cache TTL asymmetry in `runtime-data.ts` (fallback cached 60s,
  snapshot errors uncached) is bounded and deliberate; revisit if
  outage behavior matters at launch traffic.
- Publish-pointer same-id/different-content and rollback-retry
  semantics in `ingestion.ts` are operator-path only; the Dynamo
  conditional-write path is the production guard.
