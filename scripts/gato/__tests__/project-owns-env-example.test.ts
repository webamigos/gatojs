// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// WHY: these tests create a project and start the CLI and Vitest in it, which passes the default 15 s on a loaded runner.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const vitestBin = path.join(repoRoot, "node_modules/vitest/vitest.mjs");

const SHIPPED_ENV_TESTS = [
  "scripts/__tests__/dev-script-config.test.ts",
  "src/__tests__/architecture/env-example-passes-validation.test.ts",
  "src/__tests__/architecture/region-markers-use-the-gato-token.test.ts",
  "src/__tests__/architecture/selfhost-stack.test.ts",
  "src/__tests__/architecture/target-env-defaults.test.ts",
  "src/__tests__/env-example",
  "src/features/devtools/__tests__/module.test.ts",
  "src/features/jobs/__tests__/first-run-defaults.test.ts",
  "src/features/mail-resend/__tests__/module-files.test.ts",
  "src/features/storage/__tests__/env-example.test.ts",
  "src/features/users/__tests__/impersonation-notice-worker-safety.test.ts",
];

const TESTS_OF_GATOJS_VALUES = [
  "src/__tests__/architecture/env-examples-document-redis-url.test.ts",
  "src/__tests__/env-example-call-log-retention-days.test.ts",
  "src/__tests__/env-example-impersonation-seconds.test.ts",
  "src/__tests__/env-example-logging.test.ts",
  "src/__tests__/env-example-mail-max-message-bytes.test.ts",
  "src/__tests__/env-example-social-providers.test.ts",
];

let root: string;
let project: string;
let shippedExample: string;
let shippedSelfhostExample: string;

function inProject(file: string): string {
  return path.join(project, file);
}

function gato(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [inProject(".gato/bin/gato.mjs"), ...args],
    { cwd: project, encoding: "utf8" },
  );
  return { status, stdout, stderr };
}

function editHook(file: string) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [inProject(".claude/hooks/protect-gato-files.mjs")],
    {
      cwd: project,
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: project },
      input: JSON.stringify({
        cwd: project,
        tool_name: "Edit",
        tool_input: { file_path: inProject(file) },
      }),
    },
  );
  return { status, stdout, stderr };
}

function setVariables(file: string, values: Record<string, string>): void {
  let content = readFileSync(inProject(file), "utf8");
  for (const [name, value] of Object.entries(values)) {
    const line = new RegExp(`^${name}=.*$`, "m");
    if (!line.test(content)) {
      throw new Error(`${file} has no ${name}`);
    }
    content = content.replace(line, `${name}=${value}`);
  }
  writeFileSync(inProject(file), content);
}

function addBelowModuleRegion(file: string, lines: string[]): void {
  const content = readFileSync(inProject(file), "utf8");
  if (!content.endsWith("# gato:modules:end\n")) {
    throw new Error(`${file} does not end with the module region`);
  }
  writeFileSync(inProject(file), `${content}${lines.join("\n")}\n`);
}

function runTests(...files: string[]) {
  const environment: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  for (const name of Object.keys(environment)) {
    if (name.startsWith("VITEST") || name.startsWith("GATO_")) {
      delete environment[name];
    }
  }
  delete environment.FORCE_COLOR;
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [vitestBin, "run", "--maxWorkers=2", ...files],
    { cwd: project, encoding: "utf8", env: environment },
  );
  const output = `${stdout}\n${stderr}`;
  return {
    status,
    output,
    failures: output.split("\n").filter((line) => line.includes(" FAIL ")),
    files: /Test Files .*?(\d+) passed/.exec(output)?.[1],
  };
}

beforeAll(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "project-env-")));
  project = path.join(root, "my-app");
  execFileSync(
    process.execPath,
    [
      path.join(repoRoot, ".gato/bin/gato.mjs"),
      "create",
      project,
      "--yes",
      "--source",
      repoRoot,
      "--modules",
      "jobs,mail-resend,storage",
      "--no-install",
    ],
    { cwd: root, stdio: "pipe" },
  );
  symlinkSync(path.join(repoRoot, "node_modules"), inProject("node_modules"));
  symlinkSync(path.join(repoRoot, "src/generated"), inProject("src/generated"));
  shippedExample = readFileSync(inProject(".env.example"), "utf8");
  shippedSelfhostExample = readFileSync(
    inProject(".env.selfhost.example"),
    "utf8",
  );
});

