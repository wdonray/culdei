import { randomUUID } from "node:crypto";
import {
  buildAnalyticsEvent,
  parseClientErrorReport,
  routeClass,
  scrubValue,
  type AnalyticsEvent,
  type ClientErrorReport,
} from "#shared/observability";

/**
 * Structured server logging, request ids, health contract, cost
 * alert thresholds, and the same-origin analytics/error intake
 * parsers (#129, enabled Jan 2, 2027). Log lines are single-line
 * JSON with an allowlisted field set: level, event name, request
 * id, route class, status, duration. No IP, user agent, query
 * string, headers, or body ever enters a line; extra fields pass
 * the shared scrubber.
 */

const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Honor a well-formed inbound request id (so Amplify/CloudFront ids
 * correlate), otherwise mint one. Arbitrary header text is never
 * reflected into logs.
 */
export function resolveRequestId(
  inbound: string | undefined,
  mint: () => string = randomUUID,
): string {
  return inbound && REQUEST_ID.test(inbound) ? inbound : mint();
}

export interface LogInput {
  level: "info" | "warn" | "error";
  event: string;
  requestId: string;
  url?: string;
  status?: number;
  durationMs?: number;
  fields?: Record<string, unknown>;
  now?: Date;
}

export function buildLogLine(input: LogInput): string {
  return JSON.stringify({
    ts: (input.now ?? new Date()).toISOString(),
    level: input.level,
    event: /^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(input.event)
      ? input.event
      : "event",
    requestId: /^[A-Za-z0-9-]{8,64}$/.test(input.requestId)
      ? input.requestId
      : "invalid",
    ...(input.url ? { route: routeClass(input.url) } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.durationMs !== undefined
      ? { durationMs: Math.max(0, Math.round(input.durationMs)) }
      : {}),
    ...(input.fields ? { fields: scrubValue(input.fields) } : {}),
  });
}

export type LogSink = (line: string) => void;

/** Logger with injected sink; default writes one JSON line to stdout. */
export function createLogger(sink: LogSink = (line) => console.log(line)) {
  return (input: LogInput): void => {
    try {
      sink(buildLogLine(input));
    } catch {
      // Logging must never break a request.
    }
  };
}

export interface HealthInput {
  release?: string;
  now?: Date;
  /** True while runtime serves labeled sample seeds, not live data. */
  sampleData: boolean;
}

/**
 * Health/readiness contract for GET /api/health. Liveness only: it
 * proves the compute runtime answers, names the release and data
 * mode truthfully, and exposes no config, counts, or internals.
 * Readiness for real data stays gated on the display/Dynamo gates;
 * sample mode is reported, never disguised as live.
 */
export function buildHealth(input: HealthInput) {
  return {
    status: "ok",
    release: input.release ?? "dev",
    time: (input.now ?? new Date()).toISOString(),
    dataMode: input.sampleData ? "sample-seed" : "live",
    checks: { app: "ok" },
  };
}

/**
 * Cost alert thresholds against the $5/month target (backend spec).
 * Definitions as code in docs/backend/cost-alerts.json, applied only
 * at #141 provisioning with Donray approval. Alerts notify; the
 * hard controls are throttling, caching, no-Scan IAM, and the
 * payload/rate budgets, because on-demand AWS has no spend cap.
 */
export const COST_TARGET_USD = 5;
export const COST_ALERTS = [
  { name: "culdei-cost-50pct", thresholdUsd: 2.5, severity: "warn" },
  { name: "culdei-cost-100pct", thresholdUsd: 5, severity: "critical" },
  { name: "culdei-cost-200pct", thresholdUsd: 10, severity: "critical" },
] as const;

/** Body caps for the same-origin intake routes (#129). A valid
 * analytics event is ~120 bytes and an error report is a type, a
 * capped message, and a route class, so these bounds are generous
 * for whitespace and tight against abuse. */
export const MAX_ANALYTICS_BODY_BYTES = 1_024;
export const MAX_ERROR_BODY_BYTES = 2_048;

export type IntakeResult<T> =
  | { ok: true; value: T }
  | { ok: false; statusCode: 400 | 413; code: string; statusMessage: string };

function parseIntakeBody<T>(
  raw: string | undefined,
  maxBytes: number,
  parse: (input: unknown) => T | null,
  invalidMessage: string,
): IntakeResult<T> {
  if (raw !== undefined && new TextEncoder().encode(raw).length > maxBytes) {
    return {
      ok: false,
      statusCode: 413,
      code: "payload-too-large",
      statusMessage: "That report is too large.",
    };
  }
  let parsed: unknown;
  try {
    parsed = raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  const value = parse(parsed);
  if (value === null) {
    return {
      ok: false,
      statusCode: 400,
      code: "invalid-report",
      statusMessage: invalidMessage,
    };
  }
  return { ok: true, value };
}

/**
 * Analytics intake body: re-validated through the shared allowlist,
 * so unknown events are rejected and unknown properties (budget,
 * cash, place entry, a client-supplied date) are dropped. The
 * server stamps its own date when storing; the client date is
 * never trusted.
 */
export function parseAnalyticsBody(
  raw: string | undefined,
): IntakeResult<AnalyticsEvent> {
  return parseIntakeBody(
    raw,
    MAX_ANALYTICS_BODY_BYTES,
    buildAnalyticsEvent,
    "That event is not counted.",
  );
}

/** Error intake body: re-scrubbed and re-validated server-side. */
export function parseErrorBody(
  raw: string | undefined,
): IntakeResult<ClientErrorReport> {
  return parseIntakeBody(
    raw,
    MAX_ERROR_BODY_BYTES,
    parseClientErrorReport,
    "That error report is not accepted.",
  );
}

/**
 * One structured line for a client error report, for CloudWatch.
 * Type, scrubbed message, and route class only: no stack, URL,
 * user agent, or IP is accepted here, so none can be logged.
 * Error reports are stored nowhere else.
 */
export function buildClientErrorLogLine(
  report: ClientErrorReport,
  requestId: string,
  now: Date = new Date(),
): string {
  return buildLogLine({
    level: "error",
    event: "client.error",
    requestId,
    now,
    fields: {
      errorType: report.type,
      message: report.message,
      routeClass: report.route,
    },
  });
}
