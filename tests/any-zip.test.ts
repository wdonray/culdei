import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  placeLabel,
  resolutionFromSearch,
} from "../app/composables/homepageTool";
import {
  CuldeiRepository,
  InMemoryTransport,
  type DynamoItem,
  type QueryOptions,
} from "../server/utils/dynamo";
import {
  buildSeedItems,
  EVIDENCE_SNAPSHOT_ID,
} from "../server/utils/dynamo-seed";
import {
  InvalidCursorError,
  listCoveredPlaces,
  listStatePlaces,
  nearestRuntimePlace,
  resolvePlace,
  runtimeDataMode,
  searchRuntimePlaces,
  setRepositoryForTests,
} from "../server/utils/runtime-data";

/**
 * #123 any-ZIP coverage: measured ZCTA resolution, honest
 * fallback labels, scaling guards, and the #132 favicon.
 */

const read = (name: string) =>
  JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));

class CountingTransport extends InMemoryTransport {
  calls: { kind: string; detail: string; rows: number }[] = [];
  override async query(
    pk: string,
    skPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    const rows = await super.query(pk, skPrefix, options);
    this.calls.push({
      kind: "query",
      detail: `${pk} ${skPrefix} limit=${options.limit ?? "none"}`,
      rows: rows.length,
    });
    return rows;
  }
  override async queryIndex(
    indexName: string,
    indexPk: string,
    indexSkPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    const rows = await super.queryIndex(
      indexName,
      indexPk,
      indexSkPrefix,
      options,
    );
    this.calls.push({
      kind: "queryIndex",
      detail: `${indexName} ${indexPk} limit=${options.limit ?? "none"}`,
      rows: rows.length,
    });
    return rows;
  }
}

let seeded: Promise<{
  repo: CuldeiRepository;
  transport: CountingTransport;
}> | null = null;
function seededRepo() {
  seeded ??= (async () => {
    const transport = new CountingTransport();
    const repo = new CuldeiRepository(transport);
    const items = buildSeedItems({
      pool: read("pool-evidence.json"),
      launchEvidence: read("launch-evidence-snapshot.json"),
      launchSet: read("launch-set-proposal.json"),
      assumptions: read("assumptions-evidence.json"),
    });
    for (const item of items) await repo.putItem(item);
    await repo.publishSnapshot(EVIDENCE_SNAPSHOT_ID);
    transport.calls = [];
    return { repo, transport };
  })();
  return seeded;
}

afterEach(() => setRepositoryForTests(null));

