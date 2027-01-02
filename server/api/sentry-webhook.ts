import { CALCULATE_CACHE_CONTROL } from "../utils/api-contract";
import { applyApiHeaders } from "../utils/api-guard";
import {
  createGitHubIssueClient,
  handleSentryWebhook,
} from "../utils/sentry-webhook";

/**
 * Sentry webhook receiver (#236): signature-verified, deduped
 * GitHub issue creation. Unconfigured (no secret/token in env)
 * answers 503 and creates nothing. Runbook: docs/backend/sentry.md.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);
  if (getMethod(event) !== "POST") {
    setResponseHeader(event, "allow", "POST");
    setResponseStatus(event, 405, "Use POST for the Sentry webhook.");
    return {
      error: true,
      statusCode: 405,
      statusMessage: "Use POST for the Sentry webhook.",
      data: { code: "method-not-allowed" },
    };
  }
  const config = useRuntimeConfig(event);
  const rawBody = (await readRawBody(event, "utf8")) ?? "";
  try {
    const result = await handleSentryWebhook({
      rawBody,
      signature: getRequestHeader(event, "sentry-hook-signature"),
      resource: getRequestHeader(event, "sentry-hook-resource"),
      secret: config.sentryWebhookSecret || undefined,
      github: config.githubToken
        ? createGitHubIssueClient(config.githubToken, config.githubRepo)
        : null,
    });
    setResponseStatus(event, result.status);
    return result.body;
  } catch {
    // GitHub outage etc: 502 lets Sentry retry; dedupe makes the
    // retry safe. No internals in the response.
    setResponseStatus(event, 502);
    return { code: "github-unavailable" };
  }
});
