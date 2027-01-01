import { CALCULATE_CACHE_CONTROL } from "../utils/api-contract";
import { applyApiHeaders } from "../utils/api-guard";
import { buildHealth, resolveRequestId } from "../utils/observability";
import { runtimeDataMode } from "../utils/runtime-data";

/**
 * Liveness probe (#129). GET/HEAD only, never cached, security
 * headers like the rest of the API, request id echoed for log
 * correlation. Reports the active data mode truthfully: real only
 * when a fresh published Dynamo snapshot resolves.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);
  setResponseHeader(
    event,
    "x-request-id",
    resolveRequestId(getRequestHeader(event, "x-request-id")),
  );
  const method = getMethod(event);
  if (method !== "GET" && method !== "HEAD") {
    setResponseHeader(event, "allow", "GET, HEAD");
    setResponseStatus(event, 405, "Use GET for health.");
    return {
      error: true,
      statusCode: 405,
      statusMessage: "Use GET for health.",
      data: { code: "method-not-allowed" },
    };
  }
  const config = useRuntimeConfig(event);
  return buildHealth({
    release: config.release || undefined,
    sampleData: (await runtimeDataMode()) !== "real",
  });
});
