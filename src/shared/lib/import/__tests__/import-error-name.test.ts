import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { codedError } from "@/shared/lib/commands/command-errors";
import { DomainError } from "@/shared/utils/error-handling";
import { importErrorName } from "../import-error-name";

class HistoryExistsError extends DomainError {
  name = "HistoryExistsError";
}

const MESSAGES = {
  core: { errors: { "invalid-input": "Invalid input" } },
  workflows: {
    title: "Workflows",
    errors: { "history-exists": "History exists", group: { a: "x" } },
  },
};

function domainErrorWithCode(code: string): DomainError {
  return new DomainError("row 17 failed", { code });
}

const NOT_IN_A_CODE = fc.constantFrom(
  " ",
  "@",
  "A",
  "Z",
  "_",
  "/",
  ":",
  "ł",
  "\n",
);

const withoutSeparator = fc.string().filter((value) => !value.includes("."));

const withABadCharacterAfterTheSeparator = fc
  .tuple(fc.string(), fc.string(), NOT_IN_A_CODE, fc.string())
  .map(([prefix, before, bad, after]) => `${prefix}.${before}${bad}${after}`);

describe("importErrorName", () => {
  it("shows a domain error with its declared code after its name", () => {
    expect(
      importErrorName(
        new DomainError("x", { code: "workflows.history-exists" }),
        MESSAGES,
      ),
    ).toBe("DomainError workflows.history-exists");
  });

  it("shows the code of a core error made by codedError", () => {
    expect(importErrorName(codedError("core.invalid-input"), MESSAGES)).toBe(
      "DomainError core.invalid-input",
    );
  });

  it("shows only the name of a domain error without a code", () => {
    expect(importErrorName(new DomainError("cannot save 4711"), MESSAGES)).toBe(
      "DomainError",
    );
  });

  it.each([
    "anna@example.com",
    "has space",
    "UPPER.Case",
    "",
    "workflows",
    "workflows.History-exists",
    "workflows.history exists",
    "workflows.",
    "workflows.history--exists",
    "workflows.anna@example.com",
  ])("hides a domain error code %j that is not a declared shape", (code) => {
    expect(importErrorName(domainErrorWithCode(code), MESSAGES)).toBe(
      "DomainError",
    );
  });

  it("shows a subclass of a domain error by its own name and its code", () => {
    expect(
      importErrorName(
        new HistoryExistsError("x", { code: "workflows.history-exists" }),
        MESSAGES,
      ),
    ).toBe("HistoryExistsError workflows.history-exists");
  });

  it("hides the code of a subclass of a domain error that is not a declared shape", () => {
    expect(
      importErrorName(
        new HistoryExistsError("x", { code: "Confidential 4711" }),
        MESSAGES,
      ),
    ).toBe("HistoryExistsError");
  });

  it.each([
    ["P2002", "PrismaClientKnownRequestError P2002"],
    ["P2003", "PrismaClientKnownRequestError P2003"],
  ])("shows a Prisma request error with its code %s", (code, expected) => {
    const error = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed",
      { code, clientVersion: "7.0.0" },
    );

    expect(importErrorName(error, MESSAGES)).toBe(expected);
  });

  it("shows only the name of a plain error with a code of the declared shape", () => {
    const error = Object.assign(new Error("boom"), {
      code: "workflows.history-exists",
    });

    expect(importErrorName(error, MESSAGES)).toBe("Error");
  });

  it("shows only the name of a plain error named like a domain error", () => {
    const error = Object.assign(new Error("boom"), {
      name: "DomainError",
      code: "workflows.history-exists",
    });

    expect(importErrorName(error, MESSAGES)).toBe("DomainError");
  });

  it("shows only the name of a TypeError with a code of the declared shape", () => {
    const error = Object.assign(new TypeError("boom"), {
      code: "core.invalid-input",
    });

    expect(importErrorName(error, MESSAGES)).toBe("TypeError");
  });

  it("names a rejection that is not an error unknown", () => {
    expect(
      importErrorName(
        { name: "DomainError", code: "core.invalid-input" },
        MESSAGES,
      ),
    ).toBe("unknown");
  });

  test.prop([fc.oneof(withoutSeparator, withABadCharacterAfterTheSeparator)])(
    "never shows a domain error code that is not a declared shape",
    (code) => {
      expect(importErrorName(domainErrorWithCode(code), MESSAGES)).toBe(
        "DomainError",
      );
    },
  );

  test.prop([fc.oneof(withoutSeparator, withABadCharacterAfterTheSeparator)])(
    "never shows such a code for a subclass of a domain error",
    (code) => {
      expect(
        importErrorName(new HistoryExistsError("x", { code }), MESSAGES),
      ).toBe("HistoryExistsError");
    },
  );
  it.each([
    "workflows.acme-payroll",
    "john.doe",
    "workflows.title",
    "workflows.group",
    "workflows.constructor",
    "users.history-exists",
  ])(
    "hides a code %j of the right shape that has no string message under errors",
    (code) => {
      expect(importErrorName(codedError(code), MESSAGES)).toBe("DomainError");
    },
  );

  it("hides a code of the right shape on a subclass when it has no message", () => {
    expect(
      importErrorName(
        new HistoryExistsError("x", { code: "workflows.acme-payroll" }),
        MESSAGES,
      ),
    ).toBe("HistoryExistsError");
  });

  it("hides a declared code when the messages are empty", () => {
    expect(importErrorName(codedError("workflows.history-exists"), {})).toBe(
      "DomainError",
    );
  });

  it.each([
    ["the errors of the namespace are null", { workflows: { errors: null } }],
    ["the namespace is null", { workflows: null }],
  ])("hides a declared code when %s", (_what, messages) => {
    expect(
      importErrorName(codedError("workflows.history-exists"), messages),
    ).toBe("DomainError");
  });

  it("hides a code that has a message but breaks the shape", () => {
    expect(
      importErrorName(codedError("workflows.Upper"), {
        workflows: { errors: { Upper: "x" } },
      }),
    ).toBe("DomainError");
  });

  test.prop([
    fc
      .stringMatching(/^[a-z]+(-[a-z]+)*$/)
      .filter((name) => name !== "history-exists"),
  ])(
    "never shows a code of the right shape in a namespace that has no message for it",
    (name) => {
      expect(importErrorName(codedError(`workflows.${name}`), MESSAGES)).toBe(
        "DomainError",
      );
    },
  );
});
