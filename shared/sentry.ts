/**
 * Sentry transport (#236), SDK-free on purpose: the official SDK
 * would spend a large share of the client payload budget to POST
 * one scrubbed envelope. Events come from buildErrorReport
 * (shared/observability.ts), so headers, body, cookies, user,
 * budget, cash, and place entry are structurally absent. Nothing
 * sends without a DSN from the environment; the DSN is never
 * logged, committed, or echoed in a response.
 */

import {
  routeClass,
  scrubString,
  sentryEnabled,
  type ErrorReportInput,
} from "./observability";

export interface SentryTarget {
  /** Envelope ingest URL derived from the DSN. */
  envelopeUrl: string;
  /** Public key from the DSN, sent as the auth header value part. */
  publicKey: string;
}

/** Derive the ingest target from a DSN, or null when unusable. */
export function sentryTarget(dsn: unknown): SentryTarget | null {
  if (typeof dsn !== "string" || !sentryEnabled({ dsn })) return null;
  const parsed = new URL(dsn);
  const projectId = parsed.pathname.slice(1);
  return {
    envelopeUrl: `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`,
    publicKey: parsed.username,
  };
}

export interface SentrySendOptions {
  dsn?: string;
  release?: string;
  environment?: string;
  /** 0..1, errors only. Invalid values fall back to 1. */
  sampleRate?: number | string;
  /** Hard cap per reporter instance (one page load / server boot). */
  maxEvents?: number;
  /** Do Not Track / Global Privacy Control opt-out. */
  optedOut?: boolean;
}

export type EnvelopeSender = (
  url: string,
  headers: Record<string, string>,
  body: string,
) => void;

function cleanRate(value: number | string | undefined): number {
  const rate = Number(value ?? 1);
  return Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1;
}

/**
 * Build a reporter: env-gated, sampled, capped, and deduped by
 * error type + scrubbed message so a render loop cannot flood the
 * project (or the bill). The sender is injected for tests.
 */
export function createSentryReporter(
  options: SentrySendOptions,
  send: EnvelopeSender,
  random: () => number = Math.random,
): (input: ErrorReportInput) => boolean {
  const target = sentryTarget(options.dsn);
  const rate = cleanRate(options.sampleRate);
  const cap = Math.max(0, Math.floor(options.maxEvents ?? 5));
  const seen = new Set<string>();
  let sent = 0;
  return (input) => {
    if (!target || options.optedOut || sent >= cap) return false;
    if (random() >= rate) return false;
    // Lean event shape (buildErrorReport's contract, minus extras):
    // scrubbed message, route class only, no user/headers/body.
    const error =
      input.error instanceof Error
        ? input.error
        : new Error(String(input.error));
    const report = {
      platform: "javascript",
      level: "error",
      timestamp: new Date().toISOString(),
      ...(options.release ? { release: scrubString(options.release) } : {}),
      environment: ["production", "preview", "development", "test"].includes(
        options.environment ?? "",
      )
        ? options.environment
        : "production",
      exception: {
        values: [
          {
            type: /^[A-Za-z][A-Za-z0-9_.-]{0,99}$/.test(error.name)
              ? error.name
              : "Error",
            value: scrubString(error.message),
          },
        ],
      },
      tags: { route: input.url ? routeClass(input.url) : "other" },
    };
    const first = report.exception.values[0] as {
      type: string;
      value: string;
    };
    const fingerprint = `${first.type}:${first.value}`;
    if (seen.has(fingerprint)) return false;
    seen.add(fingerprint);
    const id = crypto.randomUUID().replaceAll("-", "");
    const body = [
      JSON.stringify({ event_id: id, sent_at: report.timestamp }),
      JSON.stringify({ type: "event" }),
      JSON.stringify({ event_id: id, ...report }),
    ].join("\n");
    try {
      send(
        target.envelopeUrl,
        {
          "content-type": "application/x-sentry-envelope",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_client=culdei/1, sentry_key=${target.publicKey}`,
        },
        body,
      );
      sent += 1;
      return true;
    } catch {
      return false;
    }
  };
}
