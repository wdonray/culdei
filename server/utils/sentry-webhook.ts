/**
 * Sentry webhook -> GitHub issue (#236).
 *
 * Sentry (internal integration, issue + event_alert resources)
 * POSTs here with an HMAC-SHA256 signature over the raw body in
 * `sentry-hook-signature`. Verified events create exactly one
 * GitHub issue per Sentry issue: the dedupe marker is an HTML
 * comment carrying the Sentry issue id, searched across open and
 * closed issues before creating, so retries and repeat alerts
 * never duplicate. New issues get the `bug` label and the
 * MVP/V1 Answer milestone, never `ready`. Anything unverified,
 * unconfigured, or unrecognized creates nothing.
 * Runbook: docs/backend/sentry.md.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { scrubString } from "#shared/observability";

export const SENTRY_MILESTONE_TITLE = "MVP/V1 Answer";
export const MAX_WEBHOOK_BYTES = 256 * 1024;

export function verifySentrySignature(
  rawBody: string,
  signature: string | undefined,
  secret: string | undefined,
): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const given = Buffer.from(signature.trim().toLowerCase());
  const want = Buffer.from(expected);
  return given.length === want.length && timingSafeEqual(given, want);
}

export interface SentryIssueRef {
  /** Stable Sentry issue id; the dedupe fingerprint. */
  fingerprint: string;
  title: string;
  permalink: string | null;
  level: string;
}

/**
 * Extract the issue from an issue / event_alert webhook payload.
 * Returns null for actions that should not open a ticket
 * (resolved, assigned, ignored, ...) or malformed payloads.
 */
export function parseSentryWebhook(
  resource: string | undefined,
  payload: unknown,
): SentryIssueRef | null {
  if (typeof payload !== "object" || payload === null) return null;
  const root = payload as Record<string, unknown>;
  const action = typeof root.action === "string" ? root.action : "";
  const data =
    typeof root.data === "object" && root.data !== null
      ? (root.data as Record<string, unknown>)
      : {};
  const issue =
    typeof data.issue === "object" && data.issue !== null
      ? (data.issue as Record<string, unknown>)
      : null;
  const event =
    typeof data.event === "object" && data.event !== null
      ? (data.event as Record<string, unknown>)
      : null;

  const opening =
    (resource === "issue" && action === "created") ||
    (resource === "event_alert" && action === "triggered") ||
    // Issue alerts arrive without a resource header in some
    // integration shapes; a created issue is unambiguous.
    (!resource && action === "created" && issue !== null);
  if (!opening) return null;

  const id = issue?.id ?? event?.issue_id ?? event?.groupID;
  if (typeof id !== "string" && typeof id !== "number") return null;
  const fingerprint = String(id)
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 64);
  if (!fingerprint) return null;

  const rawTitle =
    (typeof issue?.title === "string" && issue.title) ||
    (typeof event?.title === "string" && event.title) ||
    "Untitled Sentry issue";
  const rawPermalink =
    typeof issue?.permalink === "string" ? issue.permalink : null;
  let permalink: string | null = null;
  if (rawPermalink) {
    try {
      const parsed = new URL(rawPermalink);
      if (
        parsed.protocol === "https:" &&
        (parsed.hostname === "sentry.io" ||
          parsed.hostname.endsWith(".sentry.io"))
      ) {
        permalink = `${parsed.origin}${parsed.pathname}`;
      }
    } catch {
      permalink = null;
    }
  }
  const level =
    typeof issue?.level === "string" &&
    ["fatal", "error", "warning", "info", "debug"].includes(issue.level)
      ? issue.level
      : "error";
  return {
    fingerprint,
    title: scrubString(rawTitle).slice(0, 180) || "Untitled Sentry issue",
    permalink,
    level,
  };
}

export function dedupeMarker(fingerprint: string): string {
  return `<!-- culdei-sentry-fingerprint:${fingerprint} -->`;
}

