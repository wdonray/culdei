# Sentry + automatic GitHub tickets (#236)

Jan 2, 2027. Project `culdei` exists in the existing Sentry org
`donray-williams` (platform javascript-nuxt, one active client key;
no paid upgrade was needed). The DSN is never printed or committed.
Code is env-gated and scrubbed; live enablement is the Amplify env
step below, which needs AWS console access.

## What sends, and what never does

- Browser (`app/plugins/sentry.client.ts`) and server
  (`server/plugins/sentry.ts`) reporters build events with
  `buildErrorReport` and POST a Sentry envelope directly
  (`shared/sentry.ts`). No SDK, no tracing, no replay.
- A report carries: error type, scrubbed message, route class
  (home/place/guides/guide/trust/other), release = `package.json`
  version, environment. Structurally absent: budget, cash, place
  entry, query, slug, cookies, headers, body, user.
- Caps: browser 5 events per page load, server 20 per boot,
  deduped by type + scrubbed message, sample rate
  `NUXT_PUBLIC_SENTRY_SAMPLE_RATE` (default 1, errors only).
  Browser reporting honors Do Not Track / Global Privacy Control.
- Privacy copy: Privacy page, "Appearance and analytics".

## Enable live (Amplify env, then redeploy)

Amplify env vars are build-time only and never reach SSR at
runtime (verified Jan 2, 2027: vars set + redeploy 93, webhook
still 503 `not-configured`). `nuxt.config.ts` therefore reads
them with `process.env` during the build into runtimeConfig
defaults; private keys land only in the server compute bundle,
never client assets/HTML (only the DSN is public, by design),
and nothing is committed. `amplify.yml` logs presence only.
Risk, per AWS guidance: anyone with deployment-artifact access
could read baked values, so the GitHub PAT stays least-privilege
(one repo, Issues only) and rotation = update env + redeploy.
Hardening path when console time allows: move webhook secret +
PAT to SSM SecureString, grant the compute role
`ssm:GetParameter` on those two parameters only, fetch+cache at
runtime, then remove them from Amplify env. In the Amplify console for the
culdei app, branch `main`, set:

| Variable                         | Value                                                      |
| -------------------------------- | ---------------------------------------------------------- |
| `NUXT_PUBLIC_SENTRY_DSN`         | DSN from Sentry: culdei project > Settings > Client Keys   |
| `NUXT_SENTRY_DSN`                | Same DSN                                                   |
| `NUXT_SENTRY_WEBHOOK_SECRET`     | Client secret of the Sentry internal integration (below)   |
| `NUXT_GITHUB_TOKEN`              | Fine-grained PAT, only `wdonray/culdei`, Issues read/write |
| `NUXT_PUBLIC_SENTRY_SAMPLE_RATE` | Optional, `1` default                                      |

Then redeploy `main` and verify: throw a test error in the browser
console on the preview, confirm one scrubbed event in the culdei
Sentry project tagged with the current release, and confirm no
budget/cash/place text in it. Also set the project event cap /
spike protection in Sentry before real traffic.

## Webhook: Sentry issue -> GitHub ticket

Endpoint: `POST /api/sentry-webhook`
(`server/api/sentry-webhook.ts`, logic in
`server/utils/sentry-webhook.ts`, tests in `tests/parity.test.ts`).

1. Sentry org settings > Developer Settings > New Internal
   Integration, name `culdei-github-tickets`.
2. Webhook URL `https://culdei.com/api/sentry-webhook`, enable
   Issue and Event Alert webhooks (issue created / alert
   triggered), no other permissions needed.
3. Copy the integration client secret into
   `NUXT_SENTRY_WEBHOOK_SECRET` (above) and redeploy. The endpoint
   verifies `sentry-hook-signature` as HMAC-SHA256 over the raw
   body; a bad signature creates nothing.
4. On a verified new issue it searches GitHub for the dedupe
   marker `<!-- culdei-sentry-fingerprint:<sentry-issue-id> -->`
   across open and closed issues. Found: 200 deduped, no new
   ticket. Not found: creates one issue titled `[Sentry] ...`
   with the Sentry link, labels `bug`, `mvp`, `platform`,
   milestone `MVP/V1 Answer`, never `ready`. Add it to Project 3
   (Culdei) at triage; the endpoint does not write project fields.
5. Test end to end: send a test event to the culdei project,
   confirm exactly one GitHub issue appears, resend/retry the
   webhook, confirm no duplicate, then resolve the Sentry issue
   and close the ticket.

Failure modes: unconfigured secret/token -> 503 `not-configured`,
nothing created. Bad signature -> 401. Resolved/assigned/other
actions -> 202 `ignored`. GitHub outage -> 502, Sentry retries,
dedupe makes the retry safe. Oversized body -> 413.

## Status Jan 2, 2027

Jan 2, 2027: env vars set in Amplify (all branches + main),
internal integration + alert created, fine-grained PAT created,
redeploy 93 deployed, but webhook still 503 because SSR never
sees Amplify env at runtime. Fix: build-time bake above.
Verify after merge deploy: bad-signature POST = 401 (not 503),
homepage payload carries the public DSN, one real test error
creates exactly one `[Sentry]` ticket, resend dedupes.
