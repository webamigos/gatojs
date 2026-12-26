import { checkBuildEnv, checkEnv } from "@gatojs/env";
import { describe, expect, it } from "vitest";
import { envSchema as jobsEnvSchema } from "@/features/jobs/env";
import { envSchema as webhooksEnvSchema } from "../env";

const TOO_LOW = {
  name: "JOBS_MAX_ENVELOPE_BYTES",
  message: "webhooks: JOBS_MAX_ENVELOPE_BYTES must be at least 65536",
};

function sourceWith(envelopeBytes: string | undefined) {
  return {
    DATABASE_URL: "postgresql://localhost:5432/app",
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com",
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    SMTP_URL: "smtp://mail.internal:587",
    REDIS_URL: "redis://cache.internal:6379",
    JOBS_MAX_ENVELOPE_BYTES: envelopeBytes,
  };
}

describe.each([
  ["jobs before webhooks", [jobsEnvSchema, webhooksEnvSchema]],
  ["webhooks before jobs", [webhooksEnvSchema, jobsEnvSchema]],
])("the environment of %s", (_order, modules) => {
  it("reports JOBS_MAX_ENVELOPE_BYTES=1024 as too low for webhooks", () => {
    expect(checkEnv(sourceWith("1024"), modules)).toEqual({
      ok: false,
      issues: [TOO_LOW],
    });
    expect(checkBuildEnv(sourceWith("1024"), modules)).toEqual({
      invalid: [TOO_LOW],
      missing: [],
    });
  });

  it.each([
    ["131072", 131072],
    [undefined, 65536],
  ])("reads JOBS_MAX_ENVELOPE_BYTES %j as %i", (value, bytes) => {
    expect(checkEnv(sourceWith(value), modules)).toMatchObject({
      ok: true,
      env: { JOBS_MAX_ENVELOPE_BYTES: bytes },
    });
  });
});
