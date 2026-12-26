import path from "node:path";
import { defineConfig } from "vitest/config";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: [
      {
        find: /^@\/i18n\/locales\.generated$/,
        replacement: path.join(repoRoot, "src/test/test-locales.ts"),
      },
      { find: "@", replacement: path.join(repoRoot, "src") },
      {
        find: "server-only",
        replacement: path.join(repoRoot, "node_modules/server-only/empty.js"),
      },
    ],
  },
  test: {
    name: "service-example",
    environment: "node",
    setupFiles: [path.join(repoRoot, "vitest.setup.ts")],
    env: { TARGET_ENV: "test" },
    include: ["gato/examples/service/client-tests/**/*.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 120_000,
  },
});
