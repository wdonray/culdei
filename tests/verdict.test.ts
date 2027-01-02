import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  cashBand,
  cashComposition,
  monthlyBand,
  verdictHeadline,
} from "~/composables/verdict";

describe("two-axis bands", () => {
  it("uses spec monthly boundaries", () => {
    expect(monthlyBand(350_000, 350_000)).toBe("comfortable");
    expect(monthlyBand(385_000, 350_000)).toBe("stretch");
    expect(monthlyBand(385_001, 350_000)).toBe("out-of-reach");
  });

  it("uses spec cash boundaries", () => {
    expect(cashBand(100, 100)).toBe("ready");
    expect(cashBand(95, 100)).toBe("close");
    expect(cashBand(94, 100)).toBe("a-ways-off");
  });

  it("headlines both axes in every band combination", () => {
    const text = (
      m: Parameters<typeof verdictHeadline>[0],
      c: Parameters<typeof verdictHeadline>[1],
    ) =>
      verdictHeadline(m, c)
        .map((segment) => segment.text)
        .join("");
    expect(text("comfortable", "ready")).toBe("Comfortable, on both counts.");
    expect(text("comfortable", "close")).toBe(
      "Monthly comfortable. Cash is close.",
    );
    expect(text("comfortable", "a-ways-off")).toBe(
      "Monthly comfortable. Cash is a ways off.",
    );
    expect(text("stretch", "ready")).toBe("A stretch monthly. Cash is ready.");
    expect(text("stretch", "close")).toBe("A stretch monthly. Cash is close.");
    expect(text("stretch", "a-ways-off")).toBe(
      "A stretch monthly. Cash is a ways off.",
    );
    expect(text("out-of-reach", "ready")).toBe(
      "Out of reach monthly. Cash is ready.",
    );
    expect(text("out-of-reach", "close")).toBe(
      "Out of reach monthly. Cash is close.",
    );
    expect(text("out-of-reach", "a-ways-off")).toBe(
      "Out of reach monthly. Cash is a ways off.",
    );
    // Each axis word carries its own tone.
    expect(
      verdictHeadline("stretch", "ready")
        .filter((s) => s.tone)
        .map((s) => s.tone),
    ).toEqual(["clay", "teal"]);
  });
});

describe("cash composition geometry", () => {
  it("stacks parts to 100% and scales You have on the same axis", () => {
    const chart = cashComposition({
      minimumCashCents: 3_510_800,
      closingCents: 907_500,
      bufferCents: 500_000,
      reserveCents: 1_014_300,
      cashCents: 5_000_000,
      cashGapCents: 0,
    });
    expect(chart.parts.map((part) => part.label)).toEqual([
      "Down payment",
      "Closing costs",
      "Moving and setup",
      "Reserve to keep",
    ]);
    expect(chart.parts[0]!.cents).toBe(1_089_000);
    expect(
      chart.parts.reduce((sum, part) => sum + part.widthPercent, 0),
    ).toBeCloseTo(chart.neededWidthPercent, 10);
    expect(chart.neededWidthPercent + chart.spareWidthPercent).toBeCloseTo(
      100,
      10,
    );
    expect(chart.parts[0]!.percentOfTotal).toBeCloseTo(31.02, 2);
    // Same scale: needed bar and marker sit at needed / cash on hand.
    expect(chart.neededWidthPercent).toBeCloseTo(70.216, 3);
    expect(chart.markerPercent).toBeCloseTo(70.216, 3);
    expect(chart.cashWidthPercent).toBe(100);
    expect(chart.gapWidthPercent).toBe(0);
    expect(chart.spareCents).toBe(1_489_200);
  });

  it("shows the hatched gap remainder when cash falls short", () => {
    const chart = cashComposition({
      minimumCashCents: 1_000_000,
      closingCents: 100_000,
      bufferCents: 100_000,
      reserveCents: 100_000,
      cashCents: 600_000,
      cashGapCents: 400_000,
    });
    expect(chart.neededWidthPercent).toBe(100);
    expect(chart.cashWidthPercent).toBeCloseTo(60, 10);
    expect(chart.markerPercent).toBeCloseTo(60, 10);
    expect(chart.spareWidthPercent).toBe(0);
    expect(chart.gapWidthPercent).toBeCloseTo(40, 10);
    expect(chart.cashWidthPercent + chart.gapWidthPercent).toBeCloseTo(100, 10);
    expect(chart.spareCents).toBe(0);
  });

  it("does not divide by zero when nothing is needed", () => {
    const chart = cashComposition({
      minimumCashCents: 0,
      closingCents: 0,
      bufferCents: 0,
      reserveCents: 0,
      cashCents: 0,
      cashGapCents: 0,
    });
    expect(chart.parts.every((part) => part.percentOfTotal === 0)).toBe(true);
    expect(chart.neededWidthPercent).toBe(0);
    expect(chart.cashWidthPercent).toBe(0);
  });
});

describe("copy guardrails", () => {
  it("bans em dashes, the old privacy claim, and the word calm in app copy", () => {
    const root = join(process.cwd(), "app");
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(vue|ts|css)$/.test(entry.name)) files.push(path);
      }
    };
    walk(root);
    const all = files
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")
      .replace(/\s+/g, " ");
    expect(all).not.toContain("—");
    expect(all.toLowerCase()).not.toContain("not sent to a server");
    expect(all.toLowerCase()).not.toMatch(/\bcalm\b/);
    expect(all).toContain("Saved only in this browser");
    expect(all).toContain("Not stored or logged");
    expect(all).toContain("kul-DAY. Can you afford to live there?");
    expect(all).toContain("Can you");
    expect(all).toContain("actually afford");
    expect(all).toContain("Cash readiness");
    expect(all).toContain("education only");
    expect(all.toLowerCase()).not.toContain("modelled");
    expect(all.toLowerCase()).not.toContain("for this slice");
  });

  it("keeps root at 16px and raw hex only in tokens.css", () => {
    const main = readFileSync(
      join(process.cwd(), "app/assets/css/main.css"),
      "utf8",
    );
    expect(main).toContain("font-size: 16px");
    expect(main).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(main).not.toContain("106.25%");
  });

  it("keeps result arrival subtle, with no section-sized ring or tint", () => {
    const main = readFileSync(
      join(process.cwd(), "app/assets/css/main.css"),
      "utf8",
    );
    expect(main).not.toContain("verdict-highlight");
    expect(main).not.toMatch(/\.verdict\.is-updated\s*\{[^}]*box-shadow/);
    expect(main).not.toMatch(/\.verdict\.is-updated\s*\{[^}]*background/);
    expect(main).toContain(".verdict.is-updated .result-ready-dot");
    expect(main).toContain("animation: verdict-arrive 360ms ease-out");
    expect(main).not.toMatch(
      /\.verdict-headline:focus-visible,[\s\S]*?text-decoration-line: underline/,
    );
  });
});
