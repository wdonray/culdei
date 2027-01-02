import { describe, expect, it } from "vitest";
import {
  formatFreshnessDate,
  freshnessFromManifests,
  freshnessFromSource,
  freshnessLabel,
} from "../../shared/freshness";
import {
  createRedfinMedianParser,
  parseRedfinMedianCsv,
  redfinRegionKey,
  summarizeValidation,
  REDFIN_ATTRIBUTION,
  REDFIN_LEGAL_GATE,
} from "../../server/utils/validation";
import { seedSource } from "../../server/utils/dynamo-seed";

describe("data freshness label", () => {
  it("derives date and vintages from snapshot manifests, newest ACS wins", () => {
    const freshness = freshnessFromManifests([
      {
        sourceId: "census-acs",
        vintage: "ACS 2015-2019 5-year estimates, table B25077",
        retrievedAt: "2026-12-01",
      },
      {
        sourceId: "census-acs",
        vintage: "ACS 2020-2024 5-year estimates, table B25077",
        retrievedAt: "2027-01-01T16:58:46Z",
      },
      {
        sourceId: "fhfa-hpi-county",
        vintage:
          "FHFA annual county HPI; workbook last updated March 31, 2026; years through 2025",
        retrievedAt: "2027-01-01",
      },
    ]);
    expect(freshness).toEqual({
      updatedAt: "2027-01-01",
      vintages: ["Census ACS 2020-2024", "FHFA through 2025"],
    });
    expect(freshnessLabel(freshness, "real")).toBe(
      "Data updated January 1, 2027 · Census ACS 2020-2024 · FHFA through 2025",
    );
  });

  it("moves only when the manifest moves; never uses the clock", () => {
    const older = freshnessFromManifests([
      { vintage: "ACS 2020-2024", retrievedAt: "2027-01-01" },
    ]);
    const refreshed = freshnessFromManifests([
      { vintage: "ACS 2021-2025", retrievedAt: "2027-01-08" },
      { vintage: "FHFA years through 2026", retrievedAt: "2027-01-08" },
    ]);
    expect(freshnessLabel(older, "real")).toContain("January 1, 2027");
    expect(freshnessLabel(refreshed, "real")).toBe(
      "Data updated January 8, 2027 · Census ACS 2021-2025 · FHFA through 2026",
    );
  });

  it("sample data is never worded as an update", () => {
    const sample = freshnessFromSource(
      "Culdei sample seed, shown when real data is unavailable",
      "December 2026",
    );
    expect(freshnessLabel(sample, "sample")).toBe("Sample data, December 2026");
    expect(freshnessLabel(null, "real")).toBeNull();
    expect(formatFreshnessDate("2027-02-30")).toBeNull();
  });

  it("seed source label/date come from the pool manifest, fail closed", () => {
    const pool = {
      sources: [
        {
          vintage: "ACS 2020-2024 5-year estimates",
          retrievedAt: "2027-01-01",
        },
        { vintage: "FHFA county HPI through 2025", retrievedAt: "2027-01-01" },
      ],
    } as never;
    expect(seedSource(pool)).toEqual({
      sourceLabel:
        "ACS 2020-2024 5-year estimates and FHFA county HPI through 2025",
      sourceDate: "2027-01-01",
    });
    expect(() => seedSource({ sources: [] } as never)).toThrow(/blocked/);
  });
});

const REDFIN_HEADER =
  '"LAST UPDATED","FREQUENCY","PERIOD BEGIN","PERIOD END","REGION ID","REGION TYPE","REGION NAME","IS SEASONALLY ADJUSTED","HOMES SOLD","MEDIAN SALE PRICE NSA ($)"';
const REDFIN_CSV = [
  REDFIN_HEADER,
  '"2026-12-03","Rolling 3 Months","2026-09-01","2026-11-30",1,"City","Phoenix, AZ",false,1200,450000',
  '"2026-12-03","Rolling 3 Months","2026-09-01","2026-11-30",2,"City","Tiny, AZ",false,4,NA',
  '"2026-12-03","Monthly","2026-11-01","2026-11-30",3,"County","Maricopa County, AZ",true,900,NA',
  '"2026-12-03","Monthly","2026-11-01","2026-11-30",3,"County","Maricopa County, AZ",false,900,460000',
].join("\n");

describe("Redfin validation track (#131)", () => {
  it("parses aggregates only, drops adjusted rows, NA stays null", () => {
    const rows = parseRedfinMedianCsv(REDFIN_CSV);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      regionName: "Phoenix, AZ",
      homesSold: 1200,
      medianSalePriceCents: 45_000_000,
      periodEnd: "2026-11-30",
    });
    expect(rows[1]?.medianSalePriceCents).toBeNull();
    const parseLine = createRedfinMedianParser(REDFIN_HEADER);
    expect(parseLine(REDFIN_CSV.split("\n")[1] as string)?.regionName).toBe(
      "Phoenix, AZ",
    );
    expect(() => parseRedfinMedianCsv('"A","B"\n"1","2"')).toThrow(
      /missing required/,
    );
  });

  it("region keys match pool places and counties", () => {
    expect(redfinRegionKey("Phoenix, AZ")).toBe("phoenix|AZ");
    expect(redfinRegionKey("Maricopa County, AZ")).toBe("maricopa|AZ");
    expect(redfinRegionKey("Nowhere")).toBeNull();
  });

  it("legal gate: non-commercial, attribution, removal on monetization", () => {
    expect(REDFIN_ATTRIBUTION).toContain("attribution to Redfin");
    expect(REDFIN_LEGAL_GATE).toContain("Non-commercial");
    expect(REDFIN_LEGAL_GATE).toContain("monetization");
    expect(REDFIN_LEGAL_GATE).toContain("No raw redistribution");
  });

  it("summarizes on the redfin track with n>=30 suppression", () => {
    const summary = summarizeValidation(
      [
        {
          geographyId: "a",
          modelledCents: 90,
          heldOutMedianCents: 100,
          transactionCount: 40,
          tuningSet: false,
          relativeMoeBps: 100,
        },
        {
          geographyId: "b",
          modelledCents: 110,
          heldOutMedianCents: 100,
          transactionCount: 10,
          tuningSet: false,
          relativeMoeBps: 100,
        },
      ],
      "redfin",
    );
    expect(summary.count).toBe(1);
    expect(summary.signedMedianBps).toBe(-1000);
  });
});
