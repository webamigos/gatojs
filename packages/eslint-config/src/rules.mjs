import { errorNameFromClassName, unnamedErrorClass } from "./error-name.mjs";

// WHY: output folders are anchored, because **/reports/** would also skip a module such as src/features/reports.
export const ignores = [
  "**/node_modules/**",
  "dist/**",
  "packages/*/dist/**",
  "apps/*/dist/**",
  "build/**",
  "packages/*/build/**",
  "apps/*/build/**",
  "out/**",
  "packages/*/out/**",
  "apps/*/out/**",
  "**/.next/**",
  "**/.turbo/**",
  "coverage/**",
  "packages/*/coverage/**",
  "apps/*/coverage/**",
  "**/*.min.js",
  "**/playwright-report/**",
  "**/test-results/**",
  "**/blob-report/**",
  "**/playwright/.cache/**",
  "**/.stryker-tmp/**",
  "**/.worker/**",
  "reports/**",
  "packages/*/reports/**",
  "apps/*/reports/**",
];

// WHY: **/*.test.* alone would make ESLint lint non-code files such as Vitest snapshots *.test.ts.snap.
export const testFiles = [
  "**/__tests__/**",
  "**/*.{test,spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}",
  "e2e/**",
];

const typescriptFiles = ["**/*.{ts,tsx,mts,cts}"];

export const rules = {
  curly: ["error", "all"],
  eqeqeq: ["error", "always", { null: "ignore" }],
  "no-alert": "error",
  "no-console": "error",
  "no-nested-ternary": "error",
};

export const typescriptRules = {
  "@typescript-eslint/consistent-type-imports": [
    "error",
    { prefer: "type-imports", disallowTypeAnnotations: false },
  ],
};

const onPurpose = "^_";

export function unusedNames(severity) {
  return {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        severity,
        {
          argsIgnorePattern: onPurpose,
          varsIgnorePattern: onPurpose,
          caughtErrorsIgnorePattern: onPurpose,
        },
      ],
    },
  };
}

export function restrictedSyntax(extra = []) {
  const anywhere = [...errorNameFromClassName, ...extra];
  return [
    {
      rules: {
        "no-restricted-syntax": ["error", ...anywhere, unnamedErrorClass],
      },
    },
    {
      files: [...testFiles, "**/*.d.ts"],
      rules: { "no-restricted-syntax": ["error", ...anywhere] },
    },
  ];
}

export const gatoRules = [
  { rules },
  { files: typescriptFiles, rules: typescriptRules },
  { files: testFiles, rules: { "no-console": "off" } },
  ...restrictedSyntax(),
];
