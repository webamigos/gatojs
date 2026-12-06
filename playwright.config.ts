import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { appEnv, baseUrlFor, E2E_PORTS, E2E_WORKER_PORT } from "./e2e/env";

const servers = [
  { port: E2E_PORTS.core, multiOrg: false, publicSignup: false },
  { port: E2E_PORTS.multiOrg, multiOrg: true, publicSignup: true },
];

const jobsInstalled = existsSync("src/features/jobs");

const workerServer = {
  command: "npm run worker:build && node .worker/worker.mjs",
  url: `http://localhost:${E2E_WORKER_PORT}/health`,
  env: { ...appEnv(servers[0]), JOBS_WORKER_PORT: String(E2E_WORKER_PORT) },
  reuseExistingServer: false,
  timeout: 180_000,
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
    locale: "pl",
  },
  projects: [
    {
      name: "core-auth",
      testMatch: [
        "**/core-auth.spec.ts",
        "**/production-bypass.spec.ts",
        "**/jobs-admin.spec.ts",
        "**/user-suspension.spec.ts",
      ],
      use: { baseURL: baseUrlFor(E2E_PORTS.core) },
    },
    {
      name: "multi-org",
      testMatch: ["**/multi-org.spec.ts", "**/user-suspension.spec.ts"],
      use: { baseURL: baseUrlFor(E2E_PORTS.multiOrg) },
    },
  ],
  webServer: [
    ...servers.map((server) => ({
      command: "node .next/standalone/server.js",
      url: `${baseUrlFor(server.port)}/sign-in`,
      env: appEnv(server),
      reuseExistingServer: false,
      timeout: 120_000,
    })),
    ...(jobsInstalled ? [workerServer] : []),
  ],
});
