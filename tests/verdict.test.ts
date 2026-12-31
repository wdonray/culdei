import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cashBand, monthlyBand, verdictHeadline } from "~/composables/verdict";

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
    const all = files.map((f) => readFileSync(f, "utf8")).join("\n");
    expect(all).not.toContain("—");
    expect(all.toLowerCase()).not.toContain("not sent to a server");
    expect(all.toLowerCase()).not.toMatch(/\bcalm\b/);
    expect(all).toContain("sent to Culdei only to calculate");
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
});
