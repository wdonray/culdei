import {
  MAX_CORRECTION_BODY_BYTES,
  parseCorrectionReport,
} from "#shared/trust-contracts";
import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  isJsonContentType,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import {
  correctionsStorageAvailable,
  resolvePlace,
  storeCorrectionReport,
} from "../utils/runtime-data";

/**
 * Corrections intake (#130). Contract: place, category, field, and a
 * short message. No name, email, account, budget, or cash is
 * accepted (see shared/trust-contracts.ts). Reports store as
 * CORRECTION#<placeId> Dynamo items with a 180-day TTL and status
 * "new" for moderation; no email is sent.
 *
 * Intake opened Jan 2, 2027 (#130) after DynamoDB provisioning
 * (#141). It still refuses before reading the body whenever
 * storage is unconfigured or the kill switch is off, so Culdei
 * never collects a report it cannot store.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);

  if (getMethod(event) !== "POST") {
    setResponseHeader(event, "allow", "POST");
    setResponseStatus(event, 405, "Use POST to report a correction.");
    return apiError(
      405,
      "method-not-allowed",
      "Use POST to report a correction.",
    );
  }

  if (!consumeRateLimit(event, "corrections").allowed) {
    setResponseStatus(event, 429, "Too many reports. Wait and retry.");
    return apiError(429, "rate-limited", "Too many reports. Wait and retry.");
  }

  const config = useRuntimeConfig(event);
  if (!config.correctionsIntakeEnabled || !correctionsStorageAvailable()) {
    setResponseStatus(event, 503, "Corrections intake is not open yet.");
    return apiError(
      503,
      "corrections-not-open",
      "Corrections intake is not open yet. Nothing was stored.",
    );
  }

  if (!isJsonContentType(getRequestHeader(event, "content-type"))) {
    setResponseStatus(event, 415, "Send the report as JSON.");
    return apiError(415, "unsupported-media-type", "Send the report as JSON.");
  }

  const contentLength = Number(getRequestHeader(event, "content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_CORRECTION_BODY_BYTES
  ) {
    setResponseStatus(event, 413, "That report is too large.");
    return apiError(413, "payload-too-large", "That report is too large.");
  }

  let raw: string | undefined;
  try {
    raw = await readRawBody(event, "utf8");
  } catch {
    raw = undefined;
  }
  // The header can lie or be absent (chunked); bound actual bytes.
  if (
    raw !== undefined &&
    new TextEncoder().encode(raw).length > MAX_CORRECTION_BODY_BYTES
  ) {
    setResponseStatus(event, 413, "That report is too large.");
    return apiError(413, "payload-too-large", "That report is too large.");
  }
  let parsed: unknown;
  try {
    parsed = raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  const result = parseCorrectionReport(parsed);
  if (!result.ok) {
    setResponseStatus(event, 400, result.statusMessage);
    return apiError(400, result.code, result.statusMessage);
  }
  const resolved = await resolvePlace(result.report.placeId).catch(() => null);
  if (!resolved) {
    setResponseStatus(event, 404, "We do not cover that place yet.");
    return apiError(
      404,
      "place-not-covered",
      "We do not cover that place yet.",
    );
  }

  let stored = false;
  try {
    stored = await storeCorrectionReport(result.report);
  } catch {
    stored = false;
  }
  if (!stored) {
    setResponseStatus(event, 503, "The report could not be stored.");
    return apiError(
      503,
      "corrections-not-open",
      "The report could not be stored. Nothing was saved. Try again later.",
    );
  }
  setResponseStatus(event, 201, "Report received.");
  return { ok: true, status: "new" };
});
