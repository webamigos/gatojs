// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { readJobsEnv } from "../../env";
import { describeStartupError } from "../startup-error";

const REQUIRED_MESSAGE =
  "REDIS_URL is required when the jobs module is enabled";

function zodError(
  issues: { path: (string | number)[]; message: string }[],
): ZodError {
  return new ZodError(
    issues.map(({ path, message }) => ({ code: "custom", path, message })),
  );
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

describe("describeStartupError with a ZodError", () => {
  it("describes the missing REDIS_URL from the real env schema", () => {
    const error = thrownBy(() => readJobsEnv({}));

    expect(describeStartupError(error)).toBe(
      `Invalid environment variables (1):\n- REDIS_URL: ${REQUIRED_MESSAGE}`,
    );
  });

  it("counts two issues and keeps their order", () => {
    const error = zodError([
      { path: ["B_SECOND_KEY"], message: "second problem" },
      { path: ["A_FIRST_KEY"], message: "first problem" },
    ]);

    expect(describeStartupError(error)).toBe(
      "Invalid environment variables (2):\n- B_SECOND_KEY: second problem\n- A_FIRST_KEY: first problem",
    );
  });

  it("joins a nested path with dots", () => {
    const error = zodError([{ path: ["a", "b"], message: "bad" }]);

    expect(describeStartupError(error)).toBe(
      "Invalid environment variables (1):\n- a.b: bad",
    );
  });

  it("joins a numeric path segment with dots", () => {
    const error = zodError([{ path: ["list", 2, "name"], message: "bad" }]);

    expect(describeStartupError(error)).toBe(
      "Invalid environment variables (1):\n- list.2.name: bad",
    );
  });

  it("labels an empty path as (env)", () => {
    const error = zodError([{ path: [], message: "whole env is wrong" }]);

    expect(describeStartupError(error)).toBe(
      "Invalid environment variables (1):\n- (env): whole env is wrong",
    );
  });

  it("does not fall back to the raw ZodError message", () => {
    const error = zodError([{ path: ["KEY"], message: "bad" }]);

    expect(describeStartupError(error)).not.toBe(error.message);
  });

  test.prop([
    fc.array(
      fc.record({
        path: fc.array(fc.stringMatching(/^[A-Z_]{1,8}$/), {
          minLength: 1,
          maxLength: 3,
        }),
        message: fc.stringMatching(/^[a-z ]{1,12}$/),
      }),
      { minLength: 1, maxLength: 6 },
    ),
  ])("prints one line per issue under a header with the count", (issues) => {
    const lines = describeStartupError(zodError(issues)).split("\n");

    expect(lines[0]).toBe(`Invalid environment variables (${issues.length}):`);
    expect(lines).toHaveLength(issues.length + 1);
    expect(lines.slice(1).every((line) => line.startsWith("- "))).toBe(true);
  });
});

describe("describeStartupError with other values", () => {
  it("gives the message of a plain Error", () => {
    expect(describeStartupError(new Error("boom"))).toBe("boom");
  });

  it("gives the message of an Error subclass", () => {
    class CustomError extends Error {}

    expect(describeStartupError(new CustomError("custom boom"))).toBe(
      "custom boom",
    );
  });

  it("gives a string as it is", () => {
    expect(describeStartupError("plain")).toBe("plain");
  });

  it("gives a number as text", () => {
    expect(describeStartupError(42)).toBe("42");
  });

  it("gives null and undefined as text", () => {
    expect([
      describeStartupError(null),
      describeStartupError(undefined),
    ]).toEqual(["null", "undefined"]);
  });

  test.prop([fc.string({ minLength: 1 })])(
    "gives the message of any Error unchanged",
    (message) => {
      expect(describeStartupError(new Error(message))).toBe(message);
    },
  );

  test.prop([
    fc.oneof(
      fc.string(),
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.constant(undefined),
    ),
  ])("gives any primitive as its text", (value) => {
    expect(describeStartupError(value)).toBe(String(value));
  });
});
