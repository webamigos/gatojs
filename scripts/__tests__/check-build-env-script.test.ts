// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const tsx = path.join(repoRoot, "node_modules/.bin/tsx");
const script = path.join(repoRoot, "scripts/check-build-env.ts");
const tsconfig = path.join(repoRoot, "tsconfig.json");

const TIMEOUT = 60_000;

type Variables = Record<string, string | undefined>;

const fullEnv: Variables = {
  TARGET_ENV: "staging",
  DATABASE_URL: "postgresql://localhost:5432/app",
  BETTER_AUTH_SECRET: "k".repeat(40),
  APP_URL: "https://app.example.com",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  MAIL_PROVIDER: "console",
  API_KEY_PEPPER: "q".repeat(40),
  ENCRYPTION_MASTER_KEY: "cd".repeat(32),
  REDIS_URL: "redis://redis.internal:6379",
  STORAGE_LOCAL_PATH: "/data/uploads",
};

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-build-env-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function run(variables: Variables, tsconfigPath = tsconfig) {
  return spawnSync(tsx, ["--tsconfig", tsconfigPath, script], {
    cwd: dir,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      ...variables,
    } as unknown as NodeJS.ProcessEnv,
  });
}

function runWithRegistry(source: string) {
  const registry = path.join(dir, "registry.ts");
  const brokenTsconfig = path.join(dir, "tsconfig.json");
  fs.writeFileSync(registry, source);
  fs.writeFileSync(
    brokenTsconfig,
    JSON.stringify({
      extends: tsconfig,
      compilerOptions: {
        baseUrl: repoRoot,
        paths: {
          "@/server-registry.generated": [registry],
          "@/*": [path.join(repoRoot, "src/*")],
        },
      },
    }),
  );
  return run({ ...fullEnv, GATO_BUILD_ENV_CHECK: "true" }, brokenTsconfig);
}

