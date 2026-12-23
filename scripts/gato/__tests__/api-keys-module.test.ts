// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readText = (relativePath: string) =>
  readFileSync(path.join(repoRoot, relativePath), "utf8");

describe("the limit of the api-keys module", () => {
  it("is an optional variable of the manifest with the example 300", () => {
    const { env } = JSON.parse(readText("gato/modules/api-keys.json")) as {
      env: { name: string }[];
    };

    expect(
      env.find(({ name }) => name === "API_RATE_LIMIT_PER_MINUTE"),
    ).toMatchObject({ example: "300", required: false });
  });

  it.each([".env.example", ".env.selfhost.example"])(
    "is written to %s",
    (file) => {
      expect(readText(file).split("\n")).toContain(
        "API_RATE_LIMIT_PER_MINUTE=300",
      );
    },
  );
});
