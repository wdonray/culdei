import { buildAnalyticsSummary } from "#shared/analytics-summary";
import { applyApiHeaders } from "../utils/api-guard";
import { readAnalyticsSummary } from "../utils/runtime-data";

/**
 * Public aggregate analytics (#233). Totals are counted from the
 * same-origin day-partition event items (#129) and cached. When
 * storage or the IAM read grant is unavailable, the response is
 * honestly unavailable with no counts, never fake zeros.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, "public, max-age=300, stale-while-revalidate=3600");
  const method = getMethod(event);
  if (method !== "GET" && method !== "HEAD") {
    setResponseHeader(event, "allow", "GET, HEAD");
    setResponseStatus(event, 405, "Use GET for analytics.");
    return {
      error: true,
      statusCode: 405,
      statusMessage: "Use GET for analytics.",
      data: { code: "method-not-allowed" },
    };
  }
  try {
    return await readAnalyticsSummary();
  } catch {
    return buildAnalyticsSummary(null);
  }
});
