import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(join(process.cwd(), file), "utf8"));

describe("mutation gate critical list", () => {
  it.each([
    "src/features/account/services/",
    "src/shared/lib/prisma.ts",
    "src/shared/lib/modules/gato-config-security.ts",
  ])("covers %s", (entry) => {
    const { critical } = readJson("mutation-gate.json") as {
      critical: string[];
    };

    expect(critical).toContain(entry);
  });
});

describe("files Stryker mutates", () => {
  it("do not leave out the critical Prisma client", () => {
    const { mutate } = readJson("stryker.config.json") as { mutate: string[] };

    expect(mutate).toContain("src/shared/lib/**/*.ts");
    expect(mutate).not.toContain("!src/shared/lib/prisma.ts");
  });
});
