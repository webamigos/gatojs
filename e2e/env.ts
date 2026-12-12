import { tmpdir } from "node:os";
import { join } from "node:path";
import { project } from "../src/shared/config/project";
import { localServicePorts } from "../src/test/service-ports";

const {
  db: dbPort,
  mailpitUi: mailpitUiPort,
  mailpitSmtp: mailpitSmtpPort,
} = localServicePorts();

export const E2E_PORTS = {
  core: Number(process.env.E2E_CORE_PORT ?? 3000),
  multiOrg: Number(process.env.E2E_MULTI_ORG_PORT ?? 3001),
  devConsole: Number(process.env.E2E_DEV_CONSOLE_PORT ?? 3002),
};

export const E2E_DATABASE_URL =
  process.env.DATABASE_URL ??
  `postgresql://postgres:postgres@localhost:${dbPort}/gato_project_e2e`;

export const E2E_REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

export const E2E_JOBS_PREFIX = process.env.JOBS_PREFIX ?? project.slug;

export const E2E_WORKER_PORT = Number(process.env.E2E_WORKER_PORT ?? 3100);

export const MAILPIT_URL =
  process.env.MAILPIT_URL ?? `http://localhost:${mailpitUiPort}`;

export const E2E_ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL ?? "admin@test.pl",
  password: process.env.E2E_ADMIN_PASSWORD ?? "AdminPassword123!",
};

export function baseUrlFor(port: number): string {
  return `http://localhost:${port}`;
}

export function appEnv(options: {
  port: number;
  multiOrg: boolean;
  publicSignup: boolean;
}): Record<string, string> {
  return {
    PORT: String(options.port),
    HOSTNAME: "localhost",
    DATABASE_URL: E2E_DATABASE_URL,
    BETTER_AUTH_SECRET:
      process.env.BETTER_AUTH_SECRET ??
      "e2e-secret-key-at-least-32-characters-long",
    APP_URL: baseUrlFor(options.port),
    // WHY: production mode requires RESEND_API_KEY; SMTP_URL takes precedence, so this key is never used.
    RESEND_API_KEY: "re_e2e_unused",
    SMTP_URL: process.env.SMTP_URL ?? `smtp://localhost:${mailpitSmtpPort}`,
    EMAIL_FROM: "Gato Project <noreply@test.pl>",
    AUTH_PUBLIC_SIGNUP: String(options.publicSignup),
    MULTI_ORG: String(options.multiOrg),
    API_KEY_PEPPER: "e2e-api-key-pepper-at-least-32-characters-long",
    ENCRYPTION_MASTER_KEY: "2e".repeat(32),
    STORAGE_PROVIDER: "local",
    STORAGE_LOCAL_PATH:
      process.env.E2E_UPLOADS_DIR ?? join(tmpdir(), "gato-project-e2e-uploads"),
    REDIS_URL: E2E_REDIS_URL,
    JOBS_PREFIX: E2E_JOBS_PREFIX,
    LOG_LEVEL: "warn",
    TARGET_ENV: "e2e",
    GATO_DEVTOOLS: "true",
  };
}

export function devConsoleEnv(options: {
  port: number;
  devtoolsSwitch: "true" | "false" | undefined;
}): Record<string, string> {
  const base = appEnv({
    port: options.port,
    multiOrg: false,
    publicSignup: false,
  });
  delete base.GATO_DEVTOOLS;
  return {
    ...base,
    TARGET_ENV: "local",
    ...(options.devtoolsSwitch === undefined
      ? {}
      : { GATO_DEVTOOLS: options.devtoolsSwitch }),
  };
}
