import { fc, test } from "@fast-check/vitest";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  checkEnv,
  coreEnvSchema,
  formatEnvReport,
  resolveTargetEnv,
  TARGET_ENVS,
  type EnvSource,
  type TargetEnv,
} from "../index";

const UNKNOWN_TARGET_ENV_MESSAGE =
  "must be one of local, test, e2e, ci, staging, production";

const UNKNOWN_TARGET_ENV_ERROR =
  "TARGET_ENV: must be one of local, test, e2e, ci, staging, production";

const ALLOWED = [
  "local",
  "test",
  "e2e",
  "ci",
  "staging",
  "production",
] as const;

const DERIVED_FROM_NODE_ENV = {
  development: "local",
  test: "test",
  production: "production",
} as const;

const validCore = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  SMTP_URL: "smtp://localhost:1025",
};

function checkedTargetEnv(source: EnvSource): unknown {
  const result = checkEnv({ ...validCore, ...source }, []);
  if (!result.ok) {
    throw new Error(formatEnvReport(result.issues));
  }
  return result.env.TARGET_ENV;
}

describe("TARGET_ENVS", () => {
  it("lists the six environments in order", () => {
    expect(TARGET_ENVS).toEqual([
      "local",
      "test",
      "e2e",
      "ci",
      "staging",
      "production",
    ]);
  });

  it("types TargetEnv as the union of the six environments", () => {
    expectTypeOf<TargetEnv>().toEqualTypeOf<
      "local" | "test" | "e2e" | "ci" | "staging" | "production"
    >();
  });
});

describe("resolveTargetEnv: derivation from NODE_ENV when unset", () => {
  it.each([
    ["NODE_ENV=development", { NODE_ENV: "development" }, "local"],
    ["NODE_ENV=test", { NODE_ENV: "test" }, "test"],
    ["NODE_ENV=production", { NODE_ENV: "production" }, "production"],
    ["an empty source", {}, "local"],
    [
      "both keys present but undefined",
      { NODE_ENV: undefined, TARGET_ENV: undefined },
      "local",
    ],
  ] as const)("%s → %s", (_case, source, expected) => {
    expect(resolveTargetEnv(source)).toBe(expected);
  });
});

describe("resolveTargetEnv: explicit value", () => {
  it.each(ALLOWED)("%s on its own → itself", (value) => {
    expect(resolveTargetEnv({ TARGET_ENV: value })).toBe(value);
  });

  it("trims and lower-cases: ' Staging ' → staging", () => {
    expect(resolveTargetEnv({ TARGET_ENV: " Staging " })).toBe("staging");
  });

  it("lower-cases: CI → ci", () => {
    expect(resolveTargetEnv({ TARGET_ENV: "CI" })).toBe("ci");
  });

  it("trims a tab and a newline around the value", () => {
    expect(resolveTargetEnv({ TARGET_ENV: "\tlocal\n" })).toBe("local");
  });

  it("an explicit e2e wins over NODE_ENV=production", () => {
    expect(
      resolveTargetEnv({ TARGET_ENV: "e2e", NODE_ENV: "production" }),
    ).toBe("e2e");
  });

  it("an explicit production wins over NODE_ENV=development", () => {
    expect(
      resolveTargetEnv({ TARGET_ENV: "production", NODE_ENV: "development" }),
    ).toBe("production");
  });

  it("an explicit staging wins over NODE_ENV=test", () => {
    expect(resolveTargetEnv({ TARGET_ENV: "staging", NODE_ENV: "test" })).toBe(
      "staging",
    );
  });
});

describe("resolveTargetEnv: blank is unset", () => {
  it("empty TARGET_ENV with NODE_ENV=production → production", () => {
    expect(resolveTargetEnv({ TARGET_ENV: "", NODE_ENV: "production" })).toBe(
      "production",
    );
  });

  it("whitespace-only TARGET_ENV with NODE_ENV=test → test", () => {
    expect(resolveTargetEnv({ TARGET_ENV: "   ", NODE_ENV: "test" })).toBe(
      "test",
    );
  });

  it("empty TARGET_ENV without NODE_ENV → local", () => {
    expect(resolveTargetEnv({ TARGET_ENV: "" })).toBe("local");
  });
});

describe("resolveTargetEnv: unknown value", () => {
  it.each(["prod", "development", "dev", "stage", "e 2e", "local,ci"])(
    "%j throws the allowed-values message",
    (value) => {
      expect(() => resolveTargetEnv({ TARGET_ENV: value })).toThrow(
        new Error(UNKNOWN_TARGET_ENV_ERROR),
      );
    },
  );

  it("an unknown value is not replaced by the NODE_ENV derivation", () => {
    expect(() =>
      resolveTargetEnv({ TARGET_ENV: "prod", NODE_ENV: "production" }),
    ).toThrow(new Error(UNKNOWN_TARGET_ENV_ERROR));
  });

  test.prop([
    fc
      .string({ minLength: 1, maxLength: 20 })
      .filter(
        (value) =>
          value.trim() !== "" &&
          !(ALLOWED as readonly string[]).includes(value.trim().toLowerCase()),
      ),
  ])("any other non-blank value throws the allowed-values message", (value) => {
    expect(() => resolveTargetEnv({ TARGET_ENV: value })).toThrow(
      new Error(UNKNOWN_TARGET_ENV_ERROR),
    );
  });
});

