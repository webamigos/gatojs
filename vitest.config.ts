import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "node:url";
import { gatoRegistriesPlugin } from "./scripts/lib/gato-registries-plugin";
import { leftOutTestPatterns } from "./scripts/lib/left-out-tests";

const dirname = path.dirname(fileURLToPath(import.meta.url));

const SHARED_EXCLUDE = [
  "**/node_modules/**",
  "**/*.integration.test.ts",
  "docs/**",
  ".gato/**",
  ".superpowers/**",
  ".stryker-tmp/**",
  ...leftOutTestPatterns(),
];

// WHY: Vite prints its configLoader warning once more for every Vitest project; an empty value in the shell brings it back.
process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING ??= "true";

export default defineConfig({
  plugins: [gatoRegistriesPlugin(), react()],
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
    setupFiles: ["./vitest.setup.ts"],
    env: { TARGET_ENV: "test" },
    globals: true,
    clearMocks: true,
    passWithNoTests: true,
    testTimeout: 15_000,
    hookTimeout: 15_000,
    projects: [
      {
        extends: true,
        test: {
          name: "app-dom",
          environment: "jsdom",
          server: { deps: { inline: ["next-intl"] } },
          include: ["src/**/*.test.tsx"],
          exclude: [...SHARED_EXCLUDE, "packages/**", "gato/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "app",
          environment: "node",
          server: { deps: { inline: ["next-intl"] } },
          include: [
            "src/**/*.test.ts",
            "scripts/**/*.test.ts",
            "e2e/**/*.test.ts",
          ],
          exclude: [...SHARED_EXCLUDE, "packages/**", "gato/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "packages",
          environment: "node",
          include: ["packages/*/src/**/*.test.ts"],
          exclude: [
            ...SHARED_EXCLUDE,
            "packages/gato-cli/**",
            "packages/create-gato-app/**",
          ],
        },
      },
    ],
  },
});
