// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const schema = readFileSync(
  path.resolve(
    import.meta.dirname,
    "../../../packages/gato-cli/src/__tests__/fixtures/requests-module/prisma/schema/requests.prisma",
  ),
  "utf8",
);

it("the example requests have one index, for the oldest records of a status", () => {
  const [requestModel] = schema.match(/^model Request \{[^}]*^\}/m) ?? [""];

  expect(requestModel.match(/@@index\(.*\)/g)).toEqual([
    "@@index([organizationId, status, statusSince])",
  ]);
});