describe("check-build-env script", () => {
  it(
    "does and prints nothing when the project did not opt in",
    () => {
      const result = run({ ...fullEnv, APP_URL: "not a url" });

      expect(result.stderr).toBe("");
      expect(result.stdout).toBe("");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "passes a valid environment",
    () => {
      const result = run({ ...fullEnv, GATO_BUILD_ENV_CHECK: "true" });

      expect(result.stderr).not.toContain("Invalid environment variables");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "fails an invalid value with the startup message",
    () => {
      const result = run({
        ...fullEnv,
        GATO_BUILD_ENV_CHECK: "true",
        APP_URL: "not a url",
      });

      expect(result.stderr).toContain("Invalid environment variables (");
      expect(result.stderr).toContain("- APP_URL: Invalid URL");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "only warns about an unset variable",
    () => {
      const result = run({
        ...fullEnv,
        GATO_BUILD_ENV_CHECK: "true",
        DATABASE_URL: undefined,
      });

      expect(result.stderr).toContain(
        "Environment variables not set during the build (",
      );
      expect(result.stderr).toContain("- DATABASE_URL:");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "fails an unset variable in strict mode",
    () => {
      const result = run({
        ...fullEnv,
        GATO_BUILD_ENV_CHECK: "strict",
        DATABASE_URL: undefined,
      });

      expect(result.stderr).toContain("Invalid environment variables (");
      expect(result.stderr).toContain("- DATABASE_URL:");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "refuses an unknown option without printing it",
    () => {
      const result = run({ ...fullEnv, GATO_BUILD_ENV_CHECK: "canary-value" });

      expect(result.stderr).toContain(
        "GATO_BUILD_ENV_CHECK must be true, strict or false",
      );
      expect(result.stdout + result.stderr).not.toContain("canary-value");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "reads the .env files of a production build",
    () => {
      fs.writeFileSync(
        path.join(dir, ".env"),
        "GATO_BUILD_ENV_CHECK=true\nAPP_URL=not-a-url\n",
      );
      fs.writeFileSync(path.join(dir, ".env.production"), "MULTI_ORG=maybe\n");
      const result = run({ ...fullEnv, APP_URL: undefined });

      expect(result.stderr).toContain("- APP_URL: Invalid URL");
      expect(result.stderr).toContain("- MULTI_ORG:");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "lets the process environment win over the .env file",
    () => {
      fs.writeFileSync(
        path.join(dir, ".env"),
        "GATO_BUILD_ENV_CHECK=true\nAPP_URL=not-a-url\n",
      );
      const result = run({ ...fullEnv, DATABASE_URL: undefined });

      expect(result.stderr).toContain("- DATABASE_URL:");
      expect(result.stderr).not.toContain("APP_URL");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "prints no value of any variable",
    () => {
      const result = run({
        GATO_BUILD_ENV_CHECK: "true",
        NODE_ENV: "canary-value",
        TARGET_ENV: "canary-value",
        DATABASE_URL: "canary-value",
        BETTER_AUTH_SECRET: "canary-value",
        APP_URL: "canary-value",
        MAIL_PROVIDER: "canary-value",
        SMTP_URL: "canary-value",
        SMTP_HOST: "canary-value",
        SMTP_PORT: "canary-value",
        SMTP_USER: "canary-value",
        SMTP_PASS: "canary-value",
        SMTP_SECURE: "canary-value",
        EMAIL_FROM: "canary-value",
        MAIL_MAX_MESSAGE_BYTES: "canary-value",
        AUTH_PUBLIC_SIGNUP: "canary-value",
        MULTI_ORG: "canary-value",
        ADMIN_IMPERSONATION: "canary-value",
        IMPERSONATION_SESSION_SECONDS: "canary-value",
        IMPERSONATION_NOTIFY: "canary-value",
        ADMIN_EMAIL: "canary-value",
        ADMIN_PASSWORD: "canary-value",
        LOG_LEVEL: "canary-value",
        LOG_FORMAT: "canary-value",
        OTEL_EXPORTER_OTLP_ENDPOINT: "canary-value",
        REDIS_URL: "canary-value",
        REDIS_PASSWORD: "canary-value",
        CALL_LOG_RETENTION_DAYS: "canary-value",
        GATO_DEVTOOLS: "canary-value",
        GATO_DEVTOOLS_SQL_PARAMS: "canary-value",
        API_KEY_PEPPER: "canary-value",
        API_RATE_LIMIT_PER_MINUTE: "canary-value",
        ENCRYPTION_PROVIDER: "local",
        ENCRYPTION_MASTER_KEY: "canary-value",
        JOBS_CONCURRENCY: "canary-value",
        JOBS_PREFIX: "canary value",
        JOBS_SHUTDOWN_TIMEOUT_MS: "canary-value",
        JOBS_WORKER_PORT: "canary-value",
        JOBS_DB_POOL_MAX: "canary-value",
        JOBS_MAX_ENVELOPE_BYTES: "canary-value",
        JOBS_DASHBOARD_USER: "canary-value",
        JOBS_DASHBOARD_PASSWORD: "canary-value",
        JOBS_DASHBOARD_READ_ONLY: "canary-value",
        RESEND_API_KEY: "canary-value",
        SES_REGION: "canary-value",
        SES_CONFIGURATION_SET: "canary-value",
        AWS_ACCESS_KEY_ID: "canary-value",
        AWS_SECRET_ACCESS_KEY: "canary-value",
        STORAGE_PROVIDER: "local",
        STORAGE_LOCAL_PATH: "/canary-files",
        RAILWAY_ENVIRONMENT_ID: "canary-value",
        RAILWAY_VOLUME_MOUNT_PATH: "/canary-volume",
        S3_ENDPOINT: "canary-value",
        S3_FORCE_PATH_STYLE: "canary-value",
        AUTH_GOOGLE_CLIENT_ID: "canary-value",
        AUTH_GOOGLE_CLIENT_SECRET: "canary-value",
      });

      expect(result.stderr).toContain(
        "- MAIL_PROVIDER: unknown mail provider; known:",
      );
      expect(result.stderr).toContain("- APP_URL: Invalid URL");
      expect(`${result.stdout}${result.stderr}`.toLowerCase()).not.toContain(
        "canary",
      );
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "prints no storage or Amazon value when their providers are selected",
    () => {
      const result = run({
        ...fullEnv,
        GATO_BUILD_ENV_CHECK: "true",
        APP_URL: "canary-value",
        STORAGE_PROVIDER: "s3",
        S3_ENDPOINT: "canary-value",
        S3_REGION: "canary-value",
        S3_ACCESS_KEY_ID: "canary-value",
        S3_SECRET_ACCESS_KEY: "canary-value",
        S3_SESSION_TOKEN: "canary-value",
        S3_BUCKET: "canary-value",
        S3_FORCE_PATH_STYLE: "canary-value",
        MAIL_PROVIDER: "ses",
        MAIL_MAX_MESSAGE_BYTES: "30000000",
        SES_REGION: "canary-value",
        SES_CONFIGURATION_SET: "canary-value",
        AWS_REGION: "canary-value",
        AWS_ACCESS_KEY_ID: "canary-value",
        AWS_SECRET_ACCESS_KEY: "canary-value",
        AWS_SESSION_TOKEN: "canary-value",
      });

      expect(result.stderr).toContain("- APP_URL: Invalid URL");
      expect(result.stdout + result.stderr).not.toContain("canary");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "fails without the error text when the module registry cannot load",
    () => {
      const result = runWithRegistry('throw new Error("canary-value");\n');

      expect(result.stderr).toContain(
        "The build environment check could not run: Error",
      );
      expect(result.stdout + result.stderr).not.toContain("canary-value");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "tells how to see the hidden text of a loading error",
    () => {
      const result = runWithRegistry('throw new Error("canary-value");\n');

      expect(result.stderr.split("\n")).toContain(
        "The error text is hidden because it can contain a value. Set GATO_BUILD_ENV_CHECK=false to see it from the build itself.",
      );
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "prints the stack frames but not a message line that looks like one",
    () => {
      const result = runWithRegistry(
        'throw new Error("first\\n    at canary-value");\n',
      );

      expect(result.stderr).toMatch(/^ {4}at .*registry\.ts/m);
      expect(result.stdout + result.stderr).not.toContain("canary-value");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "does not print a thrown value that is not an Error",
    () => {
      const result = runWithRegistry('throw "canary-value";\n');

      expect(result.stderr).toContain(
        "The build environment check could not run: a value that is not an Error",
      );
      expect(result.stdout + result.stderr).not.toContain("canary-value");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "prints no old message from the stack when the error message has changed",
    () => {
      const result = runWithRegistry(
        'const e = new Error("x\\n    at canary-value"); void e.stack; e.message = "other"; throw e;\n',
      );

      expect(result.stderr).toContain(
        "The build environment check could not run: Error",
      );
      expect(result.stdout + result.stderr).not.toContain("canary-value");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "says nothing about an unreadable .env file when the project did not opt in",
    () => {
      fs.symlinkSync(".env", path.join(dir, ".env"));
      const result = run(fullEnv);

      expect(result.stderr).toBe("");
      expect(result.stdout).toBe("");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "reports an unreadable .env file when the project opted in",
    () => {
      fs.symlinkSync(".env", path.join(dir, ".env"));
      const result = run({ ...fullEnv, GATO_BUILD_ENV_CHECK: "true" });

      expect(result.stderr).toContain("Failed to load env from .env");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );
});
