import { isCalculateRequest } from "#shared/contracts";
import { calculatePlace } from "../utils/calculation";
import { findPlace } from "../utils/places";

export default defineEventHandler(async (event) => {
  const body: unknown = await readBody(event);
  if (!isCalculateRequest(body)) {
    throw createError({
      statusCode: 400,
      statusMessage: "Check the numbers and try again.",
      data: { code: "invalid-request" },
    });
  }
  const place = findPlace(body.placeId);
  if (!place) {
    throw createError({
      statusCode: 404,
      statusMessage: "We do not cover that place yet.",
      data: { code: "place-not-covered" },
    });
  }
  setResponseHeader(event, "cache-control", "private, no-store");
  return calculatePlace(place, body);
});
