import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_REQUEST } from "#shared/contracts";
import { GATED_PLACES, isIndexable } from "../app/data/site";
import { calculatePlace } from "../server/utils/calculation";
import { CuldeiRepository, InMemoryTransport } from "../server/utils/dynamo";
import {
  buildSeedItems,
  EVIDENCE_SNAPSHOT_ID,
} from "../server/utils/dynamo-seed";
import {
  resolvePlace,
  searchRuntimePlaces,
  setRepositoryForTests,
} from "../server/utils/runtime-data";
import { validateSeedItems } from "../scripts/export-seed";

const read = (name: string) =>
  JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));

let seededRepoPromise: Promise<CuldeiRepository> | null = null;
function seededRepository(): Promise<CuldeiRepository> {
  // Seed v3 is 52k items; build once per file, share read-only.
  seededRepoPromise ??= buildSeededRepository();
  return seededRepoPromise;
}
async function buildSeededRepository(): Promise<CuldeiRepository> {
  const repo = new CuldeiRepository(new InMemoryTransport());
  const items = buildSeedItems({
    pool: read("pool-evidence.json"),
    launchEvidence: read("launch-evidence-snapshot.json"),
    launchSet: read("launch-set-proposal.json"),
    assumptions: read("assumptions-evidence.json"),
  });
  for (const item of items) await repo.putItem(item);
  await repo.publishSnapshot(EVIDENCE_SNAPSHOT_ID);
  return repo;
}

afterEach(() => setRepositoryForTests(null));

// Golden pinned Jan 1, 2027 (#140): DEFAULT_REQUEST with only the
// place changed. Any data refresh that moves these numbers must
// update this table in the same PR, with the reason recorded.
// Jan 1, 2027 (#123): utilities basket extended pool-wide with
// place/county/state fallback; Fresno, Spokane, Sacramento, and
// New Orleans utilities moved to their fallback-level baskets.
// Owning, lender, cash, verdict, radius, and nearby are unchanged.
const PROPOSED_GOLDEN: Record<
  string,
  {
    owning: number;
    lender: number;
    minimumCash: number;
    utilities: number;
    verdict: string;
    radius: number;
    nearby: string[];
    farther: string[];
  }
