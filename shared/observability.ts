/**
 * Privacy-first observability primitives (#129).
 *
 * One allowlist shared by browser analytics, server logs, and error
 * reports. The rule is structural, not a promise: payload builders
 * accept only named events with enum properties, so budget, cash,
 * amounts, and free-text place entry have no field to travel in.
 * Generic scrubbing is defense in depth for free-form values (error
 * messages, log fields), never the primary control.
 *
 * Nothing here sends anything. Transports are disabled unless an
 * endpoint/DSN is configured, and enabling one in production also
 * requires the privacy-copy update and Donray approval recorded in
 * docs/backend/observability.md.
 */

export const ROUTE_CLASSES = [
  "home",
  "place",
  "guides",
  "guide",
  "trust",
  "other",
] as const;
export type RouteClass = (typeof ROUTE_CLASSES)[number];

const TRUST_PATHS = new Set([
  "/privacy",
  "/methodology",
  "/terms",
  "/disclaimer",
  "/corrections",
]);

/**
 * Map a URL/path to a coarse route class. Query, hash, and slugs are
 * dropped, so a typed place, ZIP, or shared-link parameter can never
 * reach analytics, logs, or an error report through the URL.
 */
export function routeClass(input: string): RouteClass {
  let path = input;
  try {
    path = new URL(input, "https://culdei.invalid").pathname;
  } catch {
    path = input.split(/[?#]/)[0] ?? "";
  }
  if (path === "/" || path === "") return "home";
  if (path.startsWith("/places/")) return "place";
  if (path === "/guides") return "guides";
  if (path.startsWith("/guides/")) return "guide";
  if (TRUST_PATHS.has(path)) return "trust";
  return "other";
}

export const ANALYTICS_EVENTS = {
  page_view: { route: ROUTE_CLASSES },
  result_view: {
    monthly_band: ["comfortable", "stretch", "out-of-reach"],
    cash_band: ["ready", "close", "a-ways-off"],
  },
  result_tab: { tab: ["breakdown", "cash-needed", "places", "sources"] },
  share_action: {
    action: ["copy_summary", "save_device", "clear_saved"],
    outcome: ["success", "failure"],
  },
  calculation_error: {
    code: ["validation", "not-covered", "rate-limited", "network", "unknown"],
  },
  outbound_click: { destination: ["homes", "context-source"] },
} as const;

export type AnalyticsEventName = keyof typeof ANALYTICS_EVENTS;

export interface AnalyticsEvent {
  event: AnalyticsEventName;
  props: Record<string, string>;
}

/**
 * Build an event from untrusted input. Unknown events are rejected;
 * unknown properties and non-enum values are dropped, so sentinel
 * budget/cash/place-entry values passed by a buggy caller cannot
 * survive into the payload.
 */
export function buildAnalyticsEvent(input: unknown): AnalyticsEvent | null {
  if (typeof input !== "object" || input === null) return null;
  const { event, props } = input as { event?: unknown; props?: unknown };
  if (typeof event !== "string" || !Object.hasOwn(ANALYTICS_EVENTS, event))
    return null;
  const name = event as AnalyticsEventName;
  const allowed = ANALYTICS_EVENTS[name] as Record<string, readonly string[]>;
  const source =
    typeof props === "object" && props !== null
      ? (props as Record<string, unknown>)
      : {};
  const clean: Record<string, string> = {};
  for (const [key, values] of Object.entries(allowed)) {
    const value = source[key];
    if (typeof value === "string" && values.includes(value)) {
      clean[key] = value;
    }
  }
  // Every taxonomy property is required: a partial event is a bug,
  // and dropping it beats inventing a default that skews counts.
  if (Object.keys(clean).length !== Object.keys(allowed).length) return null;
  return { event: name, props: clean };
}

export interface AnalyticsConsent {
  /** Explicit config switch; false/absent means never send. */
  enabled?: boolean;
  endpoint?: string;
  /** navigator.doNotTrack === "1" */
  doNotTrack?: boolean;
  /** navigator.globalPrivacyControl === true */
  globalPrivacyControl?: boolean;
}

/**
 * Consent posture: no cookies, no identifiers, no fingerprinting, so
 * no banner; DNT and GPC are honored as opt-outs, and transport
 * stays off until explicitly enabled with an HTTPS endpoint.
 */
export function analyticsAllowed(consent: AnalyticsConsent): boolean {
  if (!consent.enabled || consent.doNotTrack || consent.globalPrivacyControl) {
    return false;
  }
  if (!consent.endpoint) return false;
  try {
    return new URL(consent.endpoint).protocol === "https:";
  } catch {
    return false;
  }
}

export type AnalyticsSender = (endpoint: string, body: string) => void;

/**
 * Fire-and-forget transport. The payload carries the event, its enum
 * props, and the calendar date only: no user or session id, no user
 * agent, no referrer, no screen size, no timestamp finer than a day.
 * Aggregation is by day, matching the DynamoDB aggregate design.
 */
export function createAnalyticsTransport(
  consent: AnalyticsConsent,
  send: AnalyticsSender,
  now: () => Date = () => new Date(),
): (input: unknown) => boolean {
  const allowed = analyticsAllowed(consent);
  return (input) => {
    if (!allowed) return false;
    const event = buildAnalyticsEvent(input);
    if (!event) return false;
    try {
      send(
        consent.endpoint as string,
        JSON.stringify({ ...event, date: now().toISOString().slice(0, 10) }),
      );
      return true;
    } catch {
      return false;
    }
  };
}

const SENSITIVE_KEY =
  /budget|cash|amount|money|price|income|salary|place|query|search|email|name|phone|address|zip|token|secret|password|authorization|cookie|dsn|api[-_]?key/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const LONG_DIGITS = /\d{5,}/g;
// Formatted money ("$3,500.00") and comma-grouped numbers must not
// survive scrubbing just because commas break the digit run.
const FORMATTED_MONEY = /\$\s?\d[\d,]*(?:\.\d+)?/g;
const GROUPED_NUMBER = /\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g;
const URL_LIKE = /https?:\/\/[^\s"']+/gi;
// Bare paths carrying a query string or a place/guide slug.
const PATH_LIKE = /\/(?:places|guides)\/[^\s"']+|\/[^\s"'?]+\?[^\s"']+/g;

/** Scrub one string: URLs lose query/hash, emails and long digit runs go. */
export function scrubString(value: string): string {
  return value
    .replace(URL_LIKE, (url) => {
      try {
        const parsed = new URL(url);
        return `${parsed.origin}${routeClass(parsed.pathname) === "other" ? "/[redacted]" : parsed.pathname.replace(/\/places\/[^/]+/, "/places/[slug]").replace(/\/guides\/[^/]+/, "/guides/[slug]")}`;
      } catch {
        return "[redacted-url]";
      }
    })
    .replace(PATH_LIKE, (path) => {
      const pathname = path.split(/[?#]/)[0] ?? path;
      return `${pathname.replace(/\/places\/[^/]+/, "/places/[slug]").replace(/\/guides\/[^/]+/, "/guides/[slug]")}${path.includes("?") ? "?[redacted]" : ""}`;
    })
    .replace(EMAIL, "[redacted-email]")
    .replace(FORMATTED_MONEY, "[redacted-number]")
    .replace(GROUPED_NUMBER, "[redacted-number]")
    .replace(LONG_DIGITS, "[redacted-number]")
    .slice(0, 500);
}

/**
 * Deep-scrub a free-form value for logs/error extras. Sensitive keys
 * are redacted at any depth; strings are scrubbed; depth and breadth
 * are bounded so a log line cannot balloon.
 */
export function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (typeof value === "string") return scrubString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => scrubValue(item, depth + 1));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 20)
        .map(([key, entry]) => [
          scrubString(key),
          SENSITIVE_KEY.test(key) ? "[redacted]" : scrubValue(entry, depth + 1),
        ]),
    );
  }
  return undefined;
}

