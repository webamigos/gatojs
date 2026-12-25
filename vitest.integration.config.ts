import { configDefaults, defineConfig } from "vitest/config";
import path from "path";
import { fileURLToPath } from "node:url";
import {
  INTEGRATION_TEST_DIRECTORIES,
  leftOutTestPatterns,
} from "./scripts/lib/left-out-tests";

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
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
  },
  test: {
    environment: "node",
    env: { TARGET_ENV: "test" },
    include: INTEGRATION_TEST_DIRECTORIES.map(
      (directory) => `${directory}/**/*.integration.test.ts`,
    ),
    exclude: [
      ...configDefaults.exclude,
      "scripts/gato/ci/scaffold-fixture/**",
      ...leftOutTestPatterns(),
    ],
    globalSetup: ["./src/test/integration/global-setup.ts"],
    setupFiles: ["./src/test/integration/setup-env.ts"],
    fileParallelism: false,
    clearMocks: true,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
