/**
 * Builds data/assumptions-evidence.json: the non-displayed
 * assumptions evidence snapshot for ticket #124 (Jan 1, 2027).
 * Nothing it writes is displayed; runtime keeps serving the labeled
 * sample seeds, and every ratified value that would move the Hamburg
 * sample is recorded as a pending display-gate change with its
 * quantified delta instead of being wired in.
 *
 * Sources are free public files, no account or key:
 * - ACS 2020-2024 5-year table-based summary files: B25103 median
 *   real estate taxes, B25141 homeowners insurance bins (with
 *   mortgage), B25132/B25133/B25134/B25135 utility cost bins.
 *   Public domain; attribution in the snapshot.
 * - Transcribed citations (not fetched, not stored as data series):
 *   EIA state electricity bill, FCC Urban Rate Survey internet
 *   benchmark, BLS Consumer Expenditure trash anchor, CFPB closing
 *   range and PMI guidance, Freddie Mac PMMS / FRED terms. NAIC and
 *   insurer rate cards were read as cross-checks only; their terms
 *   do not license storing their tables, so no NAIC or rate-card
 *   value is written into the snapshot.
 *
 * Raw downloads are cached outside the repo and never committed;
 * the snapshot records origin URLs, SHA-256, and row counts.
 *
 * Run from the repo root:
 *   npx tsc scripts/build-assumptions-evidence.ts \
 *     --outDir /tmp/culdei-assumptions-build --module commonjs \
 *     --target es2022 --moduleResolution node --esModuleInterop \
 *     --skipLibCheck
 *   node /tmp/culdei-assumptions-build/scripts/build-assumptions-evidence.js [cacheDir]
 *
 * cacheDir defaults to /tmp/culdei-assump-cache. A file already in
 * the cache is reused as-is; its hash is recorded either way.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ACS_BINS,
  binsFromCounts,
  CLOSING_DEFAULT_BPS,
  CLOSING_RANGE_BPS,
  interpolatedMedian,
  pmiBpsForLtvBps,
  pmiMonthlyCents,
  resolveAssumptionFallback,
} from "../server/utils/assumptions-evidence";
import { licenseRecordFor } from "../shared/trust-contracts";
import { fetchOriginChecked, oldestRetrievedAt } from "./origin-fetch";
// Hamburg seed constants mirrored from server/utils/places.ts and
// shared/contracts.ts (the #shared alias does not resolve under
// standalone tsc); tests/assumptions-evidence.test.ts cross-checks
// them against the runtime so they cannot drift silently.
const HAMBURG_SEED = {
  modeledPriceCents: 36_300_000,
  annualTaxCents: 855_300,
  annualInsuranceCents: 155_000,
  closingBps: 250,
};
const SEED_PLACES = [
  { id: "hamburg-nj", annualTaxCents: 855_300 },
  { id: "allentown-pa", annualTaxCents: 360_000 },
  { id: "matamoras-pa", annualTaxCents: 420_000 },
  { id: "port-jervis-ny", annualTaxCents: 620_000 },
  { id: "bethlehem-pa", annualTaxCents: 430_000 },
  { id: "sussex-nj", annualTaxCents: 790_000 },
];
const SAMPLE = {
  owningMonthlyCents: 372_746,
  lenderMonthlyCents: 327_371,
  minimumCashCents: 3_510_830,
  // Derived from the sample request (cash $50,000, rate 7.21%):
  // down payment $25,781.70 after closing, buffer, and reserve, so
  // LTV is about 92.9% and displayed PMI is the flat-50 figure.
  // Cross-checked by tests against calculatePlace.
  loanCents: 33_721_830,
  pmiMonthlyCents: 14_051,
  // Minimum-cash scenario: 3% down, 97% LTV loan; reserve is three
  // months of that lender payment, so PMI wiring moves minimum
  // cash through the reserve.
  minimumLoanCents: 35_211_000,
  minimumPmiFlatMonthlyCents: 14_671,
};

const ACS_BASE =
  "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData";
const TABLES = ["b25103", "b25141", "b25132", "b25133", "b25134", "b25135"];

const HAMBURG = {
  placeGeoId: "1600000US3429220",
  countyGeoId: "0500000US34037",
  stateGeoId: "0400000US34",
  nationalGeoId: "0100000US",
};
/** Seed places in places.ts, for the label-truthfulness audit. */
const SEED_GEOIDS: Record<string, string> = {
  "hamburg-nj": "3429220",
  "allentown-pa": "4202000",
  "matamoras-pa": "4248000",
  "port-jervis-ny": "3659388",
  "bethlehem-pa": "4206088",
  "sussex-nj": "3471370",
};

