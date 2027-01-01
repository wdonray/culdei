import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  cashBand,
  cashWaterfall,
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

  it("headlines the Hamburg pair in words", () => {
    const headline = verdictHeadline("stretch", "ready");
    expect(`${headline.before}${headline.accent}${headline.after}`).toBe(
      "A stretch, not out of reach.",
    );
  });
});

describe("cash waterfall geometry", () => {
  it("offsets cumulative parts on the needed-total scale, ending at 100%", () => {
    // Needed $35,108 with $50,000 on hand, like the Hamburg sample.
    const segments = cashWaterfall({
      minimumCashCents: 3_510_800,
      closingCents: 400_000,
      bufferCents: 300_000,
      reserveCents: 810_800,
      cashCents: 5_000_000,
      cashGapCents: 0,
    });
    const byLabel = new Map(segments.map((seg) => [seg.label, seg]));
    const down = byLabel.get("Down payment")!;
    const closing = byLabel.get("Closing costs")!;
    const moving = byLabel.get("Moving and setup")!;
    const reserve = byLabel.get("Reserve to keep")!;
    expect(down.cents).toBe(2_000_000);
    expect(down.offsetPercent).toBe(0);
    expect(closing.offsetPercent).toBeCloseTo(down.widthPercent, 10);
    expect(moving.offsetPercent).toBeCloseTo(
      down.widthPercent + closing.widthPercent,
      10,
    );
    expect(reserve.offsetPercent + reserve.widthPercent).toBeCloseTo(100, 10);
    // You have is a same-scale comparison bar, capped at the track end.
    const youHave = byLabel.get("You have")!;
    expect(youHave.offsetPercent).toBe(0);
    expect(youHave.widthPercent).toBe(100);
    expect(byLabel.has("Gap")).toBe(false);
  });

  it("runs the gap segment from cash on hand to the needed total", () => {
    const segments = cashWaterfall({
      minimumCashCents: 1_000_000,
      closingCents: 100_000,
      bufferCents: 100_000,
      reserveCents: 100_000,
      cashCents: 600_000,
      cashGapCents: 400_000,
    });
    const youHave = segments.find((seg) => seg.label === "You have")!;
    const gap = segments.find((seg) => seg.label === "Gap")!;
    expect(youHave.widthPercent).toBeCloseTo(60, 10);
    expect(gap.offsetPercent).toBeCloseTo(60, 10);
    expect(gap.offsetPercent + gap.widthPercent).toBeCloseTo(100, 10);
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
    expect(all).toContain("We send them to");
    expect(all).toContain("do not store or log them there");
    expect(all).toContain("kul-DAY. Can you afford to live there?");
    expect(all).toContain("Can you");
    expect(all).toContain("actually afford");
    expect(all).toContain("Total cost · sample data");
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
    expect(main).toMatch(
      /\.verdict-headline:focus-visible,[\s\S]*?text-decoration-line: underline/,
    );
  });
});
