import { afterEach, describe, expect, it, vi } from "vitest";

const KEYS_ASSIGNED_BY_SETUP = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "APP_URL",
  "EMAIL_FROM",
  "API_KEY_PEPPER",
  "ENCRYPTION_MASTER_KEY",
  "STORAGE_PROVIDER",
  "S3_ENDPOINT",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_BUCKET",
  "S3_FORCE_PATH_STYLE",
  "MULTI_ORG",
  "AUTH_PUBLIC_SIGNUP",
  "REDIS_URL",
];

async function loadSetupEnv(logLevel: string | undefined) {
  for (const key of KEYS_ASSIGNED_BY_SETUP) {
    vi.stubEnv(key, "before");
  }
  vi.stubEnv("LOG_LEVEL", logLevel);
  vi.resetModules();
  await import("../setup-env");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("integration setup-env", () => {
  it("silences the logger when LOG_LEVEL is not set", async () => {
    await loadSetupEnv(undefined);

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("keeps LOG_LEVEL=debug set by the caller", async () => {
    await loadSetupEnv("debug");

    expect(process.env.LOG_LEVEL).toBe("debug");
  });

  it("keeps LOG_LEVEL=error set by the caller", async () => {
    await loadSetupEnv("error");

    expect(process.env.LOG_LEVEL).toBe("error");
  });

  it("still assigns the integration environment", async () => {
    await loadSetupEnv(undefined);

    expect(process.env.MULTI_ORG).toBe("false");
    expect(process.env.AUTH_PUBLIC_SIGNUP).toBe("false");
    expect(process.env.STORAGE_PROVIDER).toBe("s3");
  });
});