type Row = Record<string, number>;

function parseDat(text: string): Map<string, Row> {
  const lines = text.split("\n");
  const header = lines[0]!.trim().split("|");
  const rows = new Map<string, Row>();
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const fields = line.trim().split("|");
    const geoId = fields[0]!;
    // Keep place, county, state, national, and ZCTA rows only.
    if (!/^(160|050|040|010|860)/.test(geoId)) continue;
    const row: Row = {};
    header.forEach((name, index) => {
      if (index > 0) row[name] = Number(fields[index]);
    });
    rows.set(geoId, row);
  }
  return rows;
}

function counts(row: Row, table: string, first: number, last: number) {
  const estimates: number[] = [];
  const moes: (number | null)[] = [];
  for (let i = first; i <= last; i += 1) {
    const key = String(i).padStart(3, "0");
    estimates.push(row[`${table}_E${key}`] ?? 0);
    const moe = row[`${table}_M${key}`];
    moes.push(moe != null && moe >= 0 ? moe : null);
  }
  return { estimates, moes };
}

function medianFrom(
  row: Row | undefined,
  table: string,
  edges: readonly (readonly [number, number | null])[],
  firstBinColumn: number,
) {
  if (!row) return null;
  const { estimates, moes } = counts(
    row,
    table,
    firstBinColumn,
    firstBinColumn + edges.length - 1,
  );
  return interpolatedMedian(binsFromCounts(edges, estimates, moes));
}

function taxOf(row: Row | undefined) {
  if (!row) return null;
  const estimate = row["B25103_E001"];
  const moe = row["B25103_M001"];
  // Sentinel MOEs (negative) mark suppressed or top-coded medians;
  // the $10,001 value with a sentinel MOE is a top code, not a tax.
  if (estimate == null || estimate < 0 || moe == null || moe < 0) return null;
  return {
    annualCents: estimate * 100,
    moeCents: moe * 100,
    relativeMoeBps: Math.round((moe / estimate) * 10_000),
  };
}

async function loadTable(cacheDir: string, table: string) {
  const file = `acsdt5y2024-${table}.dat`;
  const url = `${ACS_BASE}/${file}`;
  const committed = JSON.parse(
    readFileSync("data/assumptions-evidence.json", "utf8"),
  ) as {
    origins: { table: string; sha256?: string; retrievedAt?: string }[];
  };
  const expected = committed.origins.find(
    (origin) => origin.table === table.toUpperCase(),
  );
  const fetched = await fetchOriginChecked(
    cacheDir,
    { file, url },
    { sha256: expected?.sha256, retrievedAt: expected?.retrievedAt },
  );
  const bytes = fetched.buffer;
  const rows = parseDat(bytes.toString("utf8"));
  return {
    rows,
    origin: {
      table: table.toUpperCase(),
      url,
      vintage: "ACS 2020-2024 5-year estimates",
      retrievedAt: fetched.retrievedAt,
      retrievalMethod: fetched.retrievalMethod,
      sha256: fetched.sha256,
      bytes: bytes.length,
      keptRows: rows.size,
      license: licenseRecordFor("census-acs"),
    },
  };
}

