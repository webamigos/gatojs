import { checkEnv, parseEnv, type EnvCheck } from "@gatojs/env";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled({
    default: {
      modules: {
        ...optionalModulesOff(
          "api-keys",
          "encryption",
          "jobs",
          "mail-resend",
          "mail-ses",
          "storage",
          "uploads",
          "webhooks",
        ),
        devtools: { enabled: false },
      },
    },
  });
});

import { moduleEnvSchemas } from "@/server-registry.generated";

const INSECURE_APP_URL = {
  name: "APP_URL",
  message:
    "must be an https origin, or http://localhost, http://127.0.0.1 or http://[::1] with any port, while the mcp module is enabled",
};

const CORE = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "https://app.example.com",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  SMTP_URL: "smtp://127.0.0.1:1025",
};

function check(source: Record<string, string> = {}): EnvCheck {
  return checkEnv({ ...CORE, ...source }, moduleEnvSchemas);
}

function issueNames(result: EnvCheck): string[] {
  return result.ok ? [] : result.issues.map(({ name }) => name);
}

function parsed(source: Record<string, string> = {}): Record<string, unknown> {
  return parseEnv(
    { ...CORE, ...source },
    moduleEnvSchemas,
  ) as unknown as Record<string, unknown>;
}

describe("APP_URL while the mcp module is enabled", () => {
  it.each([
    "https://app.example.com",
    "https://app.example.com/",
    "http://localhost:3000",
    "http://localhost",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("accepts %s", (appUrl) => {
    expect(issueNames(check({ APP_URL: appUrl }))).toEqual([]);
  });

  it.each([
    "http://example.com",
    "http://localhost.evil.example",
    "http://127.0.0.1.evil.example",
    "http://localhost@evil.example",
    "http://evil.example/localhost",
    "http://10.0.0.5:3000",
    "https://app.example.com/?x=1",
    "https://app.example.com/#x",
  ])("refuses %s and names APP_URL", (appUrl) => {
    expect(check({ APP_URL: appUrl })).toEqual({
      ok: false,
      issues: [INSECURE_APP_URL],
    });
  });

  it("does not repeat a password that is part of APP_URL", () => {
    const addressWithPassword = [
      "https://admin",
      "hunter2@app.example.com",
    ].join(":");

    expect(check({ APP_URL: addressWithPassword })).toEqual({
      ok: false,
      issues: [INSECURE_APP_URL],
    });
  });

  test.prop([fc.domain(), fc.integer({ min: 1, max: 65_535 })])(
    "refuses http for every public domain",
    (domain, port) => {
      expect(
        issueNames(check({ APP_URL: `http://${domain}:${port}` })),
      ).toEqual(["APP_URL"]);
      expect(
        issueNames(check({ APP_URL: `http://localhost.${domain}:${port}` })),
      ).toEqual(["APP_URL"]);
    },
  );
});

describe("MCP_ALLOWED_ORIGINS", () => {
  it.each([
    ["", []],
    ["   ", []],
    ["https://claude.ai", ["https://claude.ai"]],
    [
      " https://claude.ai , http://localhost:6274 ,",
      ["https://claude.ai", "http://localhost:6274"],
    ],
  ])("reads %j as a list", (value, origins) => {
    expect(parsed({ MCP_ALLOWED_ORIGINS: value }).MCP_ALLOWED_ORIGINS).toEqual(
      origins,
    );
  });

  it("is an empty list when it is not set", () => {
    expect(parsed().MCP_ALLOWED_ORIGINS).toEqual([]);
  });

  it.each([
    "*",
    "null",
    "claude.ai",
    "https://*.example.com",
    "https://app.*.example.com",
    "https://claude.ai/path",
    "https://claude.ai https://evil.example",
    "javascript:alert(1)",
    "https://claude.ai,*",
  ])("refuses %s and names the variable", (value) => {
    expect(issueNames(check({ MCP_ALLOWED_ORIGINS: value }))).toEqual([
      "MCP_ALLOWED_ORIGINS",
    ]);
  });

  test.prop([
    fc.uniqueArray(
      fc.tuple(
        fc.constantFrom("https", "http"),
        fc.domain(),
        fc.integer({ min: 1024, max: 65_535 }),
      ),
      { minLength: 1, maxLength: 5 },
    ),
    fc.constantFrom(",", ", ", " , ", ",,"),
  ])("keeps every origin in its order", (parts, separator) => {
    const origins = parts.map(
      ([scheme, domain, port]) => `${scheme}://${domain}:${port}`,
    );

    expect(
      parsed({ MCP_ALLOWED_ORIGINS: origins.join(separator) })
        .MCP_ALLOWED_ORIGINS,
    ).toEqual(origins);
  });
});

describe("MCP_RATE_LIMIT_PER_MINUTE", () => {
  it.each([
    [{}, 120],
    [{ MCP_RATE_LIMIT_PER_MINUTE: "" }, 120],
    [{ MCP_RATE_LIMIT_PER_MINUTE: "1" }, 1],
    [{ MCP_RATE_LIMIT_PER_MINUTE: "300" }, 300],
  ])("reads %j as %i", (source, limit) => {
    expect(parsed(source).MCP_RATE_LIMIT_PER_MINUTE).toBe(limit);
  });

  it.each(["0", "-1", "1.5", "many", "Infinity"])("refuses %s", (value) => {
    expect(issueNames(check({ MCP_RATE_LIMIT_PER_MINUTE: value }))).toEqual([
      "MCP_RATE_LIMIT_PER_MINUTE",
    ]);
  });
});