export interface GitHubIssueClient {
  /** Issue number already carrying the marker, open or closed. */
  findByMarker(marker: string): Promise<number | null>;
  /** Milestone number for the title, or null when absent. */
  milestoneNumber(title: string): Promise<number | null>;
  createIssue(input: {
    title: string;
    body: string;
    labels: string[];
    milestone: number | null;
  }): Promise<number>;
}

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
}

export async function handleSentryWebhook(input: {
  rawBody: string;
  signature?: string;
  resource?: string;
  secret?: string;
  github: GitHubIssueClient | null;
}): Promise<WebhookResult> {
  if (!input.secret || !input.github) {
    return { status: 503, body: { code: "not-configured" } };
  }
  if (Buffer.byteLength(input.rawBody) > MAX_WEBHOOK_BYTES) {
    return { status: 413, body: { code: "too-large" } };
  }
  if (!verifySentrySignature(input.rawBody, input.signature, input.secret)) {
    return { status: 401, body: { code: "bad-signature" } };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(input.rawBody);
  } catch {
    return { status: 400, body: { code: "bad-json" } };
  }
  const issue = parseSentryWebhook(input.resource, payload);
  if (!issue) return { status: 202, body: { code: "ignored" } };

  const marker = dedupeMarker(issue.fingerprint);
  const existing = await input.github.findByMarker(marker);
  if (existing !== null) {
    return { status: 200, body: { code: "deduped", issue: existing } };
  }
  const milestone = await input.github.milestoneNumber(SENTRY_MILESTONE_TITLE);
  const created = await input.github.createIssue({
    title: `[Sentry] ${issue.title}`,
    body: [
      `Sentry reported a new ${issue.level} in the culdei project.`,
      "",
      issue.permalink
        ? `Sentry issue: ${issue.permalink}`
        : "Sentry issue: see the culdei project in Sentry.",
      "",
      "Opened automatically by the Sentry webhook (#236). Reports are scrubbed: no budget, cash, place entry, or personal data. Close this ticket when the Sentry issue is resolved; repeat alerts for the same Sentry issue dedupe to this ticket.",
      "",
      marker,
    ].join("\n"),
    labels: ["bug", "mvp", "platform"],
    milestone,
  });
  return { status: 201, body: { code: "created", issue: created } };
}

/** Real GitHub client; token and repo come from env, never the repo. */
export function createGitHubIssueClient(
  token: string,
  repo: string,
  fetchFn: typeof fetch = fetch,
): GitHubIssueClient {
  const base = `https://api.github.com/repos/${repo}`;
  const headers = {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "content-type": "application/json",
    "x-github-api-version": "2022-11-28",
  };
  async function json(url: string, init?: RequestInit): Promise<unknown> {
    const response = await fetchFn(url, { ...init, headers });
    if (!response.ok) {
      throw new Error(`GitHub API ${response.status}`);
    }
    return response.json();
  }
  return {
    async findByMarker(marker) {
      const query = encodeURIComponent(`repo:${repo} in:body "${marker}"`);
      const data = (await json(
        `https://api.github.com/search/issues?q=${query}&per_page=1`,
      )) as { items?: { number?: unknown }[] };
      const number = data.items?.[0]?.number;
      return typeof number === "number" ? number : null;
    },
    async milestoneNumber(title) {
      const data = (await json(
        `${base}/milestones?state=open&per_page=100`,
      )) as {
        title?: unknown;
        number?: unknown;
      }[];
      const match = data.find((entry) => entry.title === title);
      return typeof match?.number === "number" ? match.number : null;
    },
    async createIssue(issueInput) {
      const data = (await json(`${base}/issues`, {
        method: "POST",
        body: JSON.stringify({
          title: issueInput.title,
          body: issueInput.body,
          labels: issueInput.labels,
          ...(issueInput.milestone !== null
            ? { milestone: issueInput.milestone }
            : {}),
        }),
      })) as { number?: unknown };
      if (typeof data.number !== "number") {
        throw new Error("GitHub API returned no issue number");
      }
      return data.number;
    },
  };
}
