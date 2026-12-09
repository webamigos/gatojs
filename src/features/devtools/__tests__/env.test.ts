// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { envSchema, readDevtoolsEnv } from "../env";

const MUST_BE_BOOLEAN = "must be one of true, false";

describe("readDevtoolsEnv", () => {
  it("reads an empty source as GATO_DEVTOOLS unset and SQL params off", () => {
    expect(readDevtoolsEnv({})).toStrictEqual({
      GATO_DEVTOOLS: undefined,
      GATO_DEVTOOLS_SQL_PARAMS: false,
    });
  });

  it("trims and lower-cases both variables", () => {
    expect(
      readDevtoolsEnv({
        GATO_DEVTOOLS: " TRUE ",
        GATO_DEVTOOLS_SQL_PARAMS: "true",
      }),
    ).toStrictEqual({ GATO_DEVTOOLS: true, GATO_DEVTOOLS_SQL_PARAMS: true });
  });

  it("reads GATO_DEVTOOLS=false as false, not as unset", () => {
    expect(readDevtoolsEnv({ GATO_DEVTOOLS: "false" })).toStrictEqual({
      GATO_DEVTOOLS: false,
      GATO_DEVTOOLS_SQL_PARAMS: false,
    });
  });

  it.each(["", "   "])("reads GATO_DEVTOOLS=%j as unset", (value) => {
    expect(readDevtoolsEnv({ GATO_DEVTOOLS: value })).toStrictEqual({
      GATO_DEVTOOLS: undefined,
      GATO_DEVTOOLS_SQL_PARAMS: false,
    });
  });

  it("reads a blank GATO_DEVTOOLS_SQL_PARAMS as false", () => {
    expect(readDevtoolsEnv({ GATO_DEVTOOLS_SQL_PARAMS: "" })).toStrictEqual({
      GATO_DEVTOOLS: undefined,
      GATO_DEVTOOLS_SQL_PARAMS: false,
    });
  });

  it("returns only the devtools variables", () => {
    expect(
      readDevtoolsEnv({ NODE_ENV: "production", TARGET_ENV: "local" }),
    ).toStrictEqual({
      GATO_DEVTOOLS: undefined,
      GATO_DEVTOOLS_SQL_PARAMS: false,
    });
  });

  it("throws for GATO_DEVTOOLS=yes", () => {
    expect(() => readDevtoolsEnv({ GATO_DEVTOOLS: "yes" })).toThrow(
      MUST_BE_BOOLEAN,
    );
  });

  it("throws for GATO_DEVTOOLS_SQL_PARAMS=yes", () => {
    expect(() => readDevtoolsEnv({ GATO_DEVTOOLS_SQL_PARAMS: "yes" })).toThrow(
      /GATO_DEVTOOLS_SQL_PARAMS/,
    );
  });

  it("defaults to process.env", () => {
    const previous = process.env.GATO_DEVTOOLS;
    process.env.GATO_DEVTOOLS = "false";
    try {
      expect(readDevtoolsEnv().GATO_DEVTOOLS).toBe(false);
    } finally {
      if (previous === undefined) {
        delete process.env.GATO_DEVTOOLS;
      } else {
        process.env.GATO_DEVTOOLS = previous;
      }
    }
  });
});

describe("envSchema", () => {
  it("reports GATO_DEVTOOLS=yes at the variable's path with the boolean message", () => {
    const result = envSchema.safeParse({ GATO_DEVTOOLS: "yes" });
    expect(result.success).toBe(false);
    expect(
      (result.error?.issues ?? []).map(({ path, message }) => ({
        path,
        message,
      })),
    ).toStrictEqual([{ path: ["GATO_DEVTOOLS"], message: MUST_BE_BOOLEAN }]);
  });

  it("reports GATO_DEVTOOLS_SQL_PARAMS=maybe at its own path", () => {
    const result = envSchema.safeParse({ GATO_DEVTOOLS_SQL_PARAMS: "maybe" });
    expect(result.success).toBe(false);
    expect((result.error?.issues ?? []).map(({ path }) => path)).toStrictEqual([
      ["GATO_DEVTOOLS_SQL_PARAMS"],
    ]);
  });
});

const padding = fc.stringMatching(/^[ \t]{0,3}$/);

describe("GATO_DEVTOOLS parsing invariants", () => {
  test.prop([
    padding,
    padding,
    fc.constantFrom("true", "TRUE", "True", "tRuE"),
  ])(
    "reads any padding and letter case of true as true",
    (before, after, word) => {
      expect(
        readDevtoolsEnv({ GATO_DEVTOOLS: `${before}${word}${after}` })
          .GATO_DEVTOOLS,
      ).toBe(true);
    },
  );

  test.prop([
    padding,
    padding,
    fc.constantFrom("false", "FALSE", "False", "fAlSe"),
  ])(
    "reads any padding and letter case of false as false",
    (before, after, word) => {
      expect(
        readDevtoolsEnv({ GATO_DEVTOOLS: `${before}${word}${after}` })
          .GATO_DEVTOOLS,
      ).toBe(false);
    },
  );

  test.prop([
    fc
      .stringMatching(/^[a-z0-9]{1,8}$/)
      .filter((word) => word !== "true" && word !== "false"),
  ])("rejects any other word", (word) => {
    expect(() => readDevtoolsEnv({ GATO_DEVTOOLS: word })).toThrow(
      MUST_BE_BOOLEAN,
    );
  });
});
