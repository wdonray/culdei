# Observability, analytics, errors, cost alerts (#129)

Enabled Jan 2, 2027 with Donray approval (#129): same-origin
analytics and client error reporting are **on**, with the privacy
copy updated in the same change. No third-party tracker, no new
spending, Hamburg golden
and empty start unchanged. Kill switch:
`NUXT_PUBLIC_ANALYTICS_ENABLED=false` stops client analytics;
error reporting honors DNT/GPC only.

Code: `shared/observability.ts` (taxonomy, scrubbers, error shape),
`app/composables/useAnalytics.ts` (client transport),
`app/plugins/error-reporting.client.ts` (Vue/window error capture),
`server/api/analytics.ts` and `server/api/errors.ts` (intake),
`server/utils/observability.ts` (intake parsers, logs, request id,
health, cost thresholds), `server/api/health.ts`, definitions in
`docs/backend/cost-alerts.json`. Tests:
`tests/observability.test.ts` (sentinel values asserted absent) and
the health case in `e2e/api-contract.spec.ts`.

## Analytics taxonomy

Allowlist only. A payload builder accepts named events with enum
properties; unknown events are rejected, unknown properties and
non-enum values are dropped, partial events are dropped. Budget,
cash, amounts, and free-text place entry have no field to travel
in, which is stronger than scrubbing them out afterwards.

| Event               | Properties (enums only)                          | Fired from                              |
| ------------------- | ------------------------------------------------ | --------------------------------------- |
| `page_view`         | route class: home/place/guides/guide/trust/other | `app/app.vue` route watch               |
| `result_view`       | monthly band, cash band                          | submit success in `app/pages/index.vue` |
| `result_tab`        | tab id                                           | tab change in `VerdictResult.vue`       |
| `share_action`      | action, outcome                                  | copy/save/clear in `VerdictResult.vue`  |
| `calculation_error` | code class                                       | submit failure                          |
| `outbound_click`    | destination class                                | taxonomy only; wire with outbound links |

Payload: event, enum props, calendar date. No user or session id,
no cookie, no user agent, no referrer, no screen size, no slug,
no query. Transport is same-origin `POST /api/analytics`
(`analyticsEnabled: true`, `analyticsEndpoint: "/api/analytics"` in
`nuxt.config.ts`; `analyticsAllowed` accepts a same-origin
`/api/...` path or an HTTPS endpoint and rejects protocol-relative
and plain-HTTP endpoints).

The server re-validates through the allowlist, ignores the client
date, stamps its own day, and stores one DynamoDB item per event:
pk `ANALYTICS#<date>`, sk `EVENT#<iso>#<rand>`, itemType
`analytics-event`, event plus enum props, 400-day TTL. The runtime
IAM policy denies UpdateItem, so there are no atomic counters;
counts are a Query over the day partition later. The deployed
runtime policy must carry the `ANALYTICS#*` PutItem grant now in
`docs/backend/iam/runtime-policy.json`; until it does, writes are
denied and the route drops the event with 204. Unconfigured or
failing storage also returns 204 and stores nothing: analytics
never breaks the page and a dropped event is never claimed as
stored. Intake is POST-only JSON, 1 KB body cap, rate limited
(120 burst, 2/s refill per client).

Consent posture: with no identifiers or fingerprinting there is
nothing to banner, but DNT (`navigator.doNotTrack`) and GPC
(`navigator.globalPrivacyControl`) are honored as opt-outs on the
client, and the server honors `dnt: 1` / `sec-gpc: 1` headers
again by dropping the event with 204. The Privacy page names what
is counted, that bands are aggregate-only, and the DNT/GPC
opt-out; result bands derive from the user's numbers, so that
disclosure is not optional.

Public totals (#233): `/analytics` reads `GET
/api/analytics-summary`, counted from the day-partition event
items (7/30/all-time, cached five minutes). It needs the runtime
IAM Query grant on `ANALYTICS#*`; until that policy is applied in
AWS the page honestly shows totals unavailable, never fake zeros.
Unique visitors are not counted: that would need an identifier.

## Error reporting

Sentry (#236): project `culdei` exists in Donray's existing org,
but reporting to it stays off until a DSN arrives via Amplify env
(`NUXT_SENTRY_DSN` + `NUXT_PUBLIC_SENTRY_DSN`); no SDK dependency,
a lean envelope transport in `shared/sentry.ts` instead. Runbook:
`docs/backend/sentry.md`. The webhook endpoint creates deduped
GitHub tickets once its secret and token are configured.

What runs instead, enabled Jan 2, 2027: a client plugin
(`app/plugins/error-reporting.client.ts`) wraps the Vue error
handler and listens for window `error` and `unhandledrejection`,
honors DNT/GPC, caps reports at 5 per session, and posts
`{type, message, route}` to same-origin `POST /api/errors`. Type
and scrubbed message come from the shared error-report builder;
route is the route class only. No stack, URL slug or query, user
agent, or identifier is sent.

The server re-scrubs and re-validates (type pattern, route-class
enum, message scrubbed again), then writes one structured
single-line JSON log entry (`client.error`) for CloudWatch and
stores nothing else. No IP or user agent is logged. Intake is
POST-only JSON, 2 KB body cap, rate limited (30 burst, 30/min
refill per client), and DNT/GPC headers drop the report with 204.

Before the DSN goes in: set the provider monthly event cap and
sample rate, and plan source-map upload from CI with the release
tag, maps kept out of the public bundle.

## Server logs and health

Single-line JSON, allowlisted fields: timestamp, level, event,
request id, route class, status, duration. No IP, user agent,
query, headers, or body. Inbound `x-request-id` is honored only
when well-formed; arbitrary header text is never reflected. The
only route that logs is `/api/errors` (one `client.error` line per
accepted report); every other API route logs nothing.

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

| Decision                                                      | Who                         | Why                                                                              | Implementation effect                                                                                                                                                     | Blockers                                                                       |
| ------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Allowlist taxonomy, enum props, date-only payload             | Backend + Legal + Marketing | Counts marketing needs (funnel, tabs, share) without finance or identity leakage | `buildAnalyticsEvent` drops everything else; sentinel tests                                                                                                               | Done Jan 2, 2027: privacy copy updated, Donray approved                        |
| No cookies/ids/fingerprinting; honor DNT/GPC; no banner       | Legal + PM                  | Nothing to consent to, opt-outs still respected                                  | `analyticsAllowed` gate; DNT/GPC honored client and server                                                                                                                | Revisit if any identifier is ever proposed                                     |
| Same-origin event items over third-party tracker              | Backend + Marketing         | No new vendor or account; runtime IAM denies UpdateItem, so no atomic counters   | `POST /api/analytics` stores `ANALYTICS#<date>` / `EVENT#...` items, counted by Query                                                                                     | Deployed runtime policy must carry the `ANALYTICS#*` PutItem grant             |
| No Sentry SDK; same-origin log plus env-gated Sentry envelope | Backend + PM                | SDK payload vs #139 budget                                                       | Client plugin posts scrubbed type/message/route class to `/api/errors`; Sentry reporter sends only with a DSN in env; project `culdei` created Jan 2, test event verified | Amplify env DSN/secret/token, IAM analytics read, source-map upload, event cap |
| Logs allowlisted; only `/api/errors` logs                     | Backend + Legal             | Budget/cash must never appear in logs                                            | JSON builder + scrubber; one `client.error` line per report                                                                                                               | Log retention follows the platform default                                     |
| Health reports data mode truthfully                           | Backend + PM                | Liveness must not disguise sample data as live                                   | `/api/health` contract + e2e                                                                                                                                              | None                                                                           |
| Cost alerts as definitions only                               | Backend + PM                | $5 target with no spend cap needs early warning                                  | Budgets applied; alarms JSON + apply runbook, thresholds test-pinned                                                                                                      | SNS topic creation at apply time                                               |
