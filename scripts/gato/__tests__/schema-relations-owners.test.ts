// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

type Manifest = {
  name: string;
  files: string[];
  schemaRelations?: { model: string; field: string }[];
};

function read(file: string): string {
  return readFileSync(path.join(repoRoot, file), "utf8");
}

const manifests = readdirSync(path.join(repoRoot, "gato/modules")).map(
  (file) => JSON.parse(read(`gato/modules/${file}`)) as Manifest,
);

describe("schemaRelations of the modules", () => {
  // WHY: gato update gives no migration advice for a changed relation region; that is right only while
  // the other side of each relation is in a schema file of the same module, which then changes too.
  it("each relation has its other side in a schema file of the same module", () => {
    const relations = manifests.flatMap(({ name, files, schemaRelations }) => {
      const schema = files
        .filter((file) => file.startsWith("prisma/schema/"))
        .map(read)
        .join("\n");
      return (schemaRelations ?? []).map(({ model, field }) => {
        const other = /^\w+\s+(\w+)/.exec(field)?.[1];
        const body = new RegExp(`^model ${other} \\{\\n([\\s\\S]*?)^\\}`, "m");
        const declaration = body.exec(schema)?.[1] ?? "";
        const pointsBack = new RegExp(
          `^\\s+\\w+\\s+${model}\\??\\s+@relation\\(.*fields:`,
          "m",
        );
        return {
          relation: `${name}: ${model}.${field}`,
          ownedByModule: pointsBack.test(declaration),
        };
      });
    });

    expect(relations).toContainEqual({
      relation: "workflows: Organization.statusChanges StatusChange[]",
      ownedByModule: true,
    });
    expect(relations.filter(({ ownedByModule }) => !ownedByModule)).toEqual([]);
  });
});
