import { describe, expect, it } from "vitest";
import { CORE_ENV_NAMES, coreEnvSchema } from "../index";

const everyVariableSet = {
  NODE_ENV: "development",
  TARGET_ENV: "local",
  DATABASE_URL: [
    "postgresql",
    "://",
    "postgres",
    ":",
    "postgres",
    "@",
    "localhost:5432/wa",
  ].join(""),
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  MAIL_PROVIDER: "smtp",
  SMTP_URL: "smtp://localhost:1025",
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  SMTP_USER: "user",
  SMTP_PASS: "pass",
  SMTP_SECURE: "false",
  EMAIL_FROM: "Gato <noreply@example.com>",
  AUTH_PUBLIC_SIGNUP: "false",
  MULTI_ORG: "false",
  ADMIN_IMPERSONATION: "false",
  IMPERSONATION_SESSION_SECONDS: "1800",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "admin-password",
  LOG_LEVEL: "info",
  LOG_FORMAT: "json",
  OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318",
  REDIS_URL: "redis://localhost:6379",
};

function without(source: Record<string, string>, names: string[]) {
  return Object.fromEntries(
    Object.entries(source).filter(([name]) => !names.includes(name)),
  );
}

describe("CORE_ENV_NAMES", () => {
  it("lists the core variables as a literal set", () => {
    expect([...CORE_ENV_NAMES].sort()).toEqual(
      [
        "ADMIN_EMAIL",
        "ADMIN_IMPERSONATION",
        "ADMIN_PASSWORD",
        "APP_URL",
        "AUTH_PUBLIC_SIGNUP",
        "BETTER_AUTH_SECRET",
        "CALL_LOG_RETENTION_DAYS",
        "DATABASE_URL",
        "EMAIL_FROM",
        "IMPERSONATION_NOTIFY",
        "IMPERSONATION_SESSION_SECONDS",
        "LOG_FORMAT",
        "LOG_LEVEL",
        "MAIL_MAX_MESSAGE_BYTES",
        "MAIL_PROVIDER",
        "MULTI_ORG",
        "NODE_ENV",
        "OTEL_EXPORTER_OTLP_ENDPOINT",
        "REDIS_URL",
        "SMTP_HOST",
        "SMTP_PASS",
        "SMTP_PORT",
        "SMTP_SECURE",
        "SMTP_URL",
        "SMTP_USER",
        "TARGET_ENV",
      ].sort(),
    );
  });

  it("does not contain RESEND_API_KEY, which the mail-resend module owns", () => {
    expect(CORE_ENV_NAMES).not.toContain("RESEND_API_KEY");
  });

  it("has no duplicates", () => {
    expect(new Set(CORE_ENV_NAMES).size).toBe(CORE_ENV_NAMES.length);
  });

  it("matches the union of keys the core schema outputs for a URL and a host mail setup", () => {
    const urlSetup = without(everyVariableSet, [
      "SMTP_HOST",
      "SMTP_PORT",
      "SMTP_USER",
      "SMTP_PASS",
      "SMTP_SECURE",
    ]);
    const hostSetup = without(everyVariableSet, ["SMTP_URL"]);
    const viaUrl = coreEnvSchema.safeParse(urlSetup);
    const viaHost = coreEnvSchema.safeParse(hostSetup);
    expect(viaUrl.success).toBe(true);
    expect(viaHost.success).toBe(true);
    const keys = new Set([
      ...Object.keys(viaUrl.data ?? {}),
      ...Object.keys(viaHost.data ?? {}),
    ]);
    expect([...keys].sort()).toEqual([...CORE_ENV_NAMES].sort());
  });

  it("names every variable the schema reads: an unknown variable is not output", () => {
    const hostSetup = without(everyVariableSet, ["SMTP_URL"]);
    const parsed = coreEnvSchema.parse({ ...hostSetup, SOMETHING_ELSE: "x" });
    expect(Object.keys(parsed)).not.toContain("SOMETHING_ELSE");
  });
});
