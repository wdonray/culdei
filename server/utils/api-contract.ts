import { createHash } from "node:crypto";
import { isCalculateRequest, type CalculateRequest } from "#shared/contracts";

/**
 * HTTP contract for the Nitro API (#127). Pure helpers only: route
 * handlers own the h3 event, everything decidable without one lives
 * here so contract tests pin it without a server.
 *
 * Privacy rule: budget and cash travel in the calculate request body
 * and its private response only. They are never stored, logged, put
 * in analytics, or echoed in an error body. Every error below is a
 * static string chosen by code, never derived from request values.
 */

export const CALCULATE_CACHE_CONTROL = "private, no-store";
export const PLACES_CACHE_CONTROL =
  "public, max-age=3600, stale-while-revalidate=86400";

/** Same-origin API: no CORS grant is ever emitted. */
export const API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "cross-origin-resource-policy": "same-origin",
};

/**
 * A valid calculate body is ~150 bytes. 2 KiB leaves generous room
 * for whitespace while bounding parse work. The handler checks
 * Content-Length before reading and the byte length after; h3
 * buffers the body, so the platform payload cap (Lambda ~6 MB) is
 * the hard memory bound and this is the contract bound.
 */
export const MAX_CALCULATE_BODY_BYTES = 2_048;
export const MAX_SEARCH_QUERY_LENGTH = 80;
export const MAX_SEARCH_RESULTS = 10;

export interface ApiErrorBody {
  error: true;
  statusCode: number;
  statusMessage: string;
  data: { code: string };
}

export function apiError(
  statusCode: number,
  code: string,
  statusMessage: string,
): ApiErrorBody {
  return { error: true, statusCode, statusMessage, data: { code } };
}

export type ContractFailure = {
  ok: false;
  statusCode: number;
  code: string;
  statusMessage: string;
};

export type CalculateBodyResult =
  { ok: true; request: CalculateRequest } | ContractFailure;

export function parseCalculateBody(
  raw: string | undefined,
): CalculateBodyResult {
  if (
    raw === undefined ||
    new TextEncoder().encode(raw).length > MAX_CALCULATE_BODY_BYTES
  ) {
    return raw === undefined
      ? failure(400, "invalid-json", "Check the numbers and try again.")
      : failure(413, "payload-too-large", "That request is too large.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Never echo the body: it may carry budget/cash values.
    return failure(400, "invalid-json", "Check the numbers and try again.");
  }
  if (!isCalculateRequest(parsed)) {
    return failure(400, "invalid-request", "Check the numbers and try again.");
  }
  return { ok: true, request: parsed };
}

export function isJsonContentType(value: string | undefined): boolean {
  if (!value) return false;
  const mediaType = value.split(";", 1)[0]?.trim().toLowerCase();
  return mediaType === "application/json";
}

export type SearchQueryResult = { ok: true; query: string } | ContractFailure;

export function parseSearchQuery(value: unknown): SearchQueryResult {
  if (value === undefined) return { ok: true, query: "" };
  if (typeof value !== "string" || value.length > MAX_SEARCH_QUERY_LENGTH) {
    return failure(400, "invalid-query", "Check the search and try again.");
  }
  return { ok: true, query: value };
}

function failure(
  statusCode: number,
  code: string,
  statusMessage: string,
): ContractFailure {
  return { ok: false, statusCode, code, statusMessage };
}

/**
 * Per-key token bucket. State is in-memory, so on Amplify/Lambda it
 * is per warm instance: concurrent instances each allow the full
 * burst, and a cold start resets every bucket. It is an abuse
 * bound, not a hard quota; a hard quota would need shared storage
 * (DynamoDB/edge), which is gated on provisioning approval. The
 * key map is size-bounded so rotating keys cannot grow memory
 * without limit; evicting the oldest key resets that bucket, which
 * rotating-key attackers already achieve by changing key.
 */
export class TokenBucketLimiter {
  private readonly buckets = new Map<
    string,
    { tokens: number; updatedAtMs: number }
  >();

  constructor(
    private readonly options: {
      capacity: number;
      refillPerSecond: number;
      maxKeys?: number;
    },
  ) {}

  get size(): number {
    return this.buckets.size;
  }

  take(
    key: string,
    nowMs: number,
  ): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
    resetAfterSeconds: number;
  } {
    const { capacity, refillPerSecond } = this.options;
    const maxKeys = this.options.maxKeys ?? 10_000;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= maxKeys) {
        const oldest = this.buckets.keys().next().value;
        if (oldest !== undefined) this.buckets.delete(oldest);
      }
      bucket = { tokens: capacity, updatedAtMs: nowMs };
    } else {
      const elapsedSeconds = Math.max(0, nowMs - bucket.updatedAtMs) / 1_000;
      bucket.tokens = Math.min(
        capacity,
        bucket.tokens + elapsedSeconds * refillPerSecond,
      );
      // A rewound clock must not re-earn the interval later.
      bucket.updatedAtMs = Math.max(bucket.updatedAtMs, nowMs);
      // Refresh insertion order so eviction drops the stalest key.
      this.buckets.delete(key);
    }
    this.buckets.set(key, bucket);

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterSeconds: 0,
        resetAfterSeconds: Math.ceil(
          (capacity - bucket.tokens) / refillPerSecond,
        ),
      };
    }
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((1 - bucket.tokens) / refillPerSecond),
      ),
      resetAfterSeconds: Math.ceil(
        (capacity - bucket.tokens) / refillPerSecond,
      ),
    };
  }
}

