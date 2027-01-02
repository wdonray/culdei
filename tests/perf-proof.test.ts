import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs proof script, no type declarations
import { judgeRoute, ROUTES } from "../scripts/perf-proof.mjs";

describe("perf-proof budgets (#139)", () => {
  it("covers home, places, health, ZIP search, and state browse", () => {
    const paths = ROUTES.map((route: { path: string }) => route.path);
    expect(paths).toContain("/");
    expect(paths).toContain("/api/health");
    expect(paths.some((path: string) => path.includes("70506"))).toBe(true);
    expect(paths.some((path: string) => path.includes("state=LA"))).toBe(true);
  });

  it("judges the faster run and flags budget and status failures", () => {
    const route = { path: "/", maxMs: 100, maxBytes: 1000 };
    expect(
      judgeRoute(route, [
        { status: 200, ms: 500, bytes: 10 },
        { status: 200, ms: 50, bytes: 10 },
      ]).problems,
    ).toEqual([]);
    expect(
      judgeRoute(route, [{ status: 200, ms: 500, bytes: 10 }]).problems,
    ).toHaveLength(1);
    expect(
      judgeRoute(route, [{ status: 500, ms: 50, bytes: 5000 }]).problems,
    ).toHaveLength(2);
  });
});
