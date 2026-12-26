import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const copy = join(root, ".e2e-build");
const overlay = join(root, "scripts/gato/e2e/overlay");
const fixtureSignup = join(root, "src/test/fixtures/signup-module");
const fixtureRequests = join(
  root,
  "packages/gato-cli/src/__tests__/fixtures/requests-module",
);
const SKIPPED = new Set([
  "node_modules",
  ".venv",
  ".next",
  ".git",
  ".e2e-build",
  ".worker",
  "reports",
  "test-results",
  "playwright-report",
  "coverage",
]);

function run(command, args) {
  execFileSync(command, args, { cwd: copy, stdio: "inherit" });
}

function readManifest(directory) {
  return JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
}

function registerFixtureModules() {
  const statePath = join(copy, ".gato/state.json");
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  state.projectModules = {
    ...state.projectModules,
    fixture: { manifest: readManifest(overlay) },
    requests: { manifest: readManifest(fixtureRequests) },
  };
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
  return state.locales;
}

function fillMissingLocales(locales) {
  const messages = join(copy, "src/features/fixture/i18n");
  for (const locale of locales) {
    const file = join(messages, `${locale}.json`);
    if (!existsSync(file)) {
      cpSync(join(messages, "en.json"), file);
    }
  }
}

rmSync(copy, { recursive: true, force: true });
mkdirSync(copy);
for (const entry of readdirSync(root)) {
  if (!SKIPPED.has(entry)) {
    cpSync(join(root, entry), join(copy, entry), {
      recursive: true,
      filter: (source) => !SKIPPED.has(basename(source)),
    });
  }
}
symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
cpSync(join(overlay, "src"), join(copy, "src"), { recursive: true });
mkdirSync(join(copy, "src/features/fixture"), { recursive: true });
for (const file of ["signup.ts", "signup.server.ts"]) {
  cpSync(join(fixtureSignup, file), join(copy, "src/features/fixture", file));
}
for (const directory of ["src", "prisma"]) {
  cpSync(join(fixtureRequests, directory), join(copy, directory), {
    recursive: true,
  });
}
fillMissingLocales(registerFixtureModules());

run("npm", ["run", "gato", "--", "generate"]);
run("npx", ["prisma", "generate"]);
run("npm", ["run", "build"]);
// WHY: the symlinked node_modules lifts the tracing root to the repository, so the server lands in standalone/.e2e-build.
const server = join(copy, ".next/standalone/.e2e-build");
rmSync(join(server, ".next/static"), { recursive: true, force: true });
cpSync(join(copy, ".next/static"), join(server, ".next/static"), {
  recursive: true,
});

execFileSync("npx", ["playwright", "test", ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    E2E_PRISMA_SCHEMA: ".e2e-build/prisma/schema",
    E2E_SERVER_ENTRY: ".e2e-build/.next/standalone/.e2e-build/server.js",
  },
});
