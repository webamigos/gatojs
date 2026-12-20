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
