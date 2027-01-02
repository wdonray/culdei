import { CURRENT_RELEASE } from "#shared/releases";
import { CALCULATE_CACHE_CONTROL } from "../utils/api-contract";
import { applyApiHeaders } from "../utils/api-guard";

/**
 * Deployed version (#234). GET/HEAD only, never cached: the
 * refresh prompt compares this against the version baked into the
 * page, so a cached answer would hide a new deploy. Public facts
 * only: version and release date.
 */
export default defineEventHandler((event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);
  const method = getMethod(event);
  if (method !== "GET" && method !== "HEAD") {
    setResponseHeader(event, "allow", "GET, HEAD");
    setResponseStatus(event, 405, "Use GET for version.");
    return {
      error: true,
      statusCode: 405,
      statusMessage: "Use GET for version.",
      data: { code: "method-not-allowed" },
    };
  }
  const config = useRuntimeConfig(event);
  return {
    version: config.public.version || CURRENT_RELEASE.version,
    releaseDate: CURRENT_RELEASE.date,
  };
});