> = {
  "colorado-springs-co": {
    owning: 418826,
    lender: 360842,
    minimumCash: 4152877,
    utilities: 35434,
    verdict: "over-budget",
    radius: 50,
    nearby: ["Pueblo", "Florence", "Cañon City", "Fountain"],
    farther: ["Federal Heights", "Sheridan", "Idaho Springs"],
  },
  "phoenix-az": {
    owning: 393918,
    lender: 337434,
    minimumCash: 4045885,
    utilities: 39098,
    verdict: "over-budget",
    radius: 25,
    nearby: ["Guadalupe", "Tolleson", "Youngtown", "El Mirage", "Glendale"],
    farther: ["Apache Junction", "Casa Grande", "Maricopa"],
  },
  "fresno-ca": {
    owning: 361648,
    lender: 310806,
    minimumCash: 3722072,
    utilities: 44590,
    verdict: "stretch",
    radius: 25,
    nearby: ["Parlier", "Selma", "Reedley", "Madera", "Sanger"],
    farther: ["Corcoran", "Firebaugh", "Farmersville"],
  },
  "omaha-ne": {
    owning: 251502,
    lender: 218093,
    minimumCash: 2702594,
    utilities: 38763,
    verdict: "fits-comfortably",
    radius: 25,
    nearby: [
      "Missouri Valley",
      "Carter Lake",
      "Council Bluffs",
      "Plattsmouth",
      "Glenwood",
    ],
    farther: ["Red Oak", "Shenandoah", "Tekamah"],
  },
  "tampa-fl": {
    owning: 439440,
    lender: 380873,
    minimumCash: 4236744,
    utilities: 37520,
    verdict: "over-budget",
    radius: 25,
    nearby: [
      "New Port Richey",
      "Largo",
      "Kenneth City",
      "Pinellas Park",
      "Plant City",
    ],
    farther: ["Bowling Green", "Fort Meade", "Zephyrhills"],
  },
  "spokane-wa": {
    owning: 344811,
    lender: 296484,
    minimumCash: 3570575,
    utilities: 40499,
    verdict: "fits-but-tight",
    radius: 50,
    nearby: [
      "St. Maries",
      "Chewelah",
      "Newport",
      "Airway Heights",
      "Deer Park",
    ],
    farther: ["Osburn", "Ritzville", "Colfax"],
  },
  "richmond-va": {
    owning: 355842,
    lender: 306347,
    minimumCash: 3650362,
    utilities: 38986,
    verdict: "stretch",
    radius: 25,
    nearby: ["Hopewell", "Petersburg", "Colonial Heights", "Ashland"],
    farther: ["Crewe", "Waverly", "West Point"],
  },
  "cleveland-oh": {
    owning: 89837,
    lender: 75268,
    minimumCash: 1462979,
    utilities: 37036,
    verdict: "fits-comfortably",
    radius: 50,
    nearby: ["East Cleveland", "Warren", "Canton"],
    farther: ["Youngstown", "Sharon", "Campbell"],
  },
  "indianapolis-in": {
    owning: 209618,
    lender: 178891,
    minimumCash: 2469613,
    utilities: 39176,
    verdict: "fits-comfortably",
    radius: 25,
    nearby: ["Beech Grove", "Ingalls", "Mooresville", "Lebanon", "Southport"],
    farther: ["Middletown", "Elwood", "New Castle"],
  },
  "sacramento-ca": {
    owning: 480017,
    lender: 415299,
    minimumCash: 4602426,
    utilities: 36445,
    verdict: "over-budget",
    radius: 25,
    nearby: ["Citrus Heights", "Rancho Cordova", "Galt"],
    farther: ["Marysville", "Wheatland", "Yuba City"],
  },
  "salt-lake-city-ut": {
    owning: 526024,
    lender: 453455,
    minimumCash: 5053423,
    utilities: 28503,
    verdict: "close-on-cash",
    radius: 10,
    nearby: [
      "Kearns metro township",
      "South Salt Lake",
      "West Valley City",
      "Taylorsville",
      "North Salt Lake",
    ],
    farther: ["Clearfield", "Magna metro township", "Midvale"],
  },
  "raleigh-nc": {
    owning: 420423,
    lender: 363126,
    minimumCash: 4130038,
    utilities: 34632,
    verdict: "over-budget",
    radius: 25,
    nearby: ["Butner", "Wilson's Mills", "Franklinton", "Angier", "Creedmoor"],
    farther: ["Henderson", "Spring Lake", "Roxboro"],
  },
  "orlando-fl": {
    owning: 400454,
    lender: 345723,
    minimumCash: 3993884,
    utilities: 35227,
    verdict: "over-budget",
    radius: 25,
    nearby: [
      "Altamonte Springs",
      "Kissimmee",
      "Casselberry",
      "Longwood",
      "St. Cloud",
    ],
    farther: ["Frostproof", "Leesburg", "Bartow"],
  },
  "atlanta-ga": {
    owning: 443682,
    lender: 384693,
    minimumCash: 4266106,
    utilities: 34746,
    verdict: "over-budget",
    radius: 10,
    nearby: ["East Point", "Mableton", "Hapeville", "College Park"],
    farther: ["Forest Park", "Riverdale", "Jonesboro"],
  },
  "milwaukee-wi": {
    owning: 190982,
    lender: 164297,
    minimumCash: 2255732,
    utilities: 44464,
    verdict: "fits-comfortably",
    radius: 50,
    nearby: ["Racine", "Sheboygan", "Horicon"],
    farther: ["Beloit", "North Fond du Lac", "Chilton"],
  },
  "kansas-city-mo": {
    owning: 239127,
    lender: 205476,
    minimumCash: 2676132,
    utilities: 39248,
    verdict: "fits-comfortably",
    radius: 10,
    nearby: ["North Kansas City", "Pleasant Valley", "Gladstone"],
    farther: ["Independence", "Kansas City", "Raytown"],
  },
  "albany-ny": {
    owning: 253017,
    lender: 219481,
    minimumCash: 2712212,
    utilities: 39773,
    verdict: "fits-comfortably",
    radius: 10,
    nearby: ["Watervliet", "Rensselaer", "Troy", "Cohoes"],
    farther: ["Waterford", "Schenectady", "Mechanicville"],
  },
  "charlotte-nc": {
    owning: 388261,
    lender: 333853,
    minimumCash: 3944975,
    utilities: 34329,
    verdict: "over-budget",
    radius: 25,
    nearby: ["Ranlo", "Dallas", "Stanley", "Kannapolis", "Gastonia"],
    farther: ["Great Falls", "Chester", "Gaffney"],
  },
  "boise-id": {
    owning: 461359,
    lender: 397808,
    minimumCash: 4500912,
    utilities: 29718,
    verdict: "over-budget",
    radius: 25,
    nearby: ["Emmett", "Caldwell", "Nampa", "Middleton", "Kuna"],
    farther: ["Nyssa", "Ontario", "Homedale"],
  },
  "charleston-sc": {
    owning: 546455,
    lender: 471446,
    minimumCash: 5214722,
    utilities: 38228,
    verdict: "close-on-cash",
    radius: 25,
    nearby: [
      "Ravenel",
      "Goose Creek",
      "North Charleston",
      "Summerville",
      "Hanahan",
    ],
    farther: ["Andrews", "Walterboro", "Moncks Corner"],
  },
  "st-louis-mo": {
    owning: 178080,
    lender: 151837,
    minimumCash: 2199577,
    utilities: 36962,
    verdict: "fits-comfortably",
    radius: 10,
    nearby: [
      "Cahokia Heights",
      "Madison",
      "Hanley Hills",
      "East St. Louis",
      "Northwoods",
    ],
    farther: ["Hartford", "South Roxana", "Roxana"],
  },
  "minneapolis-mn": {
    owning: 351118,
    lender: 304317,
    minimumCash: 3527117,
    utilities: 33023,
    verdict: "stretch",
    radius: 10,
    nearby: [
      "Brooklyn Center",
      "Columbia Heights",
      "Lauderdale",
      "Robbinsdale",
      "Crystal",
    ],
    farther: ["St. Paul Park", "South St. Paul", "Spring Lake Park"],
  },
  "syracuse-ny": {
    owning: 145040,
    lender: 123960,
    minimumCash: 1897406,
    utilities: 39829,
    verdict: "fits-comfortably",
    radius: 50,
    nearby: ["Clyde", "Sodus", "Fulton", "Waterloo", "Oswego"],
    farther: ["Elmira", "Little Falls", "Elmira Heights"],
  },
  "wilmington-de": {
    owning: 217568,
    lender: 185192,
    minimumCash: 2560539,
    utilities: 39984,
    verdict: "fits-comfortably",
    radius: 25,
    nearby: ["Chester", "Trainer", "Darby", "Eddystone", "Collingdale"],
    farther: ["Camden", "Reading", "Bridgeton"],
  },
  "nashville-tn": {
    owning: 394054,
    lender: 338554,
    minimumCash: 4006323,
    utilities: 34333,
    verdict: "over-budget",
    radius: 25,
    nearby: [
      "Springfield",
      "White Bluff",
      "Ashland City",
      "La Vergne",
      "Millersville",
    ],
    farther: ["Auburn", "Oak Grove", "Russellville"],
  },
  "austin-tx": {
    owning: 529886,
    lender: 463771,
    minimumCash: 4804783,
    utilities: 31581,
    verdict: "over-budget",
    radius: 25,
    nearby: ["Uhland", "Elgin", "Kyle", "Manor", "Hutto"],
    farther: ["Bartlett", "Luling", "Bertram"],
  },
  "columbus-oh": {
    owning: 250433,
    lender: 215201,
    minimumCash: 2774174,
    utilities: 35648,
    verdict: "fits-comfortably",
    radius: 25,
    nearby: [
      "Whitehall",
      "West Jefferson",
      "London",
      "South Bloomfield",
      "Obetz",
    ],
    farther: ["Sabina", "Crooksville", "Marion"],
  },
  "allentown-pa": {
    owning: 219145,
    lender: 188919,
    minimumCash: 2477023,
    utilities: 38949,
    verdict: "fits-comfortably",
    radius: 25,
    nearby: ["Bangor", "Palmerton", "Slatington", "Easton", "Pen Argyl"],
    farther: ["Mahanoy City", "Shenandoah", "Lansford"],
  },
  "scranton-pa": {
    owning: 159920,
    lender: 137363,
    minimumCash: 1994005,
    utilities: 44001,
    verdict: "fits-comfortably",
    radius: 10,
    nearby: ["Pittston", "Dupont", "Exeter"],
    farther: ["Plymouth", "Ashley", "Nanticoke"],
  },
  "new-orleans-la": {
    owning: 273240,
    lender: 236686,
    minimumCash: 2895356,
    utilities: 40444,
    verdict: "fits-comfortably",
    radius: 25,
    nearby: ["Westwego", "Jean Lafitte", "Slidell", "Kenner", "Pearl River"],
    farther: ["Lockport", "Picayune", "Ponchatoula"],
  },
  "newark-nj": {
    owning: 433847,
    lender: 378759,
    minimumCash: 4106423,
    utilities: 40689,
    verdict: "over-budget",
    radius: 25,
    nearby: ["Keansburg", "New Brunswick", "Dover", "South Bound Brook"],
    farther: ["Trenton", "Lakehurst", "Washington"],
  },
};

