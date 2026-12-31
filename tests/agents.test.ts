import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const roles = [
  "product-manager",
  "designer",
  "marketing",
  "frontend",
  "backend",
  "legal",
] as const;

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("repo agent roster", () => {
  it("keeps canonical roles and adapters in sync", () => {
    const agents = read("AGENTS.md");
    for (const role of roles) {
      const canonical = read(`.agents/${role}.md`);
      const name = canonical.match(/^name: (.+)$/m)?.[1];
      const description = canonical.match(/^description: (.+)$/m)?.[1];
      expect(name).toBe(role);
      expect(description).toBeTruthy();
      expect(agents).toContain(`.agents/${role}.md`);
      for (const adapter of [
        `.claude/agents/${role}.md`,
        `.github/agents/${role}.agent.md`,
        `.codex/agents/${role}.toml`,
      ]) {
        const content = read(adapter);
        expect(content).toContain(role);
        expect(content).toContain(description!);
        expect(content).toContain(`.agents/${role}.md`);
      }
    }
    expect(agents).toContain("designer/PM over frontend engineer");
    expect(agents).toContain("legal");
    expect(agents).toContain("Donray overrides all");
  });
});
