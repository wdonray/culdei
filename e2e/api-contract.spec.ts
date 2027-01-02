import { expect, test } from "@playwright/test";

/**
 * HTTP contract for the Nitro API (#127): privacy, cache, errors,
 * bounds, and method handling against the built server.
 */
const VALID = {
  placeId: "hamburg-nj",
  monthlyBudgetCents: 350_000,
  cashCents: 5_000_000,
  rateBps: 721,
  utilitiesCents: 28_500,
  hoaCents: null,
};
const SENTINEL = "987654321";

test("calculate success is private, uncached, and idempotent", async ({
  request,
}) => {
  const first = await request.post("/api/calculate", { data: VALID });
  expect(first.status()).toBe(200);
  const headers = first.headers();
  expect(headers["cache-control"]).toBe("private, no-store");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["access-control-allow-origin"]).toBeUndefined();
  expect(Number(headers["ratelimit-limit"])).toBeGreaterThan(0);
  expect(headers["ratelimit-remaining"]).toBeDefined();

  const body = await first.json();
  expect(body.owningMonthlyCents).toBe(372_746);
  expect(body.lenderMonthlyCents).toBe(327_371);
  expect(body.minimumCashCents).toBe(3_510_830);

  const second = await request.post("/api/calculate", { data: VALID });
  expect(await second.json()).toEqual(body);
});

test("calculate errors are private and never echo money values", async ({
  request,
}) => {
  const invalid = await request.post("/api/calculate", {
    data: { ...VALID, monthlyBudgetCents: Number(SENTINEL) },
  });
  expect(invalid.status()).toBe(400);
  expect(invalid.headers()["cache-control"]).toBe("private, no-store");
  const invalidBody = await invalid.text();
  expect(invalidBody).not.toContain(SENTINEL);
  expect(JSON.parse(invalidBody)).toEqual({
    error: true,
    statusCode: 400,
    statusMessage: "Check the numbers and try again.",
    data: { code: "invalid-request" },
  });

  const unknown = await request.post("/api/calculate", {
    data: { ...VALID, placeId: "sentinel-place-xyz" },
  });
  expect(unknown.status()).toBe(404);
  expect(unknown.headers()["cache-control"]).toBe("private, no-store");
  const unknownBody = await unknown.text();
  expect(unknownBody).not.toContain("sentinel-place-xyz");
  expect(JSON.parse(unknownBody).data.code).toBe("place-not-covered");
});

test("calculate rejects malformed, oversized, and non-JSON bodies", async ({
  request,
}) => {
  const malformed = await request.post("/api/calculate", {
    headers: { "content-type": "application/json" },
    data: Buffer.from(`{"monthlyBudgetCents":${SENTINEL}`),
  });
  expect(malformed.status()).toBe(400);
  expect(malformed.headers()["cache-control"]).toBe("private, no-store");
  const malformedBody = await malformed.text();
  expect(malformedBody).not.toContain(SENTINEL);
  expect(JSON.parse(malformedBody).data.code).toBe("invalid-json");

  const oversized = await request.post("/api/calculate", {
    headers: { "content-type": "application/json" },
    data: Buffer.from(JSON.stringify({ ...VALID, placeId: "a".repeat(3_000) })),
  });
  expect(oversized.status()).toBe(413);
  expect(oversized.headers()["cache-control"]).toBe("private, no-store");
  expect((await oversized.json()).data.code).toBe("payload-too-large");

  const wrongType = await request.post("/api/calculate", {
    headers: { "content-type": "text/plain" },
    data: JSON.stringify(VALID),
  });
  expect(wrongType.status()).toBe(415);
  expect(wrongType.headers()["cache-control"]).toBe("private, no-store");
  expect((await wrongType.json()).data.code).toBe("unsupported-media-type");
});

test("calculate wrong method and CORS preflight get no grant", async ({
  request,
}) => {
  const get = await request.get("/api/calculate");
  expect(get.status()).toBe(405);
  expect(get.headers()["allow"]).toBe("POST");
  expect(get.headers()["cache-control"]).toBe("private, no-store");

  const preflight = await request.fetch("/api/calculate", {
    method: "OPTIONS",
    headers: {
      origin: "https://example.com",
      "access-control-request-method": "POST",
    },
  });
  expect(preflight.status()).toBe(405);
  expect(preflight.headers()["access-control-allow-origin"]).toBeUndefined();
  expect(preflight.headers()["cache-control"]).toBe("private, no-store");
});

