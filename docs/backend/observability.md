# Observability, analytics, errors, cost alerts (#129)

Jan 1, 2027 slice. Everything here is built locally and **off by
default**: no analytics endpoint, no Sentry DSN, no account, no
spending, no visual change, Hamburg sample unchanged. Enabling any
transport in production requires Donray approval plus the
privacy-copy update below; AWS alarms apply only at #141
provisioning.

Code: `shared/observability.ts` (taxonomy, scrubbers, error shape),
`app/composables/useAnalytics.ts` (client transport),
`server/utils/observability.ts` (logs, request id, health, cost
thresholds), `server/api/health.ts`, definitions in
`docs/backend/cost-alerts.json`. Tests:
`tests/observability.test.ts` (sentinel values asserted absent) and
the health case in `e2e/api-contract.spec.ts`.

## Analytics taxonomy

Allowlist only. A payload builder accepts named events with enum
properties; unknown events are rejected, unknown properties and
non-enum values are dropped, partial events are dropped. Budget,
cash, amounts, and free-text place entry have no field to travel
in, which is stronger than scrubbing them out afterwards.

| Event | Properties (enums only) | Fired from |
| --- | --- | --- |
| `page_view` | route class: home/place/guides/guide/trust/other | `app/app.vue` route watch |
| `result_view` | monthly band, cash band | submit success in `app/pages/index.vue` |
| `result_tab` | tab id | tab change in `VerdictResult.vue` |
| `share_action` | action, outcome | copy/save/clear in `VerdictResult.vue` |
| `calculation_error` | code class | submit failure |
| `outbound_click` | destination class | taxonomy only; wire with outbound links |

Payload: event, enum props, calendar date. No user or session id,
no cookie, no user agent, no referrer, no screen size, no slug,
no query. Aggregation is daily counters, matching the DynamoDB
`ANALYTICS#<date>` aggregate design (400-day TTL), so the preferred
transport at launch is a same-origin counter endpoint, not a
third-party tracker.

Consent posture: with no identifiers or fingerprinting there is
nothing to banner, but DNT (`navigator.doNotTrack`) and GPC
(`navigator.globalPrivacyControl`) are honored as opt-outs, and
transport requires both an explicit enabled flag and an HTTPS
endpoint (`NUXT_PUBLIC_ANALYTICS_ENABLED`,
`NUXT_PUBLIC_ANALYTICS_ENDPOINT`). Before enabling: Privacy page
gains a plain section naming what is counted, that bands are
aggregate-only, and the DNT/GPC opt-out; result bands derive from
the user's numbers, so that disclosure is not optional.

## Error reporting

Sentry-shaped events built locally, no SDK dependency: the official
SDK would spend a large share of the 150 KB gzip client budget
(#139) to send errors from a site with no account yet. The reporter
is disabled without a valid DSN (`NUXT_SENTRY_DSN`), samples errors
only (no tracing, no session replay), tags release
(`NUXT_RELEASE`) and route class, and structurally omits request
headers, body, cookies, and user. URLs reduce to origin plus route
class; messages and extras pass the shared scrubber (sensitive
keys at any depth, emails, long digit runs, URL query/hash).

Source-map plan at enable time: upload maps from CI with the
release tag, keep maps out of the public bundle, verify one test
error symbolicates without exposing source publicly. Provider
monthly event cap and sample rate are set before the DSN goes in,
not after the first bill.

## Server logs and health

Single-line JSON, allowlisted fields: timestamp, level, event,
request id, route class, status, duration. No IP, user agent,
query, headers, or body. Inbound `x-request-id` is honored only
when well-formed; arbitrary header text is never reflected. The API
routes still log nothing by default; the logger exists so future
logging inherits the scrubber instead of inventing its own.

`GET /api/health` is liveness only: status, release, time,
`dataMode` (`live` when the published snapshot resolves,
`sample-seed` on fallback), app check. Private no-store, security headers, request
id echoed. It is not a readiness claim for real data and exposes
no config or counts.

## Cost alerts

Target $5/month (backend spec). Definitions in
`docs/backend/cost-alerts.json`: AWS Budgets notifications at 50%
(actual and forecasted, warn), 100% (critical), 200% (critical),
plus CloudWatch alarms for DynamoDB consumed read capacity,
throttled requests, and Amplify 5xx. Thresholds in code
(`COST_ALERTS`) and definitions are test-pinned to each other.

Alerts notify; they do not cap. On-demand AWS has no hard spend
cap, so the controls remain API throttling, public-page caching,
no-Scan IAM, and rate/payload budgets. Runbook: 50% review usage
within one business day; 100% throttle calculate/search, verify
cache hit rate, escalate to Donray same day; 200% consider pausing
preview compute, Donray decision. Budgets were applied Jan 1, 2027 (#141). CloudWatch alarms
apply per `docs/backend/cloudwatch-alarms.md`; no real
identifiers live in the repo.

## Decision table

| Decision | Who | Why | Implementation effect | Blockers |
| --- | --- | --- | --- | --- |
| Allowlist taxonomy, enum props, date-only payload | Backend + Legal + Marketing | Counts marketing needs (funnel, tabs, share) without finance or identity leakage | `buildAnalyticsEvent` drops everything else; sentinel tests | Privacy copy + Donray approval before enabling |
| No cookies/ids/fingerprinting; honor DNT/GPC; no banner | Legal + PM | Nothing to consent to, opt-outs still respected | `analyticsAllowed` gate; transport off by default | Revisit if any identifier is ever proposed |
| Aggregate daily counters over third-party tracker | Backend + Marketing | DynamoDB aggregate design already exists; no new vendor or account | Taxonomy matches `ANALYTICS#<date>` counters | Counter endpoint at display/Dynamo gate |
| No Sentry SDK; local Sentry-shaped builder, injected sender | Backend + PM | SDK payload vs #139 budget; no account exists | Reporter disabled without DSN; scrubbing contract pinned | Account, DSN, source-map upload, event cap |
| Logs allowlisted, routes log nothing by default | Backend + Legal | Budget/cash must never appear in logs | JSON builder + scrubber ready; no new log volume | Log retention decision at provisioning |
| Health reports data mode truthfully | Backend + PM | Liveness must not disguise sample data as live | `/api/health` contract + e2e | None |
| Cost alerts as definitions only | Backend + PM | $5 target with no spend cap needs early warning | Budgets applied; alarms JSON + apply runbook, thresholds test-pinned | SNS topic creation at apply time |
