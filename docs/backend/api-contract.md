# Nitro API contract audit (#127)

Jan 1, 2027 slice. Routes: `server/api/calculate.ts`,
`server/api/places.ts`. Pure contract logic:
`server/utils/api-contract.ts`; headers and rate limiting:
`server/utils/api-guard.ts`; request schema: `shared/contracts.ts`.
Tests: `tests/api-contract.test.ts` (unit) and
`e2e/api-contract.spec.ts` (HTTP against the built server).
Traceability: PRD Space `housing-cost-website-prd`, backend spec
`culdei-backend-spec-2`, frontend spec `culdei-frontend-spec`,
`.agents/backend.md`, `.agents/legal.md`. Hamburg golden unchanged:
owning $3,727/mo (372746 cents), lender $3,274/mo (327371),
minimum cash $35,108 (3510830).

## Contract

`POST /api/calculate`, `Content-Type: application/json`, body at
most 2048 bytes, exactly the contract fields (unknown fields are
rejected): `placeId` slug (at most 64 chars), `monthlyBudgetCents`
10000 to 5000000, `cashCents` 0 to 100000000, `rateBps` 0 to 2000,
`utilitiesCents` optional/null or 0 to 500000, `hoaCents` null or 0
to 500000. Pure integer cents/bps only. The response carries pure
integer cents/bps in every money field; the frontend formats. The
frontend callers (`app/pages/index.vue`,
`app/pages/places/[slug].vue`) send exactly this shape and treat
any non-2xx as a generic retry message, so error codes are
additive for them.

`GET /api/places?q=...` (HEAD allowed), query at most 80 chars,
at most 10 results, each a `PlaceSummary` with integer
`modeledPriceCents`. No frontend caller yet; the shape is pinned
for the search UI.

Errors share one shape, `{ error, statusCode, statusMessage,
data: { code } }`, with static messages that never echo request
values:

| Status | Code                     | When                            |
| ------ | ------------------------ | ------------------------------- |
| 400    | `invalid-json`           | Empty or malformed JSON body    |
| 400    | `invalid-request`        | Schema or bounds violation      |
| 400    | `invalid-query`          | Repeated or over-80-char `q`    |
| 404    | `place-not-covered`      | Well-formed unknown `placeId`   |
| 405    | `method-not-allowed`     | Wrong method; `Allow` is set    |
| 413    | `payload-too-large`      | Body over 2048 bytes            |
| 415    | `unsupported-media-type` | Non-JSON content type           |
| 429    | `rate-limited`           | Bucket empty; `Retry-After` set |

Calculation is pure and idempotent: the same request returns the
same body and mutates nothing, so client retries are safe without
an idempotency key.

## Privacy

Budget and cash exist only in the calculate request body and its
private response to the same client. They are never stored,
logged, sent to analytics, or echoed in an error (tests use
sentinel values and assert absence). The API routes log nothing;
`redactForLog` strips budget/cash keys at any depth as defense in
depth for any future logging. DynamoDB writes already reject
budget/cash fields (`server/utils/dynamo.ts`).

## Cache

Every calculate response, success or error, is
`private, no-store`, set by the handler (errors return instead of
throwing because Nitro's error handler overwrites cache-control
with `no-cache`, which a shared cache may store). Route rules in
`nuxt.config.ts` repeat the policy as a second layer.

Places success is
`public, max-age=3600, stale-while-revalidate=86400`: shared
caches may serve it stale for a day while revalidating. Place
data is a labeled sample seed that changes only on deploy, so
that window is honest. A strong ETag over the exact body makes
revalidation versioned: any body change yields a fresh 200, an
unchanged body a 304. Places errors are `private, no-store`,
never public-cached.

## Rate limiting, honest limits

Per-IP token bucket: calculate burst 60, refill 1/second; places
burst 120, refill 2/second. Legitimate use (a few submits, or
type-ahead search) never approaches this. `RateLimit-Limit`,
`RateLimit-Remaining`, and `RateLimit-Reset` ride every response;
429 adds `Retry-After`. Identity is the last `X-Forwarded-For`
hop (appended by the Amplify/CloudFront edge; earlier entries are
client-spoofable), else the socket address. Requests with no IP
identity, including internal SSR calls, share a 10x aggregate
bucket so rendering cannot throttle itself.

State is in-memory: on Amplify/Lambda each warm instance has its
own buckets and a cold start resets them, so this bounds abuse
per instance, not globally. A hard global quota needs shared
storage or edge rules, which wait on the provisioning gate
(#141); nothing here provisions AWS or spends money. The key map
is capped at 10,000 entries so rotating keys cannot grow memory
without limit.

## Bounds and headers

Body size is checked from `Content-Length` before reading and by
byte length after; h3 buffers the body, so the Lambda payload cap
is the hard memory bound and 2048 bytes is the contract bound.
Search query length and result count are capped above; nearby
results are capped by `selectNearbyExpansion` (five same-radius
plus three farther, each at least $50 less a month; response
carries `nearbyRadiusMiles`, `farther`, `fartherRadiusMiles`, and
`nearbyMinSavingCents`). Both routes send
`x-content-type-options: nosniff`, `referrer-policy: no-referrer`,
`x-frame-options: DENY`, and
`cross-origin-resource-policy: same-origin`. The API is
same-origin only: no `Access-Control-Allow-Origin` is ever
emitted, and a CORS preflight gets the 405 contract with no grant.

## Defects fixed

1. Malformed JSON threw into Nitro's error handler, losing the
   `private, no-store` header (overwritten with `no-cache`) on a
   route whose request carries private numbers. Now a static 400.
2. No body-size, content-type, or method contract: oversized
   bodies were fully parsed, any content type was accepted, and
   wrong methods got Nitro's 404 error shape and cache headers.
   Now 413/415/405 under the same private error contract.
3. No rate limiting at all. Now per-IP token buckets with
   `Retry-After`, sized above legitimate use, with the
   per-instance Lambda limit documented instead of oversold.
4. Search accepted unbounded query length, silently swallowed
   repeated `q` parameters, and had no result cap. Now 400s and a
   10-result cap.
5. Places errors inherited the public route-rule cache header.
   Now only success is public; errors are `private, no-store`,
   and success carries a body ETag for versioned revalidation.
6. The request schema ignored unknown fields and accepted an
   unbounded `placeId`. Now strict fields and a bounded slug, so
   extra personal data cannot ride along unnoticed.
7. No security headers on API responses. Now nosniff, no-referrer,
   frame denial, and same-origin resource policy on both routes.
