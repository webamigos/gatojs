import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { gatoRules, ignores, unusedNames } from "./rules.mjs";

const filesNextConfigLoads = [
  "next.config.ts",
  "src/gato.next.ts",
  "src/shared/lib/next-config/**",
];

const noAliasInFilesNextConfigLoads = {
  files: filesNextConfigLoads,
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            regex: "^@/",
            message:
              "next.config.ts loads this file without the @/ alias; use a relative import",
          },
        ],
      },
    ],
  },
};

// WHY: eslint-config-next/typescript brings its own typescript-eslint plugin, so this variant does not spread
// base (which registers the same plugin name again).
const next = [
  { ignores },
  js.configs.recommended,
  ...nextVitals,
  ...nextTs,
  unusedNames("warn"),
  ...gatoRules,
  noAliasInFilesNextConfigLoads,
];

export default next;
