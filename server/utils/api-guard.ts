import type { H3Event } from "h3";
import { CORRECTION_RATE_LIMIT } from "#shared/trust-contracts";
import {
  API_SECURITY_HEADERS,
  clientKey,
  TokenBucketLimiter,
} from "./api-contract";

/**
 * Shared route guard: security headers and rate limiting for the
 * Nitro API (#127). Limiter state is module-level, so it lives per
 * warm Lambda instance on Amplify and resets on cold start. That
 * bounds abuse from one client against one instance; it is not a
 * global quota. See docs/backend/api-contract.md.
 *
 * Sizing: a person submits a handful of calculations a minute and
 * search is type-ahead shaped, so 60/min calculate and 120/min
 * search per IP never block legitimate use. Requests with no IP
 * identity (internal SSR calls, or a platform that forwards none)
 * share a 10x aggregate bucket so page rendering cannot throttle
 * itself while runaway loops still hit a ceiling.
 */
const LIMITS = {
  calculate: { capacity: 60, refillPerSecond: 1 },
  places: { capacity: 120, refillPerSecond: 2 },
  // Corrections intake (#130): a person reports an error rarely.
  // 5/hour per client bounds spam without blocking a real report.
  corrections: CORRECTION_RATE_LIMIT,
  // Analytics (#129): page views plus tab/share events from one
  // visitor are a handful a minute; 120 burst, 2/s refill bounds a
  // script without dropping real counts.
  analytics: { capacity: 120, refillPerSecond: 2 },
  // Client error reports (#129): the client caps itself at 5 per
  // session; 30 burst, 30/min refill bounds a broken page or a
  // script flooding the log.
  errors: { capacity: 30, refillPerSecond: 0.5 },
} as const;

const limiters = {
  calculate: new TokenBucketLimiter(LIMITS.calculate),
  calculateUnknown: new TokenBucketLimiter({
    capacity: LIMITS.calculate.capacity * 10,
    refillPerSecond: LIMITS.calculate.refillPerSecond * 10,
  }),
  places: new TokenBucketLimiter(LIMITS.places),
  placesUnknown: new TokenBucketLimiter({
    capacity: LIMITS.places.capacity * 10,
    refillPerSecond: LIMITS.places.refillPerSecond * 10,
  }),
  corrections: new TokenBucketLimiter(LIMITS.corrections),
  correctionsUnknown: new TokenBucketLimiter({
    capacity: LIMITS.corrections.capacity * 10,
    refillPerSecond: LIMITS.corrections.refillPerSecond * 10,
  }),
  analytics: new TokenBucketLimiter(LIMITS.analytics),
  analyticsUnknown: new TokenBucketLimiter({
    capacity: LIMITS.analytics.capacity * 10,
    refillPerSecond: LIMITS.analytics.refillPerSecond * 10,
  }),
  errors: new TokenBucketLimiter(LIMITS.errors),
  errorsUnknown: new TokenBucketLimiter({
    capacity: LIMITS.errors.capacity * 10,
    refillPerSecond: LIMITS.errors.refillPerSecond * 10,
  }),
};

export function applyApiHeaders(event: H3Event, cacheControl: string): void {
  setResponseHeaders(event, {
    ...API_SECURITY_HEADERS,
    "cache-control": cacheControl,
  });
}

/**
 * Consume one token for this client. Always sets RateLimit-*
 * headers; on denial also sets Retry-After and returns its value.
 */
export function consumeRateLimit(
  event: H3Event,
  route: keyof typeof LIMITS,
): { allowed: boolean; retryAfterSeconds: number } {
  const key = clientKey(
    getRequestHeader(event, "x-forwarded-for"),
    event.node.req.socket?.remoteAddress,
  );
  const unknown = key === "unknown";
  const limiter = unknown ? limiters[`${route}Unknown`] : limiters[route];
  const capacity = LIMITS[route].capacity * (unknown ? 10 : 1);
  const result = limiter.take(key, Date.now());
  setResponseHeaders(event, {
    "ratelimit-limit": String(capacity),
    "ratelimit-remaining": String(result.remaining),
    "ratelimit-reset": String(result.resetAfterSeconds),
  });
  if (!result.allowed) {
    setResponseHeader(event, "retry-after", result.retryAfterSeconds);
  }
  return result;
}
