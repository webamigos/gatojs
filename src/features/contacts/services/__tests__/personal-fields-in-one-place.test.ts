import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SERVICES = path.join(__dirname, "..");
const PERSONAL_NAME = /\b(?:firstName|lastName)\b/;

const files = readdirSync(SERVICES, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter(
    (file) => /\.tsx?$/.test(file) && !file.split("/").includes("__tests__"),
  );

describe("the personal fields of a person", () => {
  it("are looked for in the commands, the queries and the services", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "person-fields.ts",
        "commands/erase-person-command.ts",
        "queries/list-people-query.ts",
      ]),
    );
  });

  it("are named only in person-fields.ts", () => {
    expect(
      files.filter((file) =>
        PERSONAL_NAME.test(readFileSync(path.join(SERVICES, file), "utf8")),
      ),
    ).toEqual(["person-fields.ts"]);
  });
});
