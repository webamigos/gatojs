import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertProjectName, projectNameProblem } from "../project-name.js";

const CWD = "/work/projects";
const RULE =
  "use lowercase letters, digits and hyphens, start with a letter, 2-50 characters";

describe("projectNameProblem", () => {
  it.each(["shop-app", "ab", "good-name", "a1-b2", `a${"b".repeat(49)}`])(
    "%j has no problem",
    (target) => {
      expect(projectNameProblem(CWD, target)).toBeNull();
    },
  );

  it("names the problem and suggests a fix for Shop App", () => {
    expect(projectNameProblem(CWD, "Shop App")).toBe(
      `Project name "Shop App": ${RULE}\nTry: shop-app`,
    );
  });

  it.each([
    ["My_App", "my-app"],
    ["UPPER", "upper"],
    ["123app", "app"],
    [`a${"b".repeat(50)}`, `a${"b".repeat(49)}`],
  ])("%j suggests %j", (target, suggestion) => {
    expect(projectNameProblem(CWD, target)).toBe(
      `Project name "${target}": ${RULE}\nTry: ${suggestion}`,
    );
  });

  it.each(["a", "1", "_-_"])(
    "%j has a problem without a suggestion",
    (target) => {
      expect(projectNameProblem(CWD, target)).toBe(
        `Project name "${target}": ${RULE}`,
      );
    },
  );

  it("checks only the last path segment", () => {
    expect(projectNameProblem(CWD, "Nested Dir/shop-app")).toBeNull();
    expect(projectNameProblem(CWD, "apps/Bad Dir")).toBe(
      `Project name "Bad Dir": ${RULE}\nTry: bad-dir`,
    );
  });

  it(". is checked by the name of the cwd", () => {
    expect(projectNameProblem("/work/acme-crm", ".")).toBeNull();
    expect(projectNameProblem("/work/Bad Dir", ".")).toBe(
      `Project name "Bad Dir": ${RULE}\nTry: bad-dir`,
    );
  });

  test.prop([fc.stringMatching(/^[a-z][a-z0-9-]{1,49}$/)])(
    "every name that follows the rule has no problem",
    (name) => {
      expect(projectNameProblem(CWD, name)).toBeNull();
    },
  );

  test.prop([
    fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/),
    fc.constantFrom("A", "Z", " ", "_", ".", "ł"),
    fc.stringMatching(/^[a-z0-9-]{0,20}$/),
  ])(
    "a name with a character outside the rule always has a problem that quotes it",
    (head, bad, tail) => {
      const name = `${head}${bad}${tail}`;
      expect(
        projectNameProblem(CWD, name)?.startsWith(
          `Project name "${name}": ${RULE}`,
        ),
      ).toBe(true);
    },
  );
});

describe("assertProjectName", () => {
  it("still throws the project-name message", () => {
    expect(() => assertProjectName(CWD, "Shop App")).toThrow(
      new Error(`Project name "Shop App": ${RULE}\nTry: shop-app`),
    );
  });

  it("does not throw for a good name", () => {
    expect(() => assertProjectName(CWD, "good-name")).not.toThrow();
  });
});

describe("the project name given apart from the folder", () => {
  it("a given name is checked instead of the folder", () => {
    expect(projectNameProblem(CWD, "Shop App", "acme-portal")).toBeNull();
    expect(projectNameProblem(CWD, "shop-app", "Bad_Name")).toBe(
      `Project name "Bad_Name": ${RULE}\nTry: bad-name`,
    );
  });

  it("a given name is checked whole, not by its last path segment", () => {
    expect(projectNameProblem(CWD, "shop-app", "apps/web")).toBe(
      `Project name "apps/web": ${RULE}\nTry: apps-web`,
    );
  });

  it("an empty name is a problem, not a missing name", () => {
    expect(projectNameProblem(CWD, "shop-app", "")).toBe(
      `Project name "": ${RULE}`,
    );
  });

  it.each([null, undefined])("the name %j checks the folder", (name) => {
    expect(projectNameProblem(CWD, "shop-app", name)).toBeNull();
    expect(projectNameProblem(CWD, "Shop App", name)).toBe(
      `Project name "Shop App": ${RULE}\nTry: shop-app`,
    );
  });

  it("assertProjectName throws for the given name and accepts any folder with a good one", () => {
    expect(() => assertProjectName(CWD, "shop-app", "Bad_Name")).toThrow(
      new Error(`Project name "Bad_Name": ${RULE}\nTry: bad-name`),
    );
    expect(() =>
      assertProjectName(CWD, "Shop App", "acme-portal"),
    ).not.toThrow();
    expect(() => assertProjectName(CWD, "Shop App", null)).toThrow(
      new Error(`Project name "Shop App": ${RULE}\nTry: shop-app`),
    );
  });

  test.prop([
    fc.stringMatching(/^[a-z][a-z0-9-]{1,49}$/),
    fc.stringMatching(/^[A-Z][A-Za-z0-9 _]{0,20}$/),
  ])("a valid name has no problem in any folder", (name, folder) => {
    expect(projectNameProblem(CWD, folder, name)).toBeNull();
  });
});