describe("golden integration (#140)", () => {
  it(
    "pins every proposed launch place end to end in real mode",
    { timeout: 60_000 },
    async () => {
      const launchSet = read("launch-set-proposal.json");
      const proposed = launchSet.ranking
        .filter(
          (entry: { disposition: string }) => entry.disposition === "proposed",
        )
        .map((entry: { placeId: string }) => entry.placeId);
      expect(proposed).toHaveLength(31);
      expect(Object.keys(PROPOSED_GOLDEN).sort()).toEqual([...proposed].sort());

      setRepositoryForTests(await seededRepository());
      for (const placeId of proposed) {
        const golden = PROPOSED_GOLDEN[placeId]!;
        const resolved = await resolvePlace(placeId);
        expect(resolved?.place.dataMode, placeId).toBe("real");
        const result = calculatePlace(
          resolved!.place,
          { ...DEFAULT_REQUEST, placeId },
          resolved!.nearbyPool,
          { nearbyRadiusMiles: resolved!.nearbyRadiusMiles },
        );
        expect(result.owningMonthlyCents, placeId).toBe(golden.owning);
        expect(result.lenderMonthlyCents, placeId).toBe(golden.lender);
        expect(result.minimumCashCents, placeId).toBe(golden.minimumCash);
        expect(result.utilitiesCents, placeId).toBe(golden.utilities);
        expect(result.verdictBand, placeId).toBe(golden.verdict);
        expect(result.nearbyRadiusMiles, placeId).toBe(golden.radius);
        expect(
          result.nearby.map((row) => row.place.name),
          placeId,
        ).toEqual(golden.nearby);
        expect(
          result.farther.map((row) => row.place.name),
          placeId,
        ).toEqual(golden.farther);
        expect(result.attribution, placeId).toHaveLength(2);
        const ids = [...result.nearby, ...result.farther].map(
          (row) => row.place.id,
        );
        expect(new Set(ids).size, placeId).toBe(ids.length);
        for (const row of [...result.nearby, ...result.farther]) {
          expect(row.monthlyDeltaCents, placeId).toBeLessThanOrEqual(-5_000);
          const driverSum =
            row.drivers.priceCents +
            row.drivers.taxCents +
            row.drivers.insuranceCents +
            row.drivers.pmiCents +
            row.drivers.maintenanceCents;
          expect(driverSum, placeId).toBe(row.monthlyDeltaCents);
        }
        for (const row of result.nearby)
          expect(row.distanceMiles, placeId).toBeLessThanOrEqual(golden.radius);
        for (const row of result.farther) {
          expect(row.distanceMiles, placeId).toBeGreaterThan(golden.radius);
          expect(row.distanceMiles, placeId).toBeLessThanOrEqual(
            result.fartherRadiusMiles!,
          );
        }
      }
    },
  );

  it("pins Hamburg nearby deltas in real and sample modes", async () => {
    setRepositoryForTests(await seededRepository());
    const real = await resolvePlace("hamburg-nj");
    const realResult = calculatePlace(
      real!.place,
      DEFAULT_REQUEST,
      real!.nearbyPool,
      {
        nearbyRadiusMiles: real!.nearbyRadiusMiles,
      },
    );
    expect(
      realResult.nearby.map((row) => [
        row.place.name,
        row.monthlyDeltaCents,
        row.distanceMiles,
      ]),
    ).toEqual([
      ["Matamoras", -90718, 16.4],
      ["Port Jervis", -58671, 17],
      ["Franklin", -14208, 2.9],
    ]);
    expect(
      realResult.farther.map((row) => [
        row.place.name,
        row.monthlyDeltaCents,
        row.distanceMiles,
      ]),
    ).toEqual([
      ["Bangor", -168568, 38.4],
      ["Honesdale", -166900, 45.9],
      ["Monticello", -151718, 35.3],
    ]);

    setRepositoryForTests(null);
    const sample = await resolvePlace("hamburg-nj");
    const sampleResult = calculatePlace(
      sample!.place,
      DEFAULT_REQUEST,
      sample!.nearbyPool,
    );
    expect(sampleResult.verdictBand).toBe("stretch");
    expect(sampleResult.nearbyRadiusMiles).toBe(50);
    expect(sampleResult.farther).toEqual([]);
    expect(
      sampleResult.nearby.map((row) => [
        row.place.id,
        row.monthlyDeltaCents,
        row.distanceMiles,
      ]),
    ).toEqual([
      ["allentown-pa", -142805, 48],
      ["matamoras-pa", -106497, 24],
      ["port-jervis-ny", -84647, 27],
      ["bethlehem-pa", -74871, 42],
      ["sussex-nj", -21388, 8],
    ]);
  });

  it("keeps live-snapshot coverage consistent and search honest", async () => {
    setRepositoryForTests(await seededRepository());
    // Pool places resolve from the live snapshot (#123); sample
    // seeds never mix in for a place the pool does not contain.
    expect((await resolvePlace("matamoras-pa"))?.place.dataMode).toBe("real");
    // Sussex, NJ is sample-only and outside the pool: live snapshot
    // is the coverage truth, so it does not resolve in real mode.
    expect(await resolvePlace("sussex-nj")).toBeNull();
    expect(await searchRuntimePlaces("")).toEqual({
      places: [],
      total: 0,
      resolution: "uncovered",
      attribution: null,
      freshness: {
        updatedAt: "2027-01-02",
        vintages: ["Census ACS 2020-2024", "FHFA through 2025"],
      },
    });
    // Bare name matches St. Louis, MI and MO exactly: ambiguous,
    // alphabetical, user chooses. City-state pins Missouri.
    const stLouis = await searchRuntimePlaces("St Louis");
    expect(stLouis.resolution).toBe("ambiguous");
    expect(stLouis.places.map((place) => place.id)).toEqual([
      "st-louis-mi",
      "st-louis-mo",
      "st-louis-park-mn",
    ]);
    const saintLouis = await searchRuntimePlaces("Saint Louis");
    expect(saintLouis.places.map((place) => place.id)).toEqual([
      "st-louis-mi",
      "st-louis-mo",
      "st-louis-park-mn",
    ]);
    expect((await searchRuntimePlaces("St. Louis, MO")).places[0]?.id).toBe(
      "st-louis-mo",
    );
  });

  it(
    "seed composition and eligibility match the launch gate",
    { timeout: 60_000 },
    () => {
      const items = buildSeedItems({
        pool: read("pool-evidence.json"),
        launchEvidence: read("launch-evidence-snapshot.json"),
        launchSet: read("launch-set-proposal.json"),
        assumptions: read("assumptions-evidence.json"),
      });
      expect(items).toHaveLength(52_404);
      expect(validateSeedItems(items)).toEqual([]);
      const byType = (type: string) =>
        items.filter((item) => item.itemType === type).length;
      expect(byType("snapshot-manifest")).toBe(24);
      expect(byType("place")).toBe(10_019);
      expect(byType("nearby")).toBe(7_579);
      expect(byType("zip-index")).toBe(33_791);
      expect(byType("coverage-summary")).toBe(1);
      expect(byType("name-index")).toBe(225);
      expect(byType("geo-index")).toBe(728);
      expect(byType("launch-membership")).toBe(31);
      expect(byType("assumption")).toBe(6);
    },
  );

  it("site registry cannot drift from launch-places.json", () => {
    const registry = read("launch-places.json");
    for (const gated of GATED_PLACES) {
      const stored = registry.places.find(
        (place: { id: string }) => place.id === gated.placeId,
      );
      // Hamburg is tool-only and may sit outside the candidate list;
      // anything present must agree on launch readiness.
      if (stored) expect(stored.launchReady).toBe(gated.launchReady);
      expect(gated.launchReady).toBe(false);
      expect(isIndexable(gated)).toBe(false);
    }
    expect(
      registry.places.every(
        (place: { launchReady: boolean }) => place.launchReady === false,
      ),
    ).toBe(true);
  });
});