afterEach(() => {
  writeFileSync(inProject(".env.example"), shippedExample);
  writeFileSync(inProject(".env.selfhost.example"), shippedSelfhostExample);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("a project created from GatoJS", () => {
  it.each([".env.example", ".env.selfhost.example"])(
    "records %s as managed",
    (file) => {
      const state = JSON.parse(
        readFileSync(inProject(".gato/state.json"), "utf8"),
      ) as { modules: { core: { files: Record<string, string> } } };
      expect(state.modules.core.files[file]).toBe("managed");
    },
  );

  it("passes doctor --files with its own MULTI_ORG in both files", () => {
    setVariables(".env.example", { MULTI_ORG: "true" });
    setVariables(".env.selfhost.example", { MULTI_ORG: "true" });

    const { status, stdout } = gato("doctor", "--files");

    expect(stdout.split("\n")).toContain("GatoJS files: no changes");
    expect(status).toBe(0);
  });

  it.each([".env.example", ".env.selfhost.example"])(
    "lets an agent edit %s",
    (file) => {
      expect(editHook(file)).toEqual({ status: 0, stdout: "", stderr: "" });
    },
  );

  it("still blocks an agent that edits src/shared/lib/prisma.ts", () => {
    const { status, stderr } = editHook("src/shared/lib/prisma.ts");

    expect(status).toBe(2);
    expect(stderr).toContain(
      "src/shared/lib/prisma.ts is a Gato file (owned by core).",
    );
  });

  it.each([
    [
      ".env.example",
      ".env.example is managed by GatoJS (npx gato update merges it); it needs no eject",
    ],
    [
      ".env.selfhost.example",
      ".env.selfhost.example is managed by GatoJS (npx gato update merges it); it needs no eject",
    ],
  ])("refuses to eject %s and keeps the state", (file, message) => {
    const before = readFileSync(inProject(".gato/state.json"), "utf8");

    const { status, stderr } = gato("eject", file, "--reason", "x");
    const after = readFileSync(inProject(".gato/state.json"), "utf8");
    writeFileSync(inProject(".gato/state.json"), before);

    expect(stderr).toContain(message);
    expect(status).toBe(1);
    expect(after).toBe(before);
  });

  it("gets no test of the values that GatoJS ships", () => {
    expect(
      TESTS_OF_GATOJS_VALUES.filter((file) => existsSync(inProject(file))),
    ).toEqual([]);
    expect(existsSync(inProject("scripts/gato"))).toBe(false);
  });
});

describe("the tests a project gets, with its own values", () => {
  it("pass with other defaults in .env.example and .env.selfhost.example", () => {
    setVariables(".env.example", {
      MULTI_ORG: "true",
      AUTH_PUBLIC_SIGNUP: "true",
      ADMIN_IMPERSONATION: "true",
      IMPERSONATION_SESSION_SECONDS: "600",
      LOG_LEVEL: "debug",
      MAIL_PROVIDER: "console",
      SMTP_URL: "",
      APP_URL: "http://localhost:3100",
      IMPERSONATION_NOTIFY: "true",
      GATO_DEVTOOLS: "false",
    });
    setVariables(".env.selfhost.example", {
      MULTI_ORG: "true",
      AUTH_PUBLIC_SIGNUP: "true",
      LOG_LEVEL: "debug",
      MAIL_PROVIDER: "console",
    });

    addBelowModuleRegion(".env.example", [
      "JOBS_DB_POOL_MAX=5",
      "S3_SECRET_ACCESS_KEY=own-secret",
      "S3_SESSION_TOKEN=own-token",
      "RESEND_API_KEY=re_own",
    ]);
    addBelowModuleRegion(".env.selfhost.example", [
      "JOBS_DB_POOL_MAX=5",
      "S3_BUCKET=own-bucket",
    ]);

    const { status, files, failures } = runTests(...SHIPPED_ENV_TESTS);

    expect(failures).toEqual([]);
    expect(files).toBe("11");
    expect(status).toBe(0);
  });

  it("pass with Resend as the mail provider in both files", () => {
    setVariables(".env.example", { MAIL_PROVIDER: "resend", SMTP_URL: "" });
    addBelowModuleRegion(".env.example", ["RESEND_API_KEY=re_own"]);
    setVariables(".env.selfhost.example", { MAIL_PROVIDER: "resend" });
    addBelowModuleRegion(".env.selfhost.example", ["RESEND_API_KEY=re_own"]);

    const { status, files, failures } = runTests(...SHIPPED_ENV_TESTS);

    expect(failures).toEqual([]);
    expect(files).toBe("11");
    expect(status).toBe(0);
  });

  it("pass with RESEND_API_KEY alone in .env.example", () => {
    setVariables(".env.example", { SMTP_URL: "" });
    addBelowModuleRegion(".env.example", ["RESEND_API_KEY=re_own"]);

    const { status, files, failures } = runTests(...SHIPPED_ENV_TESTS);

    expect(failures).toEqual([]);
    expect(files).toBe("11");
    expect(status).toBe(0);
  });

  it("fail and name MULTI_ORG when it is set to yes", () => {
    setVariables(".env.example", { MULTI_ORG: "yes" });

    const { status, output, failures } = runTests(
      "src/__tests__/architecture/env-example-passes-validation.test.ts",
    );

    expect(status).toBe(1);
    expect(failures).not.toEqual([]);
    expect(output).toContain(".env.example: MULTI_ORG: ");
  });
});
