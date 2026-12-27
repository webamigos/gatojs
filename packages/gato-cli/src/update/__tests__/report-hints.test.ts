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

function schemaFiles(
  version: string,
  files: Record<string, string>,
): SourceSnapshot {
  return {
    version,
    manifests: [],
    files: new Map(
      Object.entries(files).map(([path, content]) => [
        path,
        { content: Buffer.from(content), mode: 0o644 },
      ]),
    ),
  } as unknown as SourceSnapshot;
}

function userModel(relations: string, after = ""): string {
  return `model User {\n  id String @id\n  // gato:relations:start\n${relations}  // gato:relations:end\n${after}}\n`;
}

function organizationModel(relations: string): string {
  return `model Organization {\n  id String @id\n  // gato:relations:start\n${relations}  // gato:relations:end\n}\n`;
}

const AUTH = "prisma/schema/auth.prisma";
const ORGANIZATIONS = "prisma/schema/organizations.prisma";
const JOBS = "prisma/schema/jobs.prisma";
const ADVICE = "npx prisma migrate dev --name gatojs-0.145.0";

describe("successHints: Prisma migration hint and the generated relations", () => {
  it("gives no advice when only the relation regions changed", () => {
    expect(
      successHints(
        schemaFiles("0.144.0", {
          [AUTH]: userModel("  jobs Job[]\n"),
          [ORGANIZATIONS]: organizationModel(""),
          [JOBS]: "model Job {}\n",
        }),
        schemaFiles("0.145.0", {
          [AUTH]: userModel("  jobs Job[]\n  statusChanges StatusChange[]\n"),
          [ORGANIZATIONS]: organizationModel(
            "  statusChanges StatusChange[]\n",
          ),
          [JOBS]: "model Job {}\n",
        }),
      ),
    ).toEqual([]);
  });

  it("gives the advice when a line after the region changed together with the region", () => {
    expect(
      successHints(
        schemaFiles("0.144.0", { [AUTH]: userModel("") }),
        schemaFiles("0.145.0", {
          [AUTH]: userModel(
            "  statusChanges StatusChange[]\n",
            "  nickname String?\n",
          ),
        }),
      ),
    ).toEqual([ADVICE]);
  });

  it("gives the advice when the schema of an installed module changed together with its relation", () => {
    expect(
      successHints(
        schemaFiles("0.144.0", {
          [AUTH]: userModel(""),
          [JOBS]: "model Job {}\n",
        }),
        schemaFiles("0.145.0", {
          [AUTH]: userModel("  jobs Job[]\n"),
          [JOBS]: "model Job { userId String }\n",
        }),
      ),
    ).toEqual([ADVICE]);
  });

  it("gives the advice when the project gets a new schema file", () => {
    expect(
      successHints(
        schemaFiles("0.144.0", { [AUTH]: userModel("") }),
        schemaFiles("0.145.0", {
          [AUTH]: userModel(""),
          [JOBS]: "model Job {}\n",
        }),
      ),
    ).toEqual([ADVICE]);
  });

  it("gives the advice when a schema file of the project goes away", () => {
    expect(
      successHints(
        schemaFiles("0.144.0", {
          [AUTH]: userModel(""),
          [JOBS]: "model Job {}\n",
        }),
        schemaFiles("0.145.0", { [AUTH]: userModel("") }),
      ),
    ).toEqual([ADVICE]);
  });

  it("gives no advice for a change outside prisma/schema", () => {
    expect(
      successHints(
        schemaFiles("0.144.0", { "prisma.config.ts": "export default 1;\n" }),
        schemaFiles("0.145.0", { "prisma.config.ts": "export default 2;\n" }),
      ),
    ).toEqual([]);
  });
});
