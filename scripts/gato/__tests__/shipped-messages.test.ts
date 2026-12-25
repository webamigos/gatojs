// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const messageFiles = fs
  .globSync(
    [
      "src/app/messages/*.json",
      "src/features/*/i18n/*.json",
      "src/features/*/client/messages/*.json",
    ],
    { cwd: repoRoot },
  )
  .sort();

function textsOf(value: unknown, key = ""): Array<[string, string]> {
  if (typeof value === "string") {
    return [[key, value]];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(
    ([name, child]) => textsOf(child, key === "" ? name : `${key}.${name}`),
  );
}

it("no message of the core or a module names Web Amigos", () => {
  expect(messageFiles).toEqual(
    expect.arrayContaining([
      "src/app/messages/en.json",
      "src/app/messages/pl.json",
      "src/features/devtools/client/messages/en.json",
      "src/features/users/i18n/en.json",
      "src/features/users/i18n/pl.json",
    ]),
  );

  const naming = messageFiles.flatMap((file) =>
    textsOf(JSON.parse(fs.readFileSync(path.join(repoRoot, file), "utf8")))
      .filter(([, text]) => /web\s*amigos/i.test(text))
      .map(([key]) => `${file}: ${key}`),
  );

  expect(naming).toEqual([]);
});