export interface ErrorReportInput {
  error: unknown;
  url?: string;
  method?: string;
  release?: string;
  environment?: string;
  extra?: Record<string, unknown>;
}

/**
 * Sentry-shaped event, built locally with no SDK. Request headers,
 * body, cookies, and user are structurally absent; the URL is
 * reduced to origin + route class; the message is scrubbed.
 */
export function buildErrorReport(input: ErrorReportInput) {
  const error =
    input.error instanceof Error ? input.error : new Error(String(input.error));
  let requestUrl: string | undefined;
  if (input.url) {
    try {
      const parsed = new URL(input.url, "https://culdei.invalid");
      requestUrl = `${parsed.origin}/[route:${routeClass(parsed.pathname)}]`;
    } catch {
      requestUrl = undefined;
    }
  }
  return {
    platform: "javascript",
    level: "error",
    timestamp: new Date().toISOString(),
    ...(input.release ? { release: scrubString(input.release) } : {}),
    environment: ["production", "preview", "development", "test"].includes(
      input.environment ?? "",
    )
      ? (input.environment as string)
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
    ...(requestUrl
      ? {
          request: {
            url: requestUrl,
            ...(input.method
              ? { method: scrubString(input.method).slice(0, 10) }
              : {}),
          },
        }
      : {}),
    tags: { route: input.url ? routeClass(input.url) : "other" },
    ...(input.extra ? { extra: scrubValue(input.extra) } : {}),
  };
}

export interface SentryConfig {
  dsn?: string;
  /** 0..1; errors only, no tracing/performance sampling. */
  sampleRate?: number;
  release?: string;
  environment?: string;
}

/** Parse a DSN without ever returning it for logging. */
export function sentryEnabled(config: SentryConfig): boolean {
  if (!config.dsn) return false;
  try {
    const parsed = new URL(config.dsn);
    return (
      parsed.protocol === "https:" &&
      parsed.username.length > 0 &&
      /^\/\d+$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export type ErrorSender = (report: ReturnType<typeof buildErrorReport>) => void;

/**
 * Error reporter: disabled without a valid DSN. The sender is
 * injected so adopting the official SDK later (or a tiny envelope
 * POST) changes one call site, not the scrubbing contract.
 */
export function createErrorReporter(
  config: SentryConfig,
  send: ErrorSender,
  random: () => number = Math.random,
): (input: ErrorReportInput) => boolean {
  const enabled = sentryEnabled(config);
  const rate = Math.min(1, Math.max(0, config.sampleRate ?? 1));
  return (input) => {
    if (!enabled || random() >= rate) return false;
    try {
      send(
        buildErrorReport({
          release: config.release,
          environment: config.environment,
          ...input,
        }),
      );
      return true;
    } catch {
      return false;
    }
  };
}
