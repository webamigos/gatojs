import { configDefaults, defineConfig } from "vitest/config";
import path from "path";
import { fileURLToPath } from "node:url";
import { integrationRun } from "./src/test/integration/integration-run";
import { runSizeEnv } from "./src/test/integration/workers";
import { gatoRegistriesPlugin } from "./scripts/lib/gato-registries-plugin";
import {
  INTEGRATION_TEST_DIRECTORIES,
  leftOutTestPatterns,
} from "./scripts/lib/left-out-tests";

const dirname = path.dirname(fileURLToPath(import.meta.url));

const TESTS = INTEGRATION_TEST_DIRECTORIES.map(
  (directory) => `${directory}/**/*.integration.test.ts`,
);

// WHY: bundle and worker-check build into one directory, prisma measures time, claim-race fills
// the pool on purpose and admin-create-timezone connects again for each run, so a busy machine
// ends Prisma's wait of 2 seconds.
const TESTS_THAT_RUN_ALONE = [
  "scripts/__tests__/admin-create-timezone.integration.test.ts",
  "src/features/jobs/worker/__tests__/bundle.integration.test.ts",
  "src/features/jobs/worker/__tests__/worker-check.integration.test.ts",
  "src/features/webhooks/services/__tests__/claim-race.integration.test.ts",
  "src/shared/lib/__tests__/prisma.integration.test.ts",
];

const EXCLUDED = [
  ...configDefaults.exclude,
  "scripts/gato/ci/scaffold-fixture/**",
  ...leftOutTestPatterns(),
];

const resolve = {
  alias: [
    {
      find: /^@\/i18n\/locales\.generated$/,
      replacement: path.resolve(dirname, "./src/test/test-locales.ts"),
    },
    { find: "@", replacement: path.resolve(dirname, "./src") },
    {
      find: "server-only",
      replacement: path.resolve(dirname, "node_modules/server-only/empty.js"),
    },
  ],
};

export default defineConfig(async () => {
  const run = await integrationRun();
  if (run.reason !== undefined) {
    process.stdout.write(`${run.reason}\n`);
  }
  const env = { TARGET_ENV: "test", ...runSizeEnv(run) };
  const everyProject = {
    environment: "node",
    env,
    setupFiles: [
      "./src/test/integration/setup-env.ts",
      "./src/test/setup-gato-registries.ts",
    ],
    clearMocks: true,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  };

  return {
    resolve,
    test: {
      env,
      // WHY: Vitest runs the global setup of the root and of every project; only the root has it
      // and the projects do not extend the root, so the databases are prepared once.
      globalSetup: ["./src/test/integration/global-setup.ts"],
      projects: [
        {
          plugins: [gatoRegistriesPlugin()],
          resolve,
          test: {
            ...everyProject,
            name: "integration",
            include: TESTS,
            exclude: [...EXCLUDED, ...TESTS_THAT_RUN_ALONE],
            maxWorkers: run.workers,
            sequence: { groupOrder: 1 },
          },
        },
        {
          plugins: [gatoRegistriesPlugin()],
          resolve,
          test: {
            ...everyProject,
            name: "integration-alone",
            include: TESTS_THAT_RUN_ALONE,
            exclude: EXCLUDED,
            maxWorkers: 1,
            sequence: { groupOrder: 2 },
          },
        },
      ],
    },
  };
});
