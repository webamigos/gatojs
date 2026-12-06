import { describe, expect, it } from "vitest";
import { successHints } from "../report.js";
import type { SourceSnapshot } from "../snapshot.js";

function snapshot(version: string, schema: string): SourceSnapshot {
  return {
    version,
    manifests: [],
    files: new Map([
      ["prisma/schema/auth.prisma", { content: Buffer.from(schema) }],
    ]),
  } as unknown as SourceSnapshot;
}

describe("successHints: Prisma migration hint", () => {
  it("names the migration gatojs-<target version> when the schema changed", () => {
    expect(
      successHints(
        snapshot("0.94.0", "model A {}"),
        snapshot("0.95.0", "model A { id String }"),
      ),
    ).toEqual(["npx prisma migrate dev --name gatojs-0.95.0"]);
  });

  it("never emits a hint containing the legacy kit- name", () => {
    const hints = successHints(
      snapshot("1.2.3", "model A {}"),
      snapshot("1.3.0", "model B {}"),
    );
    expect(hints).toEqual(["npx prisma migrate dev --name gatojs-1.3.0"]);
    expect(hints.some((hint) => hint.includes("kit-"))).toBe(false);
  });

  it("prints no migration hint when the schema is unchanged", () => {
    expect(
      successHints(
        snapshot("0.94.0", "model A {}"),
        snapshot("0.95.0", "model A {}"),
      ),
    ).toEqual([]);
  });
});