/**
 * Rate-limit identity. Behind Amplify/CloudFront the trustworthy
 * entry is the last X-Forwarded-For hop (appended by the edge);
 * earlier entries are client-supplied and spoofable, so they are
 * ignored. Without a forwarded chain, use the socket address.
 * Internal SSR calls carry neither and share the "unknown" bucket,
 * which handlers size as an aggregate safety valve.
 */
export function clientKey(
  forwardedFor: string | undefined,
  remoteAddress: string | undefined,
): string {
  const hops = (forwardedFor ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  const lastHop = hops[hops.length - 1];
  if (lastHop && isIpLike(lastHop)) return lastHop;
  if (remoteAddress && isIpLike(remoteAddress)) return remoteAddress;
  return "unknown";
}

function isIpLike(value: string): boolean {
  if (value.length > 45) return false;
  // IPv4: four octets, each 0-255, no ports or extra segments.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(value)) {
    return value.split(".").every((octet) => Number(octet) <= 255);
  }
  // IPv6: hex groups separated by colons, optional :: compression,
  // optional embedded IPv4 tail. Bare hex words are not addresses.
  if (!value.includes(":")) return false;
  const tail = value.split(":").pop() ?? "";
  const head = tail.includes(".")
    ? value.slice(0, value.length - tail.length - 1)
    : value;
  if (tail.includes(".") && !isIpLike(tail)) return false;
  const groups = head.split(":");
  if (groups.length > 8) return false;
  if (groups.filter((group) => group === "").length > 2) return false;
  return groups.every(
    (group) => group === "" || /^[0-9a-fA-F]{1,4}$/.test(group),
  );
}

/** Strong validator over the exact response bytes (public data). */
export function etagFor(body: string): string {
  const digest = createHash("sha256").update(body).digest("base64url");
  return `"${digest.slice(0, 27)}"`;
}

export function ifNoneMatchMatches(
  header: string | undefined,
  etag: string,
): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((candidate) => candidate.trim().replace(/^W\//, ""))
    .some((candidate) => candidate === "*" || candidate === etag);
}

const SENSITIVE_KEY =
  /budget|cash|amount|money|price|income|salary|email|phone|token|secret|password/i;
const FORMATTED_MONEY =
  /\$\s?\d[\d,]*(?:\.\d+)?|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\d{5,}/g;

/**
 * Defense in depth for any future logging: strip money fields by
 * key name at any depth before a value can reach a log line. The
 * API routes currently log nothing at all; tests pin both facts.
 */
export function redactForLog(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") {
    return value.replace(FORMATTED_MONEY, "[redacted-number]");
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactForLog(item, depth + 1));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key.replace(FORMATTED_MONEY, "[redacted-number]"),
        SENSITIVE_KEY.test(key) ? "[redacted]" : redactForLog(entry, depth + 1),
      ]),
    );
  }
  return value;
}