describe("any-ZIP coverage (#123)", () => {
  it(
    "70506 offers Lafayette and Scott as an alphabetical choice",
    { timeout: 60_000 },
    async () => {
      const { repo } = await seededRepo();
      setRepositoryForTests(repo);
      const result = await searchRuntimePlaces("70506");
      expect(result.resolution).toBe("ambiguous");
      expect(result.total).toBe(2);
      expect(result.places.map((place) => place.name)).toEqual([
        "Lafayette",
        "Scott",
      ]);
      expect(result.places[0]?.modeledPriceCents).toBe(25_491_830);
      expect(result.attribution).toContain("not USPS ZIPs");
      expect(result.attribution).toContain(
        "not endorsed or certified by the Census Bureau",
      );
      // Client decision: ambiguous, every match, no preselect.
      const decision = resolutionFromSearch("70506", result);
      expect(decision.kind).toBe("ambiguous");
      if (decision.kind === "ambiguous") {
        expect(decision.matches.map((place) => place.name)).toEqual([
          "Lafayette",
          "Scott",
        ]);
      }
      // Lafayette calculates as a pool place.
      const resolved = await resolvePlace(result.places[0]!.id);
      expect(resolved?.place.modeledPriceCents).toBe(25_491_830);
      expect(resolved?.nearbyPool.length).toBeGreaterThan(0);
    },
  );

  it("single ZIP resolves one explicitly named place", async () => {
    const { repo } = await seededRepo();
    setRepositoryForTests(repo);
    const result = await searchRuntimePlaces("07419");
    expect(result.resolution).toBe("single");
    expect(result.places.map((place) => place.id)).toEqual(["hamburg-nj"]);
    expect(resolutionFromSearch("07419", result).kind).toBe("resolved");
  });

  it("county and state fallbacks are labeled under their own names", async () => {
    const { repo } = await seededRepo();
    setRepositoryForTests(repo);
    const county = await searchRuntimePlaces("01005");
    expect(county.resolution).toBe("partial");
    expect(county.places).toHaveLength(1);
    expect(county.places[0]?.geography).toBe("county");
    expect(placeLabel(county.places[0]!)).toBe(
      "Worcester County, MA (county estimate)",
    );
    const countyResolved = await resolvePlace(county.places[0]!.id);
    expect(countyResolved?.place.geography).toBe("county");
    expect(countyResolved?.nearbyPool).toEqual([]);

    const state = await searchRuntimePlaces("02554");
    expect(state.resolution).toBe("partial");
    expect(state.places[0]?.geography).toBe("state");
    expect(placeLabel(state.places[0]!)).toBe("Massachusetts (state estimate)");
  });

  it("uncovered ZIPs stay honest, including no-ZCTA ZIPs", async () => {
    const { repo } = await seededRepo();
    setRepositoryForTests(repo);
    for (const zip of ["00601", "99999"]) {
      const result = await searchRuntimePlaces(zip);
      expect(result.resolution).toBe("uncovered");
      expect(result.places).toEqual([]);
      expect(result.total).toBe(0);
      expect(result.attribution).toContain("ZCTA");
    }
  });

  it("measured coverage counts are pinned in the summary", async () => {
    const { repo } = await seededRepo();
    setRepositoryForTests(repo);
    const covered = await listCoveredPlaces();
    expect(covered.totalPlaces).toBe(7_579);
    const pool = read("pool-evidence.json");
    expect(pool.coverage).toMatchObject({
      zctaTotal: 33_791,
      single: 8_755,
      choice: 4_063,
      county: 17_671,
      state: 2_373,
      uncovered: 929,
    });
  });

  it("state browse pages at 50 with a cursor", async () => {
    const { repo } = await seededRepo();
    setRepositoryForTests(repo);
    const first = await listStatePlaces("LA");
    expect(first.places).toHaveLength(50);
    expect(first.total).toBeGreaterThan(50);
    expect(first.nextCursor).not.toBeNull();
    const second = await listStatePlaces("LA", first.nextCursor!);
    expect(second.places.length).toBeGreaterThan(0);
    const firstIds = new Set(first.places.map((place) => place.id));
    expect(second.places.some((place) => firstIds.has(place.id))).toBe(false);
    const names = first.places.map((place) => place.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("invalid, tampered, and cross-state cursors error, never restart", async () => {
    const { repo } = await seededRepo();
    setRepositoryForTests(repo);
    await expect(
      listStatePlaces("LA", "not-a-cursor!!"),
    ).rejects.toBeInstanceOf(InvalidCursorError);
    await expect(
      listStatePlaces("LA", Buffer.from("{}").toString("base64url")),
    ).rejects.toBeInstanceOf(InvalidCursorError);
    const first = await listStatePlaces("LA");
    // Replay an LA cursor against NJ: bound to state, must fail.
    await expect(
      listStatePlaces("NJ", first.nextCursor!),
    ).rejects.toBeInstanceOf(InvalidCursorError);
    // Tamper with the snapshot binding.
    const decoded = JSON.parse(
      Buffer.from(first.nextCursor!, "base64url").toString("utf8"),
    ) as Record<string, string>;
    decoded.pk = "SNAPSHOT#evidence-2027-01-01-v2";
    const tampered = Buffer.from(JSON.stringify(decoded)).toString("base64url");
    await expect(listStatePlaces("LA", tampered)).rejects.toBeInstanceOf(
      InvalidCursorError,
    );
    // Extra fields are rejected, not ignored.
    const extra = Buffer.from(
      JSON.stringify({
        ...decoded,
        pk: `SNAPSHOT#${EVIDENCE_SNAPSHOT_ID}`,
        x: 1,
      }),
    ).toString("base64url");
    await expect(listStatePlaces("LA", extra)).rejects.toBeInstanceOf(
      InvalidCursorError,
    );
    setRepositoryForTests(null);
    await expect(
      listStatePlaces("NJ", first.nextCursor!),
    ).rejects.toBeInstanceOf(InvalidCursorError);
  });

  it("search, covered, and nearest never full-scan the pool", async () => {
    const { repo, transport } = await seededRepo();
    setRepositoryForTests(repo);
    transport.calls = [];
    await searchRuntimePlaces("Lafayette");
    await searchRuntimePlaces("Lafayette, LA");
    await searchRuntimePlaces("70506");
    await listCoveredPlaces();
    await listStatePlaces("LA");
    await nearestRuntimePlace(41.15, -74.57);
    for (const call of transport.calls) {
      // No unbounded partition scan of places, ever.
      expect(call.detail).not.toContain("PLACE# limit=none");
      expect(call.rows).toBeLessThan(600);
    }
    expect(transport.calls.length).toBeGreaterThan(0);
  });

  it("nearest, mode, and state search read bounded indexes", async () => {
    const { repo } = await seededRepo();
    setRepositoryForTests(repo);
    expect(await runtimeDataMode()).toBe("real");
    const nearest = await nearestRuntimePlace(41.15, -74.57);
    expect(nearest?.id).toBe("hamburg-nj");
    expect(await nearestRuntimePlace(0, -150)).toBeNull();
    const la = await searchRuntimePlaces("LA");
    expect(la.total).toBe(95);
    expect(la.places.length).toBeLessThan(la.total);
    const cityState = await searchRuntimePlaces("Lafayette, LA");
    expect(cityState.places[0]?.id).toBe("lafayette-la");
    expect(cityState.resolution).toBe("single");
  });

  it("sample fallback stays six places with no national claim", async () => {
    setRepositoryForTests(null);
    const covered = await listCoveredPlaces();
    expect(covered.dataMode).toBe("sample");
    expect(covered.totalPlaces).toBe(6);
    const zip = await searchRuntimePlaces("70506");
    expect(zip.places).toEqual([]);
    expect(zip.attribution).toBeNull();
    expect(await runtimeDataMode()).toBe("sample-seed");
    const nj = await listStatePlaces("NJ");
    expect(nj.dataMode).toBe("sample");
    expect(nj.places.map((place) => place.id)).toContain("hamburg-nj");
    expect(nj.nextCursor).toBeNull();
  });
});

describe("favicon (#132)", () => {
  it("ships svg, ico, png sizes, apple-touch, and manifest", () => {
    for (const file of [
      "favicon.svg",
      "favicon.ico",
      "favicon-16x16.png",
      "favicon-32x32.png",
      "favicon-48x48.png",
      "apple-touch-icon.png",
      "icon-192.png",
      "icon-512.png",
      "site.webmanifest",
    ]) {
      expect(existsSync(join(process.cwd(), "public", file)), file).toBe(true);
    }
    const svg = readFileSync(
      join(process.cwd(), "public", "favicon.svg"),
      "utf8",
    );
    // Logo 2C geometry: open arc plus clay dot.
    expect(svg).toContain("M52 14 A24 24 0 1 0 52 50");
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), "public", "site.webmanifest"), "utf8"),
    );
    expect(manifest.name).toBe("Culdei");
    expect(manifest.icons).toHaveLength(2);
    const config = readFileSync(join(process.cwd(), "nuxt.config.ts"), "utf8");
    for (const href of [
      "/favicon.svg",
      "/favicon.ico",
      "/apple-touch-icon.png",
      "/site.webmanifest",
    ]) {
      expect(config).toContain(href);
    }
  });
});
