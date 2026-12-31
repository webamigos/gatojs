import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { defaultLocale } from "@/i18n/config";
import {
  appEnv,
  baseUrlFor,
  devConsoleEnv,
  E2E_PORTS,
  E2E_WORKER_PORT,
} from "./e2e/env";

const servers = [
  { port: E2E_PORTS.core, multiOrg: false, publicSignup: false },
  { port: E2E_PORTS.multiOrg, multiOrg: true, publicSignup: true },
];

const serverEntry =
  process.env.E2E_SERVER_ENTRY ?? ".next/standalone/server.js";
const gatoOverlay = process.env.E2E_SERVER_ENTRY !== undefined;

const gatoOverlayEnv: Record<string, string> = gatoOverlay
  ? {
      AUTH_GOOGLE_CLIENT_ID: "e2e-google-id",
      AUTH_GOOGLE_CLIENT_SECRET: "e2e-google-secret",
    }
  : {};

const jobsInstalled = existsSync("src/features/jobs");

const workerServer = {
  command: "npm run worker:build && node .worker/worker.mjs",
  url: `http://localhost:${E2E_WORKER_PORT}/health`,
  env: { ...appEnv(servers[0]), JOBS_WORKER_PORT: String(E2E_WORKER_PORT) },
  reuseExistingServer: false,
  timeout: 180_000,
};

const devConsoleRun = process.env.E2E_DEV_CONSOLE === "1";
const hostileDevConsole = process.env.E2E_DEV_CONSOLE_SWITCH === "false";

const devConsoleServer = {
  command: `npm run dev -- --port ${E2E_PORTS.devConsole}`,
  url: `${baseUrlFor(E2E_PORTS.devConsole)}/sign-in`,
  env: devConsoleEnv({
    port: E2E_PORTS.devConsole,
    devtoolsSwitch: hostileDevConsole ? "false" : undefined,
  }),
  reuseExistingServer: false,
  timeout: 240_000,
};

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    trace: "retain-on-failure",
    locale: defaultLocale,
  },
  projects: devConsoleRun
    ? [
        {
          name: "dev-console",
          testMatch: hostileDevConsole
            ? "**/e2e/dev-console-hostile.spec.ts"
            : "**/e2e/dev-console.spec.ts",
          timeout: 120_000,
          expect: { timeout: 30_000 },
          use: { baseURL: baseUrlFor(E2E_PORTS.devConsole) },
        },
      ]
    : [
        {
          name: "core-auth",
          testMatch: [
            "**/e2e/core-auth.spec.ts",
            "**/e2e/production-bypass.spec.ts",
            "**/e2e/jobs-admin.spec.ts",
            "**/e2e/user-lists.spec.ts",
            "**/e2e/user-suspension.spec.ts",
            "**/e2e/impersonation.spec.ts",
            "**/e2e/csp.spec.ts",
            "**/e2e/project/core-auth/**/*.spec.ts",
            ...(gatoOverlay
              ? [
                  "**/e2e/gato/social-sign-in.spec.ts",
                  "**/e2e/gato/magic-link.spec.ts",
                  "**/e2e/gato/two-factor.spec.ts",
                  "**/e2e/gato/requests.spec.ts",
                ]
              : []),
          ],
          use: { baseURL: baseUrlFor(E2E_PORTS.core) },
        },
        {
          name: "multi-org",
          testMatch: [
            "**/e2e/multi-org.spec.ts",
            "**/e2e/user-lists.spec.ts",
            "**/e2e/user-suspension.spec.ts",
            "**/e2e/impersonation.spec.ts",
            "**/e2e/csp.spec.ts",
            "**/e2e/project/multi-org/**/*.spec.ts",
            ...(gatoOverlay
              ? [
                  "**/e2e/gato/social-sign-in.spec.ts",
                  "**/e2e/gato/signup-fields.spec.ts",
                  "**/e2e/gato/tenant-guard.spec.ts",
                  "**/e2e/gato/mcp-consent.spec.ts",
                  "**/e2e/gato/sidebar-groups.spec.ts",
                ]
              : []),
          ],
          use: { baseURL: baseUrlFor(E2E_PORTS.multiOrg) },
        },
      ],
  webServer: devConsoleRun
    ? [devConsoleServer]
    : [
        ...servers.map((server) => ({
          command: `node ${serverEntry}`,
          url: `${baseUrlFor(server.port)}/sign-in`,
          env: { ...appEnv(server), ...gatoOverlayEnv },
          reuseExistingServer: false,
          timeout: 120_000,
        })),
        ...(jobsInstalled ? [workerServer] : []),
      ],
});