describe("resolveTargetEnv: properties", () => {
  const whitespace = fc.stringMatching(/^[ \t\n\r]{0,4}$/);

  const randomlyCased = fc.constantFrom(...ALLOWED).chain((value) =>
    fc.tuple(
      fc.constant(value),
      fc.array(fc.boolean(), {
        minLength: value.length,
        maxLength: value.length,
      }),
    ),
  );

  test.prop([
    randomlyCased,
    whitespace,
    whitespace,
    fc.constantFrom("development", "test", "production", undefined),
  ])(
    "any allowed value with surrounding whitespace and any casing resolves to that value, whatever NODE_ENV says",
    ([value, upper], before, after, nodeEnv) => {
      const cased = [...value]
        .map((char, index) => (upper[index] ? char.toUpperCase() : char))
        .join("");

      expect(
        resolveTargetEnv({
          TARGET_ENV: `${before}${cased}${after}`,
          NODE_ENV: nodeEnv,
        }),
      ).toBe(value);
    },
  );

  test.prop([
    whitespace,
    fc.constantFrom("development", "test", "production" as const),
  ])(
    "a whitespace-only TARGET_ENV resolves as if it were unset",
    (blank, nodeEnv) => {
      expect(resolveTargetEnv({ TARGET_ENV: blank, NODE_ENV: nodeEnv })).toBe(
        DERIVED_FROM_NODE_ENV[nodeEnv],
      );
    },
  );
});

describe("checkEnv: TARGET_ENV", () => {
  it.each([
    [{ NODE_ENV: "development" }, "local"],
    [{ NODE_ENV: "test" }, "test"],
    [{ NODE_ENV: "production" }, "production"],
    [{}, "local"],
  ] as const)("unset with %j → %s", (source, expected) => {
    expect(checkedTargetEnv(source)).toBe(expected);
  });

  it("exposes TARGET_ENV=staging as staging", () => {
    expect(checkedTargetEnv({ TARGET_ENV: "staging" })).toBe("staging");
  });

  it.each(ALLOWED)("exposes TARGET_ENV=%s unchanged", (value) => {
    expect(checkedTargetEnv({ TARGET_ENV: value })).toBe(value);
  });

  it("trims and lower-cases ' PRODUCTION '", () => {
    expect(checkedTargetEnv({ TARGET_ENV: " PRODUCTION " })).toBe("production");
  });

  it("lower-cases CI", () => {
    expect(checkedTargetEnv({ TARGET_ENV: "CI" })).toBe("ci");
  });

  it("an explicit e2e wins over NODE_ENV=production", () => {
    expect(
      checkedTargetEnv({ TARGET_ENV: "e2e", NODE_ENV: "production" }),
    ).toBe("e2e");
  });

  it("an explicit local wins over NODE_ENV=test", () => {
    expect(checkedTargetEnv({ TARGET_ENV: "local", NODE_ENV: "test" })).toBe(
      "local",
    );
  });

  it("an empty TARGET_ENV with NODE_ENV=production → production", () => {
    expect(checkedTargetEnv({ TARGET_ENV: "", NODE_ENV: "production" })).toBe(
      "production",
    );
  });

  it("a whitespace-only TARGET_ENV with NODE_ENV=test → test", () => {
    expect(checkedTargetEnv({ TARGET_ENV: "   ", NODE_ENV: "test" })).toBe(
      "test",
    );
  });

  it("TARGET_ENV=prod is the only issue, with the allowed values listed", () => {
    expect(checkEnv({ ...validCore, TARGET_ENV: "prod" }, [])).toEqual({
      ok: false,
      issues: [{ name: "TARGET_ENV", message: UNKNOWN_TARGET_ENV_MESSAGE }],
    });
  });

  it("an unknown value with NODE_ENV=production is still reported, not derived", () => {
    expect(
      checkEnv(
        { ...validCore, TARGET_ENV: "Prod ", NODE_ENV: "production" },
        [],
      ),
    ).toEqual({
      ok: false,
      issues: [{ name: "TARGET_ENV", message: UNKNOWN_TARGET_ENV_MESSAGE }],
    });
  });

  it("formats the unknown value as the env report line", () => {
    const result = checkEnv({ ...validCore, TARGET_ENV: "prod" }, []);

    expect(result.ok ? "" : formatEnvReport(result.issues)).toBe(
      `Invalid environment variables (1):\n- ${UNKNOWN_TARGET_ENV_ERROR}`,
    );
  });

  it("coreEnvSchema on its own resolves TARGET_ENV", () => {
    expect(
      coreEnvSchema.parse({ ...validCore, NODE_ENV: "test" }),
    ).toMatchObject({ TARGET_ENV: "test" });
  });

  it("types env.TARGET_ENV as TargetEnv", () => {
    const result = checkEnv(validCore, []);
    if (result.ok) {
      expectTypeOf(result.env.TARGET_ENV).toEqualTypeOf<TargetEnv>();
    }
  });
});
