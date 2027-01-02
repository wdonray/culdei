import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * IAM policy documents are the least-privilege contract (#125).
 * Every Allow must be scoped by leading keys; the runtime must
 * never write snapshots and the publisher must never write
 * corrections. Applying these documents in AWS is a Donray-gated
 * account step; this test pins the documents themselves.
 */

interface Statement {
  Sid: string;
  Effect: string;
  Action?: string[];
  NotAction?: string[];
  Resource: string | string[];
  Condition?: Record<string, Record<string, string[]>>;
}

const load = (name: string): Statement[] =>
  JSON.parse(readFileSync(`docs/backend/iam/${name}`, "utf8")).Statement;

const leadingKeys = (statement: Statement): string[] =>
  Object.entries(statement.Condition ?? {})
    .filter(([operator]) => operator.includes("String"))
    .flatMap(([, condition]) => condition["dynamodb:LeadingKeys"] ?? []);

describe("IAM policy documents", () => {
  for (const name of ["runtime-policy.json", "publisher-policy.json"]) {
    it(`${name}: every Allow is leading-key scoped, Scan denied`, () => {
      const statements = load(name);
      for (const statement of statements.filter((s) => s.Effect === "Allow")) {
        expect(leadingKeys(statement).length, statement.Sid).toBeGreaterThan(0);
        expect(statement.Action).not.toContain("dynamodb:Scan");
        expect(statement.Action).not.toContain("dynamodb:DeleteItem");
        expect(statement.Action).not.toContain("dynamodb:BatchWriteItem");
        if (statement.Action?.includes("dynamodb:PutItem")) {
          // No ALL_OLD read-back past the read scoping.
          expect(
            statement.Condition?.StringEquals?.["dynamodb:ReturnValues"],
          ).toEqual(["NONE"]);
        }
      }
      const deny = statements.find((s) => s.Effect === "Deny");
      // Ceiling: everything except read/put is denied, so a second
      // attached policy cannot silently widen access.
      expect(deny?.NotAction?.sort()).toEqual([
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:Query",
      ]);
    });
  }

  it("runtime cannot write snapshots or the pointer", () => {
    const puts = load("runtime-policy.json").filter(
      (s) => s.Effect === "Allow" && s.Action?.includes("dynamodb:PutItem"),
    );
    // Analytics enabled Jan 2, 2027 (#129): event writes under
    // ANALYTICS#* only. UpdateItem stays denied by the ceiling, so
    // counts are event items, never atomic counters.
    expect(puts.flatMap(leadingKeys).sort()).toEqual([
      "ANALYTICS#*",
      "CORRECTION#*",
    ]);
    for (const statement of puts) {
      expect(statement.Action).not.toContain("dynamodb:UpdateItem");
    }
  });

  it("publisher cannot write corrections or analytics", () => {
    const puts = load("publisher-policy.json").filter(
      (s) => s.Effect === "Allow" && s.Action?.includes("dynamodb:PutItem"),
    );
    expect(puts.flatMap(leadingKeys).sort()).toEqual([
      "POINTER#current",
      "SNAPSHOT#*",
    ]);
  });

  it("runtime reads are pointer, snapshot, index, and analytics keys only", () => {
    const reads = load("runtime-policy.json").filter(
      (s) =>
        s.Effect === "Allow" &&
        (s.Action?.includes("dynamodb:GetItem") ||
          s.Action?.includes("dynamodb:Query")),
    );
    // Analytics totals (#233) read the day partitions the intake
    // writes; applying this policy in AWS is the enablement step.
    expect(reads.flatMap(leadingKeys).sort()).toEqual([
      "ANALYTICS#*",
      "POINTER#current",
      "SNAPSHOT#*",
      "STATE#*",
      "ZIP#*",
    ]);
  });
});
