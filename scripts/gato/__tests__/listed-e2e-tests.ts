import { execFile } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PLAYWRIGHT_CLI = join(ROOT, "node_modules/@playwright/test/cli.js");
const ONE_TEST =
  'import { test } from "@playwright/test";\ntest("runs", () => {});\n';

const GATO_SPECS = [
  "core-auth.spec.ts",
  "csp.spec.ts",
  "dev-console-hostile.spec.ts",
  "dev-console.spec.ts",
  "impersonation.spec.ts",
  "jobs-admin.spec.ts",
  "multi-org.spec.ts",
  "production-bypass.spec.ts",
  "user-lists.spec.ts",
  "user-suspension.spec.ts",
  "gato/magic-link.spec.ts",
  "gato/mcp-consent.spec.ts",
  "gato/requests.spec.ts",
  "gato/sidebar-groups.spec.ts",
  "gato/signup-fields.spec.ts",
  "gato/social-sign-in.spec.ts",
  "gato/tenant-guard.spec.ts",
  "gato/two-factor.spec.ts",
];

type Suite = {
  file: string;
  specs: { tests: { projectName: string }[] }[];
};

function writeTree(directory: string, projectFiles: string[]): void {
  mkdirSync(join(directory, "e2e"));
  for (const file of [
    "playwright.config.ts",
    "tsconfig.json",
    "package.json",
    "e2e/env.ts",
  ]) {
    copyFileSync(join(ROOT, file), join(directory, file));
  }
  for (const linked of ["src", "node_modules"]) {
    symlinkSync(join(ROOT, linked), join(directory, linked), "dir");
  }
  writeFileSync(
    join(directory, "e2e/global-setup.ts"),
    "export default function setup() {}\n",
  );
  for (const file of [...GATO_SPECS, ...projectFiles]) {
    const target = join(directory, "e2e", file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, ONE_TEST);
  }
}

export async function listedE2eTests(
  projectFiles: string[],
  env: Record<string, string> = {},
): Promise<string[]> {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "gato-e2e-list-")));
  try {
    writeTree(directory, projectFiles);
    const inherited = Object.entries(process.env).filter(
      ([name]) => !/^(E2E_|PLAYWRIGHT_|PW_)/.test(name),
    );
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [PLAYWRIGHT_CLI, "test", "--list", "--reporter=json"],
      {
        cwd: directory,
        env: { ...Object.fromEntries(inherited), ...env } as NodeJS.ProcessEnv,
      },
    );
    const { suites } = JSON.parse(stdout) as { suites: Suite[] };
    return suites
      .flatMap(({ file, specs }) =>
        specs.flatMap(({ tests }) =>
          tests.map(({ projectName }) => `${projectName}: ${file}`),
        ),
      )
      .sort();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
