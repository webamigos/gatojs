// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const scriptPath = path.join(
  repoRoot,
  "scripts/gato/ci/create-from-release.sh",
);
const TIMEOUT = 60_000;

const NPM_STUB = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const options = { "--pack-destination": [], "--prefix": [], "--workspace": [], "-w": [] };
const words = [];
for (let index = 0; index < args.length; index += 1) {
  const [name, inline] = args[index].split(/=(.*)/s);
  if (name in options) {
    options[name].push(inline ?? args[(index += 1)]);
  } else if (!args[index].startsWith("-")) {
    words.push(args[index]);
  }
}
const [command, ...targets] = words;
fs.appendFileSync(process.env.STUB_CALLS, JSON.stringify({ tool: "npm", command, targets }) + "\\n");
const base = path.resolve(options["--prefix"][0] ?? ".");
if (command === "init") {
  fs.writeFileSync(path.join(base, "package.json"), "{}\\n");
} else if (command === "pack") {
  if (process.env.STUB_PACK_FAILS) {
    console.error("npm error pack failed");
    process.exit(1);
  }
  const workspaces = [...options["--workspace"], ...options["-w"]].map((name) =>
    path.join(base, "packages", path.basename(name)),
  );
  const directories = [...workspaces, ...targets.map((target) => path.resolve(target))];
  for (const directory of directories.length > 0 ? directories : [base]) {
    const { name, version } = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
    const file = name + "-" + version + ".tgz";
    const destination = path.resolve(options["--pack-destination"][0] ?? ".");
    fs.writeFileSync(path.join(destination, file), JSON.stringify({ name, version }));
    console.log(file);
  }
} else if (command === "install" || command === "i") {
  for (const target of targets) {
    if (!target.endsWith(".tgz")) {
      console.error("npm error the stub has no registry: " + target);
      process.exit(1);
    }
    const manifest = JSON.parse(fs.readFileSync(target.replace(/^file:/, ""), "utf8"));
    const installed = path.join(base, "node_modules", manifest.name);
    fs.mkdirSync(path.join(installed, "dist"), { recursive: true });
    fs.writeFileSync(path.join(installed, "package.json"), JSON.stringify(manifest));
    if (manifest.name === "create-gato-app") {
      const entry = path.join(installed, "dist/index.js");
      fs.copyFileSync(process.env.STUB_CREATOR, entry);
      fs.chmodSync(entry, 0o755);
      fs.mkdirSync(path.join(base, "node_modules/.bin"), { recursive: true });
      fs.symlinkSync(entry, path.join(base, "node_modules/.bin/create-gato-app"));
    }
  }
} else {
  console.error("npm error the stub does not support: " + args.join(" "));
  process.exit(1);
}
`;

const NPX_STUB = `#!/usr/bin/env node
require("node:fs").appendFileSync(
  process.env.STUB_CALLS,
  JSON.stringify({ tool: "npx", command: "npx", targets: process.argv.slice(2) }) + "\\n",
);
process.exit(1);
`;

const CREATOR_STUB = `#!/usr/bin/env node
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const installed = path.resolve(path.dirname(fs.realpathSync(process.argv[1])), "../..");
const versionOf = (name) =>
  JSON.parse(fs.readFileSync(path.join(installed, name, "package.json"), "utf8")).version;
