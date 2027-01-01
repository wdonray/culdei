import { isCalculateRequest } from "#shared/contracts";
import { calculatePlace } from "../utils/calculation";
import { findPlace } from "../utils/places";

export default defineEventHandler(async (event) => {
  // Private numbers travel in the request body: never cache any
  // response from this route. Errors return instead of throwing
  // because Nitro's error handler overwrites cache-control with
  // no-cache, which would let a shared cache store the response.
  setResponseHeader(event, "cache-control", "private, no-store");
  const body: unknown = await readBody(event);
  if (!isCalculateRequest(body)) {
    setResponseStatus(event, 400, "Check the numbers and try again.");
    return {
      error: true,
      statusCode: 400,
      statusMessage: "Check the numbers and try again.",
      data: { code: "invalid-request" },
    };
  }
  const place = findPlace(body.placeId);
  if (!place) {
    setResponseStatus(event, 404, "We do not cover that place yet.");
    return {
      error: true,
      statusCode: 404,
      statusMessage: "We do not cover that place yet.",
      data: { code: "place-not-covered" },
    };
  }
  return calculatePlace(place, body);
});
