import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addCliDependency, removeCliDependency } from "../cli-dependency.js";

describe("addCliDependency", () => {
  it.each([
    [
      "2 spaces",
      '{\n  "name": "acme",\n  "devDependencies": {\n    "fast-check": "^4.0.0",\n    "vitest": "^4.0.0"\n  }\n}\n',
      '{\n  "name": "acme",\n  "devDependencies": {\n    "fast-check": "^4.0.0",\n    "gato-cli": "^0.42.0",\n    "vitest": "^4.0.0"\n  }\n}\n',
    ],
    [
      "4 spaces",
      '{\n    "name": "acme",\n    "devDependencies": {\n        "vitest": "^4.0.0"\n    }\n}\n',
      '{\n    "name": "acme",\n    "devDependencies": {\n        "gato-cli": "^0.42.0",\n        "vitest": "^4.0.0"\n    }\n}\n',
    ],
    [
      "tabs",
      '{\n\t"name": "acme",\n\t"devDependencies": {\n\t\t"fast-check": "^4.0.0"\n\t}\n}\n',
      '{\n\t"name": "acme",\n\t"devDependencies": {\n\t\t"fast-check": "^4.0.0",\n\t\t"gato-cli": "^0.42.0"\n\t}\n}\n',
    ],
    [
      "tabs and no final newline",
      '{\n\t"name": "acme",\n\t"devDependencies": {}\n}',
      '{\n\t"name": "acme",\n\t"devDependencies": {\n\t\t"gato-cli": "^0.42.0"\n\t}\n}',
    ],
    [
      "4 spaces and no devDependencies",
      '{\n    "name": "acme"\n}\n',
      '{\n    "name": "acme",\n    "devDependencies": {\n        "gato-cli": "^0.42.0"\n    }\n}\n',
    ],
    [
      "no final newline of one line, which gets 2 spaces",
      '{"name":"acme"}',
      '{\n  "name": "acme",\n  "devDependencies": {\n    "gato-cli": "^0.42.0"\n  }\n}',
    ],
    [
      "the final newline of one line, which gets 2 spaces",
      '{ "devDependencies": { "vitest": "^4.0.0" } }\n',
      '{\n  "devDependencies": {\n    "gato-cli": "^0.42.0",\n    "vitest": "^4.0.0"\n  }\n}\n',
    ],
  ])("keeps %s", (_name, before, after) => {
    expect(addCliDependency(before, "0.42.0")).toBe(after);
  });

  it.each([
    ["devDependencies", '{ "devDependencies": { "gato-cli": "^0.20.0" } }'],
    ["dependencies", '{ "dependencies": { "gato-cli": "^0.20.0" } }'],
    ["devDependencies as *", '{ "devDependencies": { "gato-cli": "*" } }'],
  ])("adds nothing when gato-cli is in %s", (_name, raw) => {
    expect(addCliDependency(raw, "0.42.0")).toBeNull();
  });

  it.each([
    [
      "conflict markers",
      '{\n  "devDependencies": {\n<<<<<<< project\n    "yaml": "^9.0.0"\n=======\n    "yaml": "^2.1.0"\n>>>>>>> v0.2.0\n  }\n}\n',
    ],
    ["text that is not JSON", "{ not json"],
    ["an empty file", ""],
    ["a JSON array", "[]"],
    ["JSON null", "null"],
  ])("adds nothing to %s", (_name, raw) => {
    expect(addCliDependency(raw, "0.42.0")).toBeNull();
  });

  const names = fc.constantFrom(
    "@types/node",
    "eslint",
    "fast-check",
    "husky",
    "vitest",
  );

  test.prop([
    fc.dictionary(names, fc.constant("^1.0.0")),
    fc.constantFrom<string | number>(2, 4, "\t"),
    fc.constantFrom("", "\n"),
  ])(
    "changes only the entry and adds it once",
    (devDependencies, indent, end) => {
      const raw = `${JSON.stringify({ name: "acme", devDependencies }, null, indent)}${end}`;
      const added = addCliDependency(raw, "0.42.0") as string;
      expect(JSON.parse(added)).toEqual({
        name: "acme",
        devDependencies: { ...devDependencies, "gato-cli": "^0.42.0" },
      });
      expect(added.endsWith("\n")).toBe(end === "\n");
      expect(addCliDependency(added, "0.42.0")).toBeNull();
    },
  );
});

describe("removeCliDependency", () => {
  it.each([
    [
      "a package.json without the entry",
      '{\n  "devDependencies": {\n    "vitest": "^4.0.0"\n  }\n}\n',
    ],
    ["a package.json without dependencies", '{\n  "name": "acme"\n}\n'],
    ["a JSON array", "[]"],
    ["JSON null", "null"],
    ["a JSON string", '"gato-cli"'],
    ["text that is not JSON", "{ not json"],
  ])("gives null for %s", (_name, raw) => {
    expect(removeCliDependency(raw)).toBeNull();
  });

  it("takes the entry out of both sections and keeps the rest", () => {
    expect(
      removeCliDependency(
        '{\n  "dependencies": {\n    "gato-cli": "*",\n    "zod": "^4.3.6"\n  },\n  "devDependencies": {\n    "gato-cli": "^0.42.0",\n    "vitest": "^4.0.0"\n  }\n}\n',
      ),
    ).toBe(
      '{\n  "dependencies": {\n    "zod": "^4.3.6"\n  },\n  "devDependencies": {\n    "vitest": "^4.0.0"\n  }\n}\n',
    );
  });
});
