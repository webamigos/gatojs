// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("the call log belongs to core", () => {
  it("ships its schema with the core manifest", () => {
    const { files } = JSON.parse(read("gato/modules/core.json")) as {
      files: string[];
    };

    expect(files).toContain("prisma/schema/call-log.prisma");
  });

  it.each(["prisma/schema/organizations.prisma", "prisma/schema/auth.prisma"])(
    "keeps its relation in %s outside the generated region",
    (file) => {
      const [before, rest = ""] = read(file).split("// gato:relations:start");
      const [region, after = ""] = rest.split("// gato:relations:end");

      expect(`${before}${after}`.match(/\bApiCallLog\[\]/g)).toHaveLength(1);
      expect(region).not.toContain("ApiCallLog");
    },
  );
});
