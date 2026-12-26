import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  checkBuildEnv,
  checkEnv,
  parseEnv,
  verifyEnvOnStartup,
  type EnvSource,
} from "../index";

const core: EnvSource = {
  DATABASE_URL: "postgresql://localhost:5432/app",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "https://app.example.com",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  SMTP_URL: "smtp://mail.internal:587",
};

const owner = z.object({ SHARED: z.string().transform(Number) });
const reader = z.object({
  SHARED: z
    .string()
    .refine((value) => Number(value) >= 65536, "SHARED must be at least 65536"),
});
const readerWithoutOutput = reader.transform(() => ({}));
const other = z.object({
  OTHER: z.string().refine(() => false, "OTHER is bad"),
});

const TOO_LOW = { name: "SHARED", message: "SHARED must be at least 65536" };
const OTHER_IS_BAD = { name: "OTHER", message: "OTHER is bad" };
const BAD_APP_URL = { name: "APP_URL", message: "Invalid URL" };
const NO_MAIL_PROVIDER = {
  name: "MAIL_PROVIDER",
  message:
    "no mail provider configured for production: set SMTP_HOST, SMTP_URL or RESEND_API_KEY, or MAIL_PROVIDER=console to send no mail",
};

const refused = { ...core, SHARED: "1024" };
const bothOrders: [string, z.ZodType[]][] = [
  ["the owner of the variable first", [owner, reader]],
  ["the module that refuses it first", [reader, owner]],
];

describe("a variable that one module turns into a number and another refuses", () => {
  it.each(bothOrders)("is one issue of checkEnv, %s", (_order, modules) => {
    expect(checkEnv(refused, modules)).toEqual({
      ok: false,
      issues: [TOO_LOW],
    });
  });

  it.each(bothOrders)("is invalid in checkBuildEnv, %s", (_order, modules) => {
    expect(checkBuildEnv(refused, modules)).toEqual({
      invalid: [TOO_LOW],
      missing: [],
    });
  });

  it.each(bothOrders)("is named by parseEnv, %s", (_order, modules) => {
    expect(() => parseEnv(refused, modules)).toThrow(
      new Error(
        "Invalid environment variables: SHARED: SHARED must be at least 65536",
      ),
    );
  });

  it("stops the start with a report", () => {
    const io = { error: vi.fn(), warn: vi.fn(), exit: vi.fn() };

    verifyEnvOnStartup(refused, io, [owner, reader]);

    expect(io.error.mock.calls).toEqual([
      [
        "Invalid environment variables (1):\n- SHARED: SHARED must be at least 65536",
      ],
    ]);
    expect(io.exit.mock.calls).toEqual([[1]]);
    expect(io.warn).not.toHaveBeenCalled();
  });

  it("is reported once when two modules refuse it with one message", () => {
    expect(checkEnv(refused, [reader, owner, reader])).toEqual({
      ok: false,
      issues: [TOO_LOW],
    });
  });
});

describe("the problems reported next to it", () => {
  it("come in the order core, mail rules, modules", () => {
    const source = {
      ...refused,
      APP_URL: "not a url",
      SMTP_URL: undefined,
      TARGET_ENV: "production",
      OTHER: "x",
    };

    expect(checkEnv(source, [owner, reader, other])).toEqual({
      ok: false,
      issues: [BAD_APP_URL, NO_MAIL_PROVIDER, TOO_LOW, OTHER_IS_BAD],
    });
  });

  it("follow the order of the modules", () => {
    expect(
      checkEnv({ ...refused, OTHER: "x" }, [other, reader, owner]),
    ).toEqual({ ok: false, issues: [OTHER_IS_BAD, TOO_LOW] });
  });

  it("are split by checkBuildEnv into invalid and missing ones", () => {
    const source = {
      ...refused,
      APP_URL: "not a url",
      DATABASE_URL: undefined,
    };

    expect(checkBuildEnv(source, [owner, reader])).toEqual({
      invalid: [BAD_APP_URL, TOO_LOW],
      missing: [
        {
          name: "DATABASE_URL",
          message: "Invalid input: expected string, received undefined",
        },
      ],
    });
  });

  it("are all in the message of parseEnv", () => {
    expect(() =>
      parseEnv({ ...refused, APP_URL: "not a url" }, [owner, reader]),
    ).toThrow(
      new Error(
        "Invalid environment variables: APP_URL: Invalid URL; SHARED: SHARED must be at least 65536",
      ),
    );
  });
});

describe("a shared variable that both modules accept", () => {
  it.each([
    ["the owner first", [owner, readerWithoutOutput]],
    ["the owner last", [readerWithoutOutput, owner]],
  ])("has the value of its owner next to the core values, %s", (_, modules) => {
    const source = { ...core, SHARED: "65536", MULTI_ORG: "true" };

    const result = checkEnv(source, modules);

    expect(result).toMatchObject({
      ok: true,
      env: {
        SHARED: 65536,
        MULTI_ORG: true,
        APP_URL: "https://app.example.com",
        TARGET_ENV: "local",
      },
    });
    expect(parseEnv(source, modules)).toMatchObject({
      SHARED: 65536,
      MULTI_ORG: true,
    });
    expect(checkBuildEnv(source, modules)).toEqual({
      invalid: [],
      missing: [],
    });
  });
});