test("sample places search is private with a revalidating ETag", async ({
  request,
}) => {
  const search = await request.get("/api/places?q=hamburg");
  expect(search.status()).toBe(200);
  // E2E runs sample mode: sample coverage is never public-cached.
  // All-real results use PLACES_CACHE_CONTROL (unit-pinned).
  expect(search.headers()["cache-control"]).toBe("private, no-store");
  expect(search.headers()["x-content-type-options"]).toBe("nosniff");
  const etag = search.headers()["etag"];
  expect(etag).toBeTruthy();
  const body = await search.json();
  expect(body.places).toHaveLength(1);
  expect(Object.keys(body.places[0]).sort()).toEqual([
    "dataMode",
    "id",
    "modeledPriceCents",
    "name",
    "priceRangeHighCents",
    "priceRangeLowCents",
    "qualityLabel",
    "sourceDate",
    "sourceLabel",
    "state",
    "zip",
  ]);
  expect(Number.isInteger(body.places[0].modeledPriceCents)).toBe(true);

  const revalidated = await request.get("/api/places?q=hamburg", {
    headers: { "if-none-match": etag },
  });
  expect(revalidated.status()).toBe(304);
  expect(revalidated.headers()["cache-control"]).toBe("private, no-store");

  const head = await request.head("/api/places?q=hamburg");
  expect(head.status()).toBe(200);
  expect(head.headers()["cache-control"]).toBe("private, no-store");
});

test("places errors are never public-cached", async ({ request }) => {
  const tooLong = await request.get(`/api/places?q=${"a".repeat(81)}`);
  expect(tooLong.status()).toBe(400);
  expect(tooLong.headers()["cache-control"]).toBe("private, no-store");
  expect((await tooLong.json()).data.code).toBe("invalid-query");

  const repeated = await request.get("/api/places?q=a&q=b");
  expect(repeated.status()).toBe(400);
  expect(repeated.headers()["cache-control"]).toBe("private, no-store");

  const post = await request.post("/api/places?q=hamburg", { data: {} });
  expect(post.status()).toBe(405);
  expect(post.headers()["allow"]).toBe("GET, HEAD");
  expect(post.headers()["cache-control"]).toBe("private, no-store");
});

test("health is liveness only, uncached, with request id (#129)", async ({
  request,
}) => {
  const response = await request.get("/api/health", {
    headers: { "x-request-id": "e2e-health-1234" },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(response.headers()["x-request-id"]).toBe("e2e-health-1234");
  const body = await response.json();
  expect(body.status).toBe("ok");
  expect(body.dataMode).toBe("sample-seed");
  expect(body.checks).toEqual({ app: "ok" });
  const wrong = await request.post("/api/health", { data: {} });
  expect(wrong.status()).toBe(405);
  expect(wrong.headers()["allow"]).toBe("GET, HEAD");
});

test("analytics intake counts allowlisted events, drops opt-outs (#129)", async ({
  request,
}) => {
  const ok = await request.post("/api/analytics", {
    data: { event: "page_view", props: { route: "home" } },
  });
  expect(ok.status()).toBe(204);
  expect(ok.headers()["cache-control"]).toBe("private, no-store");
  const optOut = await request.post("/api/analytics", {
    data: { event: "page_view", props: { route: "home" } },
    headers: { "sec-gpc": "1" },
  });
  expect(optOut.status()).toBe(204);
  const invalid = await request.post("/api/analytics", {
    data: { event: "free_form", props: { route: "home" } },
  });
  expect(invalid.status()).toBe(400);
  const oversized = await request.post("/api/analytics", {
    data: {
      event: "page_view",
      props: { route: "home" },
      pad: "x".repeat(2_000),
    },
  });
  expect(oversized.status()).toBe(413);
  const wrong = await request.get("/api/analytics");
  expect(wrong.status()).toBe(405);
  expect(wrong.headers()["allow"]).toBe("POST");
});

test("error intake accepts scrubbed reports, drops opt-outs (#129)", async ({
  request,
}) => {
  const ok = await request.post("/api/errors", {
    data: { type: "TypeError", message: "boom", route: "home" },
  });
  expect(ok.status()).toBe(204);
  expect(ok.headers()["cache-control"]).toBe("private, no-store");
  const optOut = await request.post("/api/errors", {
    data: { type: "TypeError", message: "boom", route: "home" },
    headers: { dnt: "1" },
  });
  expect(optOut.status()).toBe(204);
  const invalid = await request.post("/api/errors", { data: { type: "x" } });
  expect(invalid.status()).toBe(400);
  const wrong = await request.get("/api/errors");
  expect(wrong.status()).toBe(405);
  expect(wrong.headers()["allow"]).toBe("POST");
});

test("price tier scenario is accepted, tier plus your price is not", async ({
  request,
}) => {
  // Sample mode has no quartiles: the tier request succeeds and
  // honestly reports the typical basis instead of guessing.
  const tier = await request.post("/api/calculate", {
    data: { ...VALID, priceTier: "lower" },
  });
  expect(tier.status()).toBe(200);
  const tierBody = await tier.json();
  expect(tierBody.priceTier).toBe("typical");
  expect(tierBody.owningMonthlyCents).toBe(372_746);

  const both = await request.post("/api/calculate", {
    data: { ...VALID, priceTier: "lower", priceCents: 40_000_000 },
  });
  expect(both.status()).toBe(400);
});
