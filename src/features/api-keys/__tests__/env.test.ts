import { checkEnv } from "@gatojs/env";
import { describe, expect, it } from "vitest";
import { envSchema } from "../env";

const EXAMPLE = "dev-only-api-key-pepper-change-me-0123456789";

const EXAMPLE_IN_STAGING_OR_PRODUCTION =
  "must not be the .env.example value in staging or production";

const validCore = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  SMTP_URL: "smtp://127.0.0.1:1025",
};

function parseIn(pepper: string, source: Record<string, string>) {
  return envSchema.safeParse({ API_KEY_PEPPER: pepper, ...source });
}

function issuesOf(result: ReturnType<typeof parseIn>) {
  return (result.error?.issues ?? []).map(({ path, message }) => ({
    path,
    message,
  }));
}

function parse(pepper: string | undefined, nodeEnv: string) {
  return envSchema.safeParse({ API_KEY_PEPPER: pepper, NODE_ENV: nodeEnv });
}

describe("envSchema api-keys", () => {
  it("odrzuca pepper krótszy niż 32 znaki", () => {
    expect(parse("a".repeat(31), "development").success).toBe(false);
  });

  it("przyjmuje pepper o 32 znakach", () => {
    expect(parse("a".repeat(32), "development").success).toBe(true);
  });

  it("odrzuca brak peppera", () => {
    expect(parse(undefined, "development").success).toBe(false);
  });

  it("w produkcji odrzuca wartość przykładową", () => {
    const result = parse(EXAMPLE, "production");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["API_KEY_PEPPER"]);
  });

  it("w produkcji przyjmuje własny pepper", () => {
    expect(parse("q".repeat(40), "production").success).toBe(true);
  });

  it.each(["development", "test"])(
    "poza produkcją (%s) przyjmuje wartość przykładową",
    (nodeEnv) => {
      expect(parse(EXAMPLE, nodeEnv).success).toBe(true);
    },
  );

  it("zwraca tylko zmienne modułu, bez NODE_ENV", () => {
    expect(
      envSchema.parse({
        API_KEY_PEPPER: "q".repeat(40),
        NODE_ENV: "production",
      }),
    ).toStrictEqual({
      API_KEY_PEPPER: "q".repeat(40),
      API_RATE_LIMIT_PER_MINUTE: 300,
    });
  });
});

describe("envSchema api-keys: the example pepper follows TARGET_ENV", () => {
  it.each([
    ["TARGET_ENV=staging", { TARGET_ENV: "staging" }],
    ["TARGET_ENV=production", { TARGET_ENV: "production" }],
    ["TARGET_ENV=' Staging '", { TARGET_ENV: " Staging " }],
    [
      "TARGET_ENV=staging with NODE_ENV=development",
      { TARGET_ENV: "staging", NODE_ENV: "development" },
    ],
    [
      "TARGET_ENV=production with NODE_ENV=test",
      { TARGET_ENV: "production", NODE_ENV: "test" },
    ],
    ["unset TARGET_ENV with NODE_ENV=production", { NODE_ENV: "production" }],
  ])("%s rejects the .env.example pepper", (_, source) => {
    expect(issuesOf(parseIn(EXAMPLE, source))).toEqual([
      { path: ["API_KEY_PEPPER"], message: EXAMPLE_IN_STAGING_OR_PRODUCTION },
    ]);
  });

  it.each([
    [
      "TARGET_ENV=e2e with NODE_ENV=production",
      { TARGET_ENV: "e2e", NODE_ENV: "production" },
    ],
    [
      "TARGET_ENV=ci with NODE_ENV=production",
      { TARGET_ENV: "ci", NODE_ENV: "production" },
    ],
    ["TARGET_ENV=local", { TARGET_ENV: "local" }],
    ["TARGET_ENV=test", { TARGET_ENV: "test" }],
    ["nothing set", {}],
  ])("%s accepts the .env.example pepper", (_, source) => {
    expect(parseIn(EXAMPLE, source)).toStrictEqual({
      success: true,
      data: { API_KEY_PEPPER: EXAMPLE, API_RATE_LIMIT_PER_MINUTE: 300 },
    });
  });

  it("TARGET_ENV=staging accepts an own pepper and returns only the variables of the module", () => {
    expect(
      envSchema.parse({
        API_KEY_PEPPER: "q".repeat(40),
        TARGET_ENV: "staging",
        NODE_ENV: "production",
      }),
    ).toStrictEqual({
      API_KEY_PEPPER: "q".repeat(40),
      API_RATE_LIMIT_PER_MINUTE: 300,
    });
  });

  it("the startup check in staging reports the example pepper under API_KEY_PEPPER", () => {
    expect(
      checkEnv(
        { ...validCore, TARGET_ENV: "staging", API_KEY_PEPPER: EXAMPLE },
        [envSchema],
      ),
    ).toEqual({
      ok: false,
      issues: [
        { name: "API_KEY_PEPPER", message: EXAMPLE_IN_STAGING_OR_PRODUCTION },
      ],
    });
  });

  it("the startup check with an unknown TARGET_ENV reports TARGET_ENV instead of crashing", () => {
    expect(
      checkEnv({ ...validCore, TARGET_ENV: "prod", API_KEY_PEPPER: EXAMPLE }, [
        envSchema,
      ]),
    ).toEqual({
      ok: false,
      issues: expect.arrayContaining([
        {
          name: "TARGET_ENV",
          message: "must be one of local, test, e2e, ci, staging, production",
        },
      ]),
    });
  });
});

describe("envSchema api-keys: API_RATE_LIMIT_PER_MINUTE", () => {
  const withLimit = (limit: string | undefined) => ({
    API_KEY_PEPPER: "q".repeat(40),
    ...(limit === undefined ? {} : { API_RATE_LIMIT_PER_MINUTE: limit }),
  });

  it.each([
    [undefined, 300],
    ["", 300],
    ["   ", 300],
    ["1", 1],
    ["3", 3],
    ["300", 300],
    ["100000", 100_000],
  ])("reads %j as %i", (value, expected) => {
    expect(envSchema.parse(withLimit(value))).toStrictEqual({
      API_KEY_PEPPER: "q".repeat(40),
      API_RATE_LIMIT_PER_MINUTE: expected,
    });
  });

  it.each(["0", "-1", "1.5", "abc", "100001", "Infinity"])(
    "stops the start on %j and names the variable",
    (value) => {
      const result = checkEnv({ ...validCore, ...withLimit(value) }, [
        envSchema,
      ]);

      expect(result).toEqual({
        ok: false,
        issues: [
          { name: "API_RATE_LIMIT_PER_MINUTE", message: expect.any(String) },
        ],
      });
    },
  );
});
