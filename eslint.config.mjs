import { defineConfig, globalIgnores } from "eslint/config";
import next from "@gatojs/eslint-config/next";

const eslintConfig = defineConfig([
  ...next,
  globalIgnores([
    "next-env.d.ts",
    "packages/gato-cli/**",
    "packages/create-gato-app/**",
    "gato/**",
    "docs/**",
    ".e2e-build/**",
    "scripts/gato/e2e/overlay/**",
    ".gato/**",
    ".superpowers/**",
    ".claude/**",
    "src/generated/**",
    "src/modules.generated.ts",
    "src/modules.data.generated.ts",
    "src/server-registry.generated.ts",
    "src/modules.client.generated.ts",
    "src/devtools.generated.ts",
    "src/mcp-tools.generated.ts",
    "src/public-files.generated.ts",
    "src/nav-icons.generated.ts",
    "src/i18n/locales.generated.ts",
    "src/i18n/messages.generated.ts",
  ]),
]);

export default eslintConfig;