async function main() {
  const cacheDir = process.argv[2] ?? "/tmp/culdei-assump-cache";
  mkdirSync(cacheDir, { recursive: true });
  const loaded: Record<string, Awaited<ReturnType<typeof loadTable>>> = {};
  for (const table of TABLES) loaded[table] = await loadTable(cacheDir, table);
  const tax = loaded["b25103"]!.rows;
  const insurance = loaded["b25141"]!.rows;
  const electricity = loaded["b25132"]!.rows;
  const gas = loaded["b25133"]!.rows;
  const water = loaded["b25134"]!.rows;
  const otherFuel = loaded["b25135"]!.rows;

  const levels = [
    ["place", HAMBURG.placeGeoId],
    ["county", HAMBURG.countyGeoId],
    ["state", HAMBURG.stateGeoId],
    ["national", HAMBURG.nationalGeoId],
  ] as const;

  const hamburgTax = Object.fromEntries(
    levels.map(([level, geoId]) => [level, taxOf(tax.get(geoId))]),
  );
  const hamburgInsurance = Object.fromEntries(
    levels.map(([level, geoId]) => [
      level,
      medianFrom(insurance.get(geoId), "B25141", ACS_BINS.insuranceYearly, 3),
    ]),
  );
  const utilityMedian = (
    rows: Map<string, Row>,
    table: string,
    edges: readonly (readonly [number, number | null])[],
    geoId: string,
    yearly: boolean,
  ) => {
    const median = medianFrom(rows.get(geoId), table, edges, 4);
    if (!median) return null;
    return {
      ...median,
      monthlyCents: yearly ? Math.round(median.cents / 12) : median.cents,
    };
  };
  const hamburgUtilities = Object.fromEntries(
    levels.map(([level, geoId]) => [
      level,
      {
        electricity: utilityMedian(
          electricity,
          "B25132",
          ACS_BINS.electricityMonthly,
          geoId,
          false,
        ),
        gas: utilityMedian(gas, "B25133", ACS_BINS.gasMonthly, geoId, false),
        waterSewer: utilityMedian(
          water,
          "B25134",
          ACS_BINS.waterSewerYearly,
          geoId,
          true,
        ),
        otherFuel: utilityMedian(
          otherFuel,
          "B25135",
          ACS_BINS.otherFuelYearly,
          geoId,
          true,
        ),
      },
    ]),
  );

  // Ratified Hamburg resolution: tax place (relative MOE 11.5% passes
  // the 15% gate); insurance county (place median-bin MOE gate
  // fails); utilities county (Hamburg place is 1,537 occupied units
  // and its electricity median is implausibly below county, state,
  // and EIA, so place utilities require 5,000+ occupied units).
  const resolvedTax = resolveAssumptionFallback(
    levels.map(([level]) => ({
      level,
      valueCents: hamburgTax[level]?.annualCents ?? null,
      relativeMoeBps: hamburgTax[level]?.relativeMoeBps ?? null,
      gateMaxBps: 1_500,
    })),
  );
  const resolvedInsurance = resolveAssumptionFallback(
    levels.map(([level]) => ({
      level,
      valueCents: hamburgInsurance[level]?.cents ?? null,
      relativeMoeBps: hamburgInsurance[level]?.medianBinRelativeMoeBps ?? null,
      gateMaxBps: 3_000,
    })),
  );
  const countyUtilities = hamburgUtilities["county"]!;
  const trashCents = 2_300;
  const internetCents = 8_500;
  const utilitiesBasketCents =
    countyUtilities.electricity!.monthlyCents +
    countyUtilities.gas!.monthlyCents +
    countyUtilities.waterSewer!.monthlyCents +
    trashCents +
    internetCents;

  // Hamburg sample impact against the displayed runtime seeds.
  const sample = SAMPLE;
  const sampleLtvBps = Math.round(
    (sample.loanCents / HAMBURG_SEED.modeledPriceCents) * 10_000,
  );
  const pmiMatrixMonthly = pmiMonthlyCents(sample.loanCents, sampleLtvBps);
  const insuranceDeltaMonthly = Math.round(
    (resolvedInsurance!.cents - HAMBURG_SEED.annualInsuranceCents) / 12,
  );
  const pmiDeltaMonthly = pmiMatrixMonthly - sample.pmiMonthlyCents;
  const utilitiesDeltaMonthly = utilitiesBasketCents - 28_500;

  // Label-truthfulness audit: seed tax vs ACS median per seed place.
  const seedAudit = SEED_PLACES.map((place) => {
    const geoId = `1600000US${SEED_GEOIDS[place.id]}`;
    const acs = taxOf(tax.get(geoId));
    return {
      placeId: place.id,
      seedAnnualTaxCents: place.annualTaxCents,
      acsMedianAnnualTaxCents: acs?.annualCents ?? null,
      acsRelativeMoeBps: acs?.relativeMoeBps ?? null,
      seedEqualsAcsMedian: acs?.annualCents === place.annualTaxCents,
    };
  });

  // Candidate places from the launch evidence snapshot.
  const launch = JSON.parse(
    readFileSync(
      join(process.cwd(), "data/launch-evidence-snapshot.json"),
      "utf8",
    ),
  ) as {
    places: { placeId: string; name: string; state: string; geoid: string }[];
  };
  const candidates = launch.places.map((place) => {
    const geoId = `1600000US${place.geoid}`;
    const placeTax = taxOf(tax.get(geoId));
    const placeInsurance = medianFrom(
      insurance.get(geoId),
      "B25141",
      ACS_BINS.insuranceYearly,
      3,
    );
    const elec = utilityMedian(
      electricity,
      "B25132",
      ACS_BINS.electricityMonthly,
      geoId,
      false,
    );
    const gasMedian = utilityMedian(
      gas,
      "B25133",
      ACS_BINS.gasMonthly,
      geoId,
      false,
    );
    const waterMedian = utilityMedian(
      water,
      "B25134",
      ACS_BINS.waterSewerYearly,
      geoId,
      true,
    );
    return {
      placeId: place.placeId,
      name: place.name,
      state: place.state,
      geoid: place.geoid,
      taxAnnualCents: placeTax?.annualCents ?? null,
      taxRelativeMoeBps: placeTax?.relativeMoeBps ?? null,
      taxPassesGate: placeTax != null && placeTax.relativeMoeBps <= 1_500,
      insuranceAnnualCents: placeInsurance?.cents ?? null,
      insuranceMedianBinRelativeMoeBps:
        placeInsurance?.medianBinRelativeMoeBps ?? null,
      insurancePassesGate:
        placeInsurance != null &&
        (placeInsurance.medianBinRelativeMoeBps ?? Infinity) <= 3_000,
      utilitiesMonthlyCents:
        elec && gasMedian && waterMedian
          ? elec.monthlyCents +
            gasMedian.monthlyCents +
            waterMedian.monthlyCents +
            trashCents +
            internetCents
          : null,
    };
  });
  const medianOf = (values: (number | null)[]) => {
    const sorted = values
      .filter((value): value is number => value != null)
      .sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null;
  };

  const snapshot = {
    schemaVersion: 1,
    status: "non-displayed-evidence",
    runtimeDisplay:
      "None. Runtime serves labeled sample seeds; ratified values below are pending display-gate changes with quantified Hamburg deltas.",
    retrievedAt: oldestRetrievedAt(
      TABLES.map((table) => loaded[table]!.origin.retrievedAt),
    ),
    generatedBy: "scripts/build-assumptions-evidence.ts",
    origins: TABLES.map((table) => loaded[table]!.origin),
    transcribedCitations: [
      {
        input: "electricity cross-check",
        source:
          "EIA-861 Electric Sales, Revenue, and Average Price, Table 5A, 2024: NJ residential average bill $128.13/month (662 kWh, 19.34 cents/kWh), US $142.26. Public domain.",
        url: "https://www.eia.gov/electricity/sales_revenue_price/pdf/table_5A.pdf",
      },
      {
        input: "internet",
        source:
          "FCC Urban Rate Survey 2027 (DA 26-1261): reasonable-comparability benchmarks $76.60-$112.91 by tier; national seed $85/month median list rate. Urban tracts, list prices, national only.",
        url: "https://docs.fcc.gov/public/attachments/DA-26-1261A1.txt",
      },
      {
        input: "trash",
        source:
          "BLS Consumer Expenditure Survey: trash collection about $23/month averaged over all consumer units; may already be in property tax or HOA dues, so the seed must carry a set-to-zero path. Detailed split pending primary-table verification.",
        url: "https://www.bls.gov/news.release/pdf/cesan.pdf",
      },
      {
        input: "closing costs",
        source:
          "CFPB: closing costs excluding down payment typically range from 2-5% of the home purchase price. NJ realty transfer fee is seller-paid (NJ Division of Taxation), so the Hamburg buyer adder is zero.",
        url: "https://www.consumerfinance.gov/owning-a-home/prepare/determine-your-down-payment/",
      },
      {
        input: "mortgage rate",
        source:
          "Editable estimate plus text link to Freddie Mac PMMS. FRED terms prohibit storing, caching, or redistributing series content; Freddie Mac licenses automatically updated syndicated PMMS data, terms not yet cleared for a stored value. No published rate is stored.",
        url: "https://www.freddiemac.com/pmms",
      },
      {
        input: "pmi",
        source:
          "CFPB: PMI typically required below 20% down, varies by down payment and credit score. Fannie Mae Selling Guide B7-1-01: MI required above 80% LTV. Planning matrix validated against a public insurer rate card as an internal benchmark only; no rate-card values stored.",
        url: "https://www.consumerfinance.gov/ask-cfpb/what-is-private-mortgage-insurance-en-122/",
      },
      {
        input: "insurance cross-check",
        source:
          "NAIC homeowners report (2023 data, July 2026) read as a cross-check only. NAIC terms require written permission to reproduce or store its tables, so no NAIC value is stored here; the ratified seed is the public-domain ACS B25141 interpolated median.",
        url: "https://content.naic.org/sites/default/files/publication-hmr-zu-homeowners-report.pdf",
      },
    ],
    decisions: [
      {
        input: "property-tax",
        verdict: "ratified-method",
        source: "ACS B25103 median real estate taxes paid, owner-occupied",
        vintage: "2020-2024 5-year, 2024 dollars",
        geography: "place, county, state, national",
        method:
          "Anchor to the median tax itself at the modeled price; scale proportionally only for user prices away from the anchor. Never effective-rate times HPI-trended price (double-counts appreciation into a levy-driven bill). Dollar-year trending factor not yet ratified.",
        fallback: "user override, place, county, state, national, built-in",
        gate: "relative MOE at most 15% for place; suppressed or top-coded medians never used",
        confidence: "medium-high where the gate passes",
        blocked: "dollar-year trend factor; display wiring",
      },
      {
        input: "home-insurance",
        verdict: "ratified-method",
        source:
          "ACS B25141 homeowners insurance bins, with-mortgage owners, interpolated median (derived, not a Census-published median)",
        vintage: "2020-2024 5-year, 2024 dollars",
        geography: "place, county, state, national",
        method:
          "Interpolated with-mortgage median anchored at the modeled price, proportional scaling for user prices. Editable estimate, never a quote. Flood and wind-only policies out of scope.",
        fallback: "user override, place, county, state, national, built-in",
        gate: "median-bin count relative MOE at most 30%",
        confidence: "medium-low",
        blocked:
          "NAIC state table storage (written permission or legal determination); dollar-year trend; display wiring",
      },
      {
        input: "closing-costs",
        verdict: "ratified-default",
        source: "CFPB 2-5% planning range; state primary authorities NJ/PA/NY",
        vintage: "CFPB guidance retrieved 2027-01-01",
        geography: "national default, verified buyer-paid state adder only",
        method: `All-in default ${CLOSING_DEFAULT_BPS} bps of price inside the ${CLOSING_RANGE_BPS.min}-${CLOSING_RANGE_BPS.max} bps range. State adder only after base/adder double-count decomposition; seller-paid taxes excluded. NJ buyer adder zero.`,
        fallback: "verified state adder, national default",
        gate: "primary state citation per adder; no 50-state claim (47 unverified)",
        confidence: "medium",
        blocked:
          "base/adder decomposition; HMDA component validation; 47 states",
      },
      {
        input: "mortgage-rate",
        verdict: "blocked-storage",
        source: "Freddie Mac PMMS (link only); FRED MORTGAGE30US not usable",
        vintage: "weekly survey; no value stored",
        geography: "national",
        method:
          "Editable estimate with a text link to the PMMS page. Never label the stored estimate as a published average.",
        fallback: "user-entered rate only",
        gate: "no stored or cached published rate",
        confidence: "low (user assumption)",
        blocked:
          "Freddie syndication terms unread; FRED storage expressly prohibited",
      },
      {
        input: "utilities",
        verdict: "ratified-method",
        source:
          "ACS B25132/B25133/B25134 charged-household interpolated medians; EIA state bill cross-check; BLS CE trash; FCC URS internet",
        vintage: "ACS 2020-2024; EIA 2024; FCC 2027 survey",
        geography:
          "place (5,000+ occupied units), county, state, national; trash and internet national only",
        method:
          "Basket: electricity + gas (or other fuel, never both) + water/sewer + trash + internet. Charged-household medians, not all-occupied. Never added on top of a selected-monthly-owner-costs total (double count).",
        fallback: "user override, place, county, state, national, built-in",
        gate: "place only at 5,000+ occupied units and median-bin MOE gate; top-censored medians are floors",
        confidence: "medium county/state, low place, low-medium trash",
        blocked:
          "AWWA water rates paywalled; no free local trash/internet; BLS trash split and EIA gas use per customer need primary verification; display wiring",
      },
      {
        input: "pmi",
        verdict: "ratified-matrix",
        source:
          "CFPB and Fannie Mae boundary; LTV planning matrix 25/40/60/85 bps",
        vintage: "guidance retrieved 2027-01-01",
        geography: "national, by LTV",
        method:
          "Annual bps of loan by LTV band, zero at or below 80% LTV, credit-agnostic planning estimate assuming roughly good credit; copy must say lower credit can cost multiples more.",
        fallback: "none; deterministic from loan and LTV",
        gate: "boundary tests at 80/85/90/95% LTV",
        confidence: "medium-high shape, low for any individual borrower",
        blocked: "no insurer rate-card republication license; display wiring",
      },
    ],
    hamburg: {
      taxByLevel: hamburgTax,
      insuranceByLevel: hamburgInsurance,
      utilitiesByLevel: hamburgUtilities,
      resolved: {
        tax: resolvedTax,
        insurance: resolvedInsurance,
        utilitiesBasketMonthlyCents: utilitiesBasketCents,
        utilitiesBasketParts: {
          electricityMonthlyCents: countyUtilities.electricity!.monthlyCents,
          gasMonthlyCents: countyUtilities.gas!.monthlyCents,
          waterSewerMonthlyCents: countyUtilities.waterSewer!.monthlyCents,
          trashMonthlyCents: trashCents,
          internetMonthlyCents: internetCents,
          level: "county for ACS parts, national for trash and internet",
        },
      },
      sampleImpact: {
        displayedOwningMonthlyCents: sample.owningMonthlyCents,
        displayedLenderMonthlyCents: sample.lenderMonthlyCents,
        displayedMinimumCashCents: sample.minimumCashCents,
        sampleLoanCents: sample.loanCents,
        sampleLtvBps,
        samplePmiBpsRatified: pmiBpsForLtvBps(sampleLtvBps),
        deltasMonthlyCents: {
          propertyTax: Math.round(
            (resolvedTax!.cents - HAMBURG_SEED.annualTaxCents) / 12,
          ),
          homeInsurance: insuranceDeltaMonthly,
          closingCosts: 0,
          mortgageRate: 0,
          pmi: pmiDeltaMonthly,
          utilitiesBelowTotal: utilitiesDeltaMonthly,
          owningTotalIfWired: insuranceDeltaMonthly + pmiDeltaMonthly,
          minimumCashIfPmiWired:
            3 *
            (pmiMonthlyCents(sample.minimumLoanCents, 9_700) -
              sample.minimumPmiFlatMonthlyCents),
        },
        pmiByLtv: [9_700, 9_000, 8_500, 8_000].map((ltvBps) => {
          const loanCents = Math.round(
            (HAMBURG_SEED.modeledPriceCents * ltvBps) / 10_000,
          );
          const flatMonthly = Math.round((loanCents * 50) / 10_000 / 12);
          const matrixMonthly = pmiMonthlyCents(loanCents, ltvBps);
          return {
            ltvBps,
            loanCents,
            flat50MonthlyCents: ltvBps <= 8_000 ? 0 : flatMonthly,
            matrixMonthlyCents: matrixMonthly,
            deltaMonthlyCents:
              matrixMonthly - (ltvBps <= 8_000 ? 0 : flatMonthly),
          };
        }),
        note: "Pending display-gate change only. Displayed Hamburg sample is unchanged by this snapshot. Displayed sample LTV is about 92.9%, so the PMI matrix and insurance seed together would move owning by the recorded delta; minimum cash moves through the three-month reserve.",
      },
    },
    seedLabelAudit: seedAudit,
    candidates: {
      count: candidates.length,
      taxPassingGate: candidates.filter((c) => c.taxPassesGate).length,
      insurancePassingGate: candidates.filter((c) => c.insurancePassesGate)
        .length,
      medianTaxAnnualCents: medianOf(candidates.map((c) => c.taxAnnualCents)),
      medianInsuranceAnnualCents: medianOf(
        candidates.map((c) => c.insuranceAnnualCents),
      ),
      medianUtilitiesMonthlyCents: medianOf(
        candidates.map((c) => c.utilitiesMonthlyCents),
      ),
      places: candidates,
    },
  };

  const out = join(process.cwd(), "data/assumptions-evidence.json");
  writeFileSync(out, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`wrote ${out}`);
  console.log(
    JSON.stringify(snapshot.hamburg.sampleImpact, null, 2),
    JSON.stringify(
      {
        taxPassingGate: snapshot.candidates.taxPassingGate,
        insurancePassingGate: snapshot.candidates.insurancePassingGate,
        medianUtilities: snapshot.candidates.medianUtilitiesMonthlyCents,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