if (args.includes("--version")) {
  console.log(versionOf("create-gato-app"));
  process.exit(0);
}
let source;
const flags = [];
const targets = [];
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === "--source") {
    source = args[(index += 1)];
  } else if (args[index].startsWith("--source=")) {
    source = args[index].slice("--source=".length);
  } else if (args[index].startsWith("-")) {
    flags.push(args[index]);
  } else {
    targets.push(args[index]);
  }
}
const root = execFileSync("git", ["-C", source, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const listed = execFileSync("git", ["-C", source, "ls-files"], { encoding: "utf8" }).split("\\n");
if (fs.realpathSync(root) !== fs.realpathSync(source) || !listed.includes("gato/gato.json")) {
  console.error("the source is not a repository that lists the GatoJS files");
  process.exit(1);
}
const { version } = JSON.parse(fs.readFileSync(path.join(source, "gato/gato.json"), "utf8"));
fs.appendFileSync(
  process.env.STUB_CALLS,
  JSON.stringify({
    tool: "create-gato-app",
    flags: flags.sort(),
    targets: targets.length,
    sourceVersion: version,
    sourceContent: fs.readFileSync(path.join(source, "content.txt"), "utf8"),
  }) + "\\n",
);
fs.mkdirSync(path.join(targets[0], ".gato"), { recursive: true });
fs.writeFileSync(
  path.join(targets[0], ".gato/state.json"),
  JSON.stringify({ gatoVersion: process.env.STUB_GATO_VERSION ?? version }, null, 2),
);
fs.writeFileSync(
  path.join(targets[0], "package.json"),
  JSON.stringify(
    { devDependencies: { "gato-cli": process.env.STUB_CLI_RANGE ?? "^" + versionOf("gato-cli") } },
    null,
    2,
  ),
);
if (process.env.STUB_REFUSAL) {
  console.error(process.env.STUB_REFUSAL);
  process.exit(1);
}
`;

interface Call {
  tool: string;
  command?: string;
  targets?: string[] | number;
  flags?: string[];
  sourceVersion?: string;
  sourceContent?: string;
}

describe("create-from-release.sh", () => {
  let sandbox = "";
  let checkout = "";

  beforeEach(() => {
    sandbox = realpathSync(
      mkdtempSync(path.join(os.tmpdir(), "create-from-release-")),
    );
    checkout = path.join(sandbox, "checkout");
    put("bin/npm", NPM_STUB, 0o755);
    put("bin/npx", NPX_STUB, 0o755);
    put("creator.js", CREATOR_STUB);
    put("calls.jsonl", "");
    mkdirSync(path.join(sandbox, "tmp"));
    mkdirSync(checkout);
    git("init", "-q", "-b", "main");
    put(
      "checkout/packages/gato-cli/package.json",
      '{ "name": "gato-cli", "version": "0.47.0" }\n',
    );
    put(
      "checkout/packages/create-gato-app/package.json",
      '{ "name": "create-gato-app", "version": "0.6.24", "dependencies": { "gato-cli": "0.47.0" } }\n',
    );
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  function put(relative: string, content: string, mode = 0o644): void {
    const target = path.join(sandbox, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, { mode });
  }

  function environment(): NodeJS.ProcessEnv {
    const inherited = Object.entries(process.env).filter(
      ([name]) =>
        !/^(npm_|GIT_|STUB_)/i.test(name) &&
        name !== "RUNNER_TEMP" &&
        name !== "GITHUB_WORKSPACE",
    );
    return {
      ...Object.fromEntries(inherited),
      NODE_ENV: "test",
      PATH: `${path.join(sandbox, "bin")}${path.delimiter}${process.env.PATH ?? ""}`,
      TMPDIR: path.join(sandbox, "tmp"),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      STUB_CALLS: path.join(sandbox, "calls.jsonl"),
      STUB_CREATOR: path.join(sandbox, "creator.js"),
    };
  }

  function git(...args: string[]): void {
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tester",
        "-c",
        "user.email=tester@example.com",
        ...args,
      ],
      { cwd: checkout, env: environment(), stdio: "pipe" },
    );
  }

  function commit(version: string, content: string): void {
    put("checkout/gato/gato.json", `{ "version": "${version}" }\n`);
    put("checkout/content.txt", content);
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", content);
  }

  function release(version: string): void {
    commit(version, `released ${version}`);
    git("tag", `v${version}`);
  }

  function run(stub: Record<string, string> = {}): {
    status: number | null;
    stdout: string;
    stderr: string;
    lastLine: string | undefined;
  } {
    const result = spawnSync("bash", [scriptPath, checkout], {
      cwd: sandbox,
      env: { ...environment(), ...stub },
      encoding: "utf8",
    });
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      lastLine: result.stdout.trimEnd().split("\n").at(-1),
    };
  }

  function calls(): Call[] {
    return readFileSync(path.join(sandbox, "calls.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as Call);
  }

  function creations(): Call[] {
    return calls().filter((call) => call.tool === "create-gato-app");
  }

  it(
    "takes the newest reachable release and not the unreleased checkout",
    () => {
      release("0.143.4");
      release("0.144.0");
      commit("0.144.0", "unreleased");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      expect(creations()).toMatchObject([
        { sourceVersion: "0.144.0", sourceContent: "released 0.144.0" },
      ]);
    },
    TIMEOUT,
  );

  it(
    "compares versions as numbers: 0.10.0 is newer than 0.9.0",
    () => {
      release("0.9.0");
      release("0.10.0");
      commit("0.10.0", "unreleased");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      expect(creations()).toMatchObject([
        { sourceVersion: "0.10.0", sourceContent: "released 0.10.0" },
      ]);
    },
    TIMEOUT,
  );

  it(
    "ignores package tags and prerelease tags",
    () => {
      release("0.144.0");
      git("tag", "gato-cli@0.47.0");
      release("0.145.0-beta.1");
      commit("0.145.0-beta.1", "unreleased");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      expect(creations()).toMatchObject([
        { sourceVersion: "0.144.0", sourceContent: "released 0.144.0" },
      ]);
    },
    TIMEOUT,
  );

  it(
    "takes the release that HEAD itself is",
    () => {
      release("0.143.4");
      release("0.144.0");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      expect(creations()).toMatchObject([
        { sourceVersion: "0.144.0", sourceContent: "released 0.144.0" },
      ]);
    },
    TIMEOUT,
  );

  it(
    "ignores a newer release that is not reachable from HEAD",
    () => {
      release("0.144.0");
      git("checkout", "-q", "-b", "other");
      release("0.146.0");
      git("checkout", "-q", "main");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      expect(creations()).toMatchObject([
        { sourceVersion: "0.144.0", sourceContent: "released 0.144.0" },
      ]);
    },
    TIMEOUT,
  );

  it(
    "stops when no release tag is reachable",
    () => {
      commit("0.144.0", "unreleased");
      git("tag", "gato-cli@0.47.0");

      const result = run();

      expect(result.stderr).toContain(
        "no release tag is reachable; the checkout needs fetch-depth: 0",
      );
      expect(result.status).toBe(1);
      expect(creations()).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "ends with the versions that work together",
    () => {
      release("0.144.0");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      expect(result.lastLine).toBe(
        "create-gato-app 0.6.24 creates GatoJS 0.144.0",
      );
    },
    TIMEOUT,
  );

  it(
    "creates one project without questions, installation, git or a replaced gato-cli",
    () => {
      release("0.144.0");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      expect(creations()).toMatchObject([
        { targets: 1, flags: ["--no-git", "--skip-install", "--yes"] },
      ]);
    },
    TIMEOUT,
  );

  it(
    "installs both packages from the tarballs of the checkout and nothing from npm",
    () => {
      release("0.144.0");

      const result = run();

      expect(result.status, result.stderr).toBe(0);
      const installed = calls()
        .filter((call) => call.command === "install" || call.command === "i")
        .flatMap((call) => call.targets as string[])
        .map((target) => path.basename(target))
        .sort();
      expect(installed).toEqual([
        "create-gato-app-0.6.24.tgz",
        "gato-cli-0.47.0.tgz",
      ]);
      expect(calls().filter((call) => call.tool === "npx")).toEqual([]);
      expect(calls().filter((call) => call.command === "view")).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "fails when the project has another GatoJS version",
    () => {
      release("0.144.0");

      const result = run({ STUB_GATO_VERSION: "0.143.4" });

      expect(result.stderr).toContain("expected GatoJS 0.144.0");
      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain("creates GatoJS");
    },
    TIMEOUT,
  );

  it(
    "fails when the project asks for another gato-cli",
    () => {
      release("0.144.0");

      const result = run({ STUB_CLI_RANGE: "^0.46.0" });

      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain("creates GatoJS");
      expect(creations()).toHaveLength(1);
    },
    TIMEOUT,
  );

  it(
    "fails with the refusal of create-gato-app even when a complete project is on disk",
    () => {
      release("0.144.0");

      const result = run({ STUB_REFUSAL: "needs a newer create-gato-app" });

      expect(`${result.stdout}${result.stderr}`).toContain(
        "needs a newer create-gato-app",
      );
      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain("creates GatoJS");
    },
    TIMEOUT,
  );

  it(
    "fails and creates nothing when a package cannot be packed",
    () => {
      release("0.144.0");

      const result = run({ STUB_PACK_FAILS: "1" });

      expect(result.status).toBe(1);
      expect(creations()).toEqual([]);
    },
    TIMEOUT,
  );
});

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  "continue-on-error"?: unknown;
}

interface Job {
  name?: string;
  needs?: string | string[];
  if?: string;
  steps?: Step[];
  "continue-on-error"?: unknown;
}

describe("packages.yml job released-gatojs", () => {
  const workflow = parse(
    readFileSync(path.join(repoRoot, ".github/workflows/packages.yml"), "utf8"),
  ) as { jobs: Record<string, Job | undefined> };
  const job = workflow.jobs["released-gatojs"];
  const steps = job?.steps ?? [];

  it("is named New packages with the released GatoJS", () => {
    expect(job?.name).toBe("New packages with the released GatoJS");
  });

  it("checks out the whole history, so the release tags are reachable", () => {
    const checkouts = steps.filter((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );

    expect(checkouts.map((step) => step.with?.["fetch-depth"])).toEqual([0]);
  });

  it("is skipped only for a change of the documentation", () => {
    expect([job?.needs].flat()).toEqual(["changes"]);
    expect(job?.if).toBe(
      "${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}",
    );
  });

  it("runs the script once, after the dependencies are installed, and does not ignore its failure", () => {
    const script = steps.findIndex((step) =>
      step.run?.includes("scripts/gato/ci/create-from-release.sh"),
    );
    const install = steps.findIndex((step) => step.run === "npm ci");

    expect(install).toBeGreaterThanOrEqual(0);
    expect(script).toBeGreaterThan(install);
    expect(steps[script]?.["continue-on-error"]).toBeUndefined();
    expect(job?.["continue-on-error"]).toBeUndefined();
    expect(existsSync(scriptPath)).toBe(true);
  });
});
