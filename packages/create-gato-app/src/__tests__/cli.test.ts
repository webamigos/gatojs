import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USAGE } from "../args.js";
import { run, type CliDeps } from "../cli.js";
import type { FetchLike, HttpResponse } from "../github.js";
import type { Spawn, SpawnResult } from "../source-download.js";
import { CancelledError } from "../questions.js";
import { InterruptedError, type Ui } from "../ui.js";
import { bytesResponse, jsonResponse, statusResponse } from "./fake-http.js";
import {
  rulePrompter,
  scriptedPrompter,
  type PromptCall,
  type PromptInput,
  type PromptRule,
  type ScriptedAnswer,
} from "./fake-prompter.js";
import {
  createClone,
  createRepository,
  gitOutput,
  isolatedGit,
} from "./git-fixture.js";
import {
  base64Wrapped,
  KIT_COMPOSE,
  KIT_COMPOSE_WITH_REDIS,
  KIT_NODE_RANGE,
  writeKit,
  writeLegacyKit,
} from "./kit-fixture.js";

// WHY: macOS lists a directory in name order, so these listings are reversed to prove the wizard sorts
// the offered locales and the files it names itself.
function isListedInReverse(dir: unknown): boolean {
  return (
    String(dir).endsWith(join("src", "app", "messages")) ||
    String(dir).endsWith("my-app")
  );
}

vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...original,
    readdir: (async (...args: Parameters<typeof original.readdir>) => {
      const entries = await original.readdir(...args);
      return isListedInReverse(args[0]) ? [...entries].reverse() : entries;
    }) as typeof original.readdir,
  };
});

vi.mock("node:fs", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs")>();
  return {
    ...original,
    readdirSync: ((...args: Parameters<typeof original.readdirSync>) => {
      const entries = original.readdirSync(...args);
      return isListedInReverse(args[0]) ? [...entries].reverse() : entries;
    }) as typeof original.readdirSync,
  };
});

const SECRET = "ghp_SECRET_TOKEN_123";
const NODE = "/usr/local/bin/node";
const GATO = "/nm/gato-cli/dist/gato.mjs";
const RELEASES_LATEST =
  "https://api.github.com/repos/webamigos/gatojs/releases/latest";
const LATEST_NOT_FOUND = statusResponse(404);
const TAGS_PAGE_1 =
  "https://api.github.com/repos/webamigos/gatojs/tags?per_page=100&page=1";
const CONTENTS_0600 =
  "https://api.github.com/repos/webamigos/gatojs/contents/package.json?ref=v0.60.0";
const CONTENTS_0610 =
  "https://api.github.com/repos/webamigos/gatojs/contents/package.json?ref=v0.61.0";
const GATO_JSON_0600 =
  "https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v0.60.0";
const GATO_JSON_0610 =
  "https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v0.61.0";
const API_TARBALL_0600 =
  "https://api.github.com/repos/webamigos/gatojs/tarball/refs/tags/v0.60.0";
const CODELOAD_TARBALL_0600 =
  "https://codeload.github.com/webamigos/gatojs/tar.gz/refs/tags/v0.60.0";
const CODELOAD_TARBALL_0610 =
  "https://codeload.github.com/webamigos/gatojs/tar.gz/refs/tags/v0.61.0";

const GATO_CREATE = "gato create";
const GIT_INIT = "git init -q";
const NPM_INSTALL = "npm install";
const COMPLETE_LOCKFILE =
  "npm install --package-lock-only --ignore-scripts --no-audit --no-fund";
const LOCKFILE_TASK = "Completing package-lock.json";
const DOCKER_INFO = "docker info";
const COMPOSE_UP = "docker compose up -d --wait";
const MIGRATE = "npx prisma migrate dev --name init";
const GIT_ADD = "git add -A";
const COMMIT =
  "git commit -q --no-verify -m chore: initial commit from GatoJS v0.9.0";
const ADMIN_CREATE = "npm run admin:create -- --email a@b.co";
const COMMIT_HINT = 'git add -A && git commit -m "chore: initial commit"';
const OPEN_APP = "Open http://localhost:3000";
const OPEN_AND_SIGN_IN =
  "Open http://localhost:3000 and sign in as a@b.co (the password is printed above)";
const MAILPIT_LINE = "Emails: http://localhost:8025 (mailpit)";
const STOPPED =
  "Stopped. The partly created project is in my-app; delete it before running create-gato-app again.";
const RETRY_WARNING = "GitHub rejected the token (401); retrying without it.";
const RANDOM_PATTERN = [0, 1, 2, 35, 36, 255];
const AUTH_SECRET = "s".repeat(43);
const DEV_CREDENTIALS = "postgres:postgres";
const PROJECT_ENV = [
  `DATABASE_URL=postgresql://${DEV_CREDENTIALS}@localhost:5432/my_app`,
  `BETTER_AUTH_SECRET=${AUTH_SECRET}`,
  "SMTP_URL=smtp://localhost:1025",
  "ADMIN_EMAIL=",
  "STORAGE_PROVIDER=local",
  "STORAGE_LOCAL_PATH=./volumes/uploads",
  "S3_ENDPOINT=http://localhost:9000",
  "S3_ACCESS_KEY_ID=minioadmin",
  "S3_SECRET_ACCESS_KEY=minioadmin",
  "",
].join("\n");

type SpawnCall = {
  command: string;
  args: string[];
  cwd: string | undefined;
  stdio: "inherit" | "pipe";
};

type Note = { title: string; lines: string[] };

type HarnessOptions = {
  nodeVersion?: string;
  env?: Record<string, string | undefined>;
  gh?: string | null;
  routes?: Record<string, HttpResponse>;
  results?: Record<string, Partial<SpawnResult>>;
  rejects?: string[];
  tarResult?: SpawnResult;
  interactive?: boolean;
  script?: ScriptedAnswer[];
  busy?: number[];
  projectEnvExtra?: string;
  compose?: string;
  kitPackageJson?: unknown;
  cwdName?: string;
  legacyState?: boolean;
  legacySourceVersion?: string;
  bareSource?: boolean;
  platform?: NodeJS.Platform;
  gatoVersion?: string;
  realGit?: boolean;
  projectFiles?: Record<string, string>;
};

type Harness = {
  deps: CliDeps;
  root: string;
  cwd: string;
  kitDir: string;
  projectDir: string;
  calls: SpawnCall[];
  events: string[];
  fetchCalls: { url: string; headers: Record<string, string> }[];
  tempDirs: string[];
  removed: string[];
  logs: string[];
  errors: string[];
  uiLines: string[];
  notes: Note[];
  probed: number[];
  envAtComposeUp: string[];
  prompts: PromptCall[];
};

const createdDirs: string[] = [];

afterEach(async () => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

function label(call: { command: string; args: string[] }): string {
  if (call.command === NODE && call.args[1] === "create") return GATO_CREATE;
  return [call.command, ...call.args].join(" ");
}

async function writeProject(
  projectDir: string,
  extra: string,
  legacyState: boolean,
  compose: string,
  gatoVersion: string,
): Promise<void> {
  await mkdir(projectDir, { recursive: true });
  await writeFile(join(projectDir, ".env"), `${PROJECT_ENV}${extra}`);
  await writeFile(join(projectDir, "docker-compose.yml"), compose);
  const [directory, file, key] = legacyState
    ? [".wa", "kit.json", "kitVersion"]
    : [".gato", "state.json", "gatoVersion"];
  await mkdir(join(projectDir, directory), { recursive: true });
  await writeFile(
    join(projectDir, directory, file),
    JSON.stringify({ [key]: gatoVersion }),
  );
}

async function writeBareSource(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name: "gatojs", engines: { node: KIT_NODE_RANGE } }),
  );
}

async function harness(options: HarnessOptions = {}): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "create-gato-app-cli-"));
  createdDirs.push(root);
  const cwd = join(root, options.cwdName ?? "work");
  const kitDir = join(root, "kit");
  await mkdir(cwd, { recursive: true });
  await mkdir(join(root, "home"), { recursive: true });
  if (options.bareSource) {
    await writeBareSource(kitDir);
  } else if (options.legacySourceVersion === undefined) {
    await writeKit(kitDir, options.kitPackageJson);
  } else {
    await writeLegacyKit(kitDir, options.legacySourceVersion);
  }
  if (options.gatoVersion !== undefined) {
    await writeFile(
      join(kitDir, "gato", "gato.json"),
      JSON.stringify({ version: options.gatoVersion, gatoFormat: 13 }),
    );
  }
  const routes = options.routes ?? {};
  const busy = options.busy ?? [];
  const { prompter, calls: prompts } = scriptedPrompter(options.script ?? []);

  const h: Harness = {
    deps: undefined as unknown as CliDeps,
    root,
    cwd,
    kitDir,
    projectDir: join(cwd, "my-app"),
    calls: [],
    events: [],
    fetchCalls: [],
    tempDirs: [],
    removed: [],
    logs: [],
    errors: [],
    uiLines: [],
    notes: [],
    probed: [],
    envAtComposeUp: [],
    prompts,
  };

  const fetch: FetchLike = async (url, init) => {
    h.fetchCalls.push({ url, headers: init.headers });
    h.events.push(`fetch ${url}`);
    const response = routes[url];
    if (!response) throw new Error(`unexpected request: ${url}`);
    return response;
  };

  const spawn: Spawn = async (command, args, spawnOptions) => {
    const call: SpawnCall = {
      command,
      args,
      cwd: spawnOptions.cwd,
      stdio: spawnOptions.stdio,
    };
    h.calls.push(call);
    const name = label(call);
    h.events.push(`spawn ${name}`);
    if (command === "tar") {
      const target = args[args.indexOf("-C") + 1];
      if (target === undefined) throw new Error("tar without -C");
      if (options.bareSource) {
        await writeBareSource(target);
      } else if (options.legacySourceVersion === undefined) {
        await writeKit(target);
      } else {
        await writeLegacyKit(target, options.legacySourceVersion);
      }
      return options.tarResult ?? { code: 0, stdout: "", stderr: "" };
    }
    if ((options.rejects ?? []).some((key) => name.startsWith(key))) {
      throw new Error(`spawn ${command} ENOENT`);
    }
    if (options.realGit && command === "git") {
      return isolatedGit(args, spawnOptions.cwd);
    }
    const configured = Object.entries(options.results ?? {}).find(([key]) =>
      name.startsWith(key),
    )?.[1];
    const result: SpawnResult = {
      code: 0,
      stdout: name === "npm prefix" ? `${spawnOptions.cwd}\n` : "",
      stderr: "",
      ...configured,
    };
    if (name === GATO_CREATE && result.code === 0) {
      const projectDir = args[2];
      if (projectDir === undefined)
        throw new Error("gato create without a directory");
      await writeProject(
        projectDir,
        options.projectEnvExtra ?? "",
        options.legacyState ?? false,
        options.compose ?? KIT_COMPOSE,
        options.gatoVersion ?? "0.9.0",
      );
      for (const [path, content] of Object.entries(
        options.projectFiles ?? {},
      )) {
        await mkdir(dirname(join(projectDir, path)), { recursive: true });
        await writeFile(join(projectDir, path), content);
      }
    }
    if (name.startsWith("docker compose") && name.includes(" up")) {
      h.envAtComposeUp.push(await readFile(join(h.projectDir, ".env"), "utf8"));
    }
    return result;
  };

  const ui: Ui = {
    intro: (title) => {
      h.uiLines.push(title);
    },
    step: (message) => {
      h.uiLines.push(message);
    },
    info: (message) => {
      h.uiLines.push(message);
    },
    warn: (message) => {
      h.uiLines.push(message);
    },
    note: (title, lines) => {
      h.notes.push({ title, lines });
    },
    outro: (message) => {
      h.uiLines.push(message);
    },
    task: async <T>(taskLabel: string, work: () => Promise<T>): Promise<T> => {
      h.events.push(`task ${taskLabel}`);
      return work();
    },
  };

  h.deps = {
    nodeVersion: options.nodeVersion ?? "v24.15.0",
    platform: options.platform ?? "darwin",
    nodePath: NODE,
    gatoBin: GATO,
    env: options.env ?? {},
    cwd,
    homeDir: join(root, "home"),
    packageVersion: "9.8.7",
    fetch,
    spawn,
    ghAuthToken: async () => options.gh ?? null,
    makeTempDir: async () => {
      const dir = await mkdtemp(join(tmpdir(), "create-gato-app-cli-kit-"));
      createdDirs.push(dir);
      h.tempDirs.push(dir);
      h.events.push("mktemp");
      return dir;
    },
    removeDir: async (dir) => {
      h.removed.push(dir);
      h.events.push("remove");
      await rm(dir, { recursive: true, force: true });
    },
    interactive: options.interactive ?? true,
    prompter,
    ui,
    isPortBusy: async (port) => {
      h.probed.push(port);
      return busy.includes(port);
    },
    randomBytes: (size) =>
      Uint8Array.from(
        { length: size },
        (_, index) => RANDOM_PATTERN[index % 6] ?? 0,
      ),
    log: (line) => {
      h.logs.push(line);
    },
    error: (line) => {
      h.errors.push(line);
    },
  };
  return h;
}

function lines(h: Harness): string[] {
  return [
    ...h.logs,
    ...h.errors,
    ...h.uiLines,
    ...h.notes.flatMap((note) => [note.title, ...note.lines]),
  ].flatMap((line) => line.split("\n"));
}

function output(h: Harness): string {
  return lines(h).join("\n");
}

function steps(h: Harness): string[] {
  return h.calls
    .filter(
      (call) =>
        call.command !== "tar" &&
        !h.tempDirs.some((dir) => call.cwd?.startsWith(dir)),
    )
    .map(label);
}

function callNamed(h: Harness, name: string): SpawnCall {
  const call = h.calls.find((candidate) => label(candidate) === name);
  expect(call, `spawn ${name}`).toBeDefined();
  return call as SpawnCall;
}

function expectOnlySkipInstallSteps(h: Harness): void {
  expect(steps(h)[0]).toBe(GATO_CREATE);
  expect(steps(h)).toHaveLength(3);
  expect(steps(h)).toContain(GIT_INIT);
  expect(steps(h)).toContain(COMPLETE_LOCKFILE);
}

function npmCalls(h: Harness): SpawnCall[] {
  return h.calls.filter((call) => call.command === "npm");
}

function recordWarnings(h: Harness): string[] {
  const warnings: string[] = [];
  h.deps.ui = {
    ...h.deps.ui,
    warn: (message) => {
      warnings.push(message);
    },
  };
  return warnings;
}

function nextStepsOf(h: Harness): string[] {
  const note = h.notes.find((candidate) => candidate.title === "Next steps");
  expect(note, "Next steps note").toBeDefined();
  return (note as Note).lines;
}

function databaseUrlOf(env: string[]) {
  const values = env
    .filter((line) => line.startsWith("DATABASE_URL="))
    .map((line) => line.slice("DATABASE_URL=".length));
  expect(values).toHaveLength(1);
  const parsed = new URL(values[0] ?? "");
  return {
    protocol: parsed.protocol,
    username: parsed.username,
    password: parsed.password,
    hostname: parsed.hostname,
    port: parsed.port,
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
  };
}

function devDatabaseOnPort(port: string) {
  return {
    protocol: "postgresql:",
    username: "postgres",
    password: "postgres",
    hostname: "localhost",
    port,
    pathname: "/my_app",
    search: "",
    hash: "",
  };
}

async function projectEnv(h: Harness): Promise<string[]> {
  const path = join(h.projectDir, ".env");
  expect(existsSync(path), `${path} exists`).toBe(true);
  return (await readFile(path, "utf8")).split("\n");
}

function contentsResponse(packageJson: unknown): HttpResponse {
  return jsonResponse({
    encoding: "base64",
    content: base64Wrapped(JSON.stringify(packageJson)),
  });
}

const KIT_PACKAGE = contentsResponse({
  name: "gatojs",
  engines: { node: KIT_NODE_RANGE },
});

const GATO_JSON_SUPPORTED = contentsResponse({
  version: "0.60.0",
  gatoFormat: 13,
});

describe("run: pomoc i wersja", () => {
  it("--version wypisuje dokładnie wersję pakietu i nic więcej nie robi", async () => {
    const h = await harness();
    await expect(run(["--version"], h.deps)).resolves.toBe(0);
    expect(h.logs).toEqual(["9.8.7"]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(h.tempDirs).toEqual([]);
  });

  it("--help wypisuje opis użycia", async () => {
    const h = await harness();
    await expect(run(["--help"], h.deps)).resolves.toBe(0);
    expect(h.logs).toContain(USAGE);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("--help działa także na nieobsługiwanym Node", async () => {
    const h = await harness({ nodeVersion: "v20.0.0" });
    await expect(run(["--help"], h.deps)).resolves.toBe(0);
  });
});

describe("run: błędy argumentów", () => {
  it.each([
    [
      ["app", "--source", "../kit", "--gato-version", "0.60.0"],
      "--source and --gato-version cannot be used together",
    ],
    [["--yes"], "Missing project directory."],
    [["my-app", "--nope"], "Unknown option: --nope"],
    [["my-app", "--title", 'A"B', "--yes"], "--title: "],
    [
      ["my-app", "--setup", "--skip-docker"],
      "--setup needs npm install and Docker",
    ],
    [
      ["my-app", "--yes", "--locales", "en_us"],
      'invalid locale "en_us": use "en-US"',
    ],
    [
      ["my-app", "--yes", "--locales", "de", "--default-locale", "en"],
      'default locale "en" is not in locales: de',
    ],
  ])(
    "%j kończy się kodem 1 bez pobierania i bez procesów",
    async (argv, message) => {
      const h = await harness({
        routes: {
          [RELEASES_LATEST]: LATEST_NOT_FOUND,
          [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
        },
      });
      await expect(run(argv, h.deps)).resolves.toBe(1);
      expect(output(h)).toContain(message);
      expect(h.fetchCalls).toEqual([]);
      expect(h.calls).toEqual([]);
      expect(h.tempDirs).toEqual([]);
    },
  );
});

describe("run: katalog docelowy i terminal", () => {
  it("istniejący niepusty katalog kończy się kodem 1 bez pobierania i procesów", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
      },
    });
    await mkdir(h.projectDir);
    await writeFile(join(h.projectDir, "README.md"), "x");
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(lines(h)).toContain(
      `Directory ${h.projectDir} exists and is not empty (README.md); choose another name or empty it.`,
    );
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("istniejący pusty katalog jest w porządku", async () => {
    const h = await harness();
    await mkdir(h.projectDir);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expectOnlySkipInstallSteps(h);
  });

  it("bez terminala i bez --yes kończy się kodem 1 przed pobieraniem", async () => {
    const h = await harness({
      interactive: false,
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
      },
    });
    await expect(run(["my-app"], h.deps)).resolves.toBe(1);
    expect(
      lines(h).some((line) =>
        line.startsWith("No terminal for questions: pass --yes"),
      ),
    ).toBe(true);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("bez terminala z --yes kreator działa", async () => {
    const h = await harness({ interactive: false });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expectOnlySkipInstallSteps(h);
  });

  it("anulowanie pytań kończy się kodem 1, bez gato create i bez katalogu projektu", async () => {
    const h = await harness({
      script: [
        { method: "multiselect", answer: new CancelledError("cancelled") },
      ],
    });
    await expect(run(["my-app", "--source", h.kitDir], h.deps)).resolves.toBe(
      1,
    );
    expect(h.uiLines).toContain(
      "Cancelled. Nothing was created. Run npx create-gato-app again to start over.",
    );
    expect(h.errors).toEqual([]);
    expect(steps(h)).toEqual([DOCKER_INFO]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("nieznany moduł z --modules kończy się kodem 1 bez gato create", async () => {
    const h = await harness();
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--modules", "nope"],
        h.deps,
      ),
    ).resolves.toBe(1);
    expect(output(h)).toContain(
      'Unknown module "nope". Available: api-keys, storage, uploads.',
    );
    expect(steps(h)).toEqual([DOCKER_INFO]);
  });

  it("lokalny kit bez package.json nie jest checkoutem GatoJS", async () => {
    const h = await harness();
    const empty = join(h.root, "empty-kit");
    await mkdir(empty);
    await expect(
      run(["my-app", "--source", empty, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain(
      `${empty} is not a GatoJS checkout (no package.json)`,
    );
    expect(steps(h)).toEqual([]);
  });
});

describe("run: lokalny kit z --yes --skip-docker", () => {
  it("uruchamia gato create z odpowiedziami, potem git init, npm install i commit w katalogu projektu", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).toEqual([
      GATO_CREATE,
      GIT_INIT,
      NPM_INSTALL,
      GIT_ADD,
      COMMIT,
    ]);
    const create = callNamed(h, GATO_CREATE);
    expect(create.command).toBe(NODE);
    expect(create.args).toEqual([
      GATO,
      "create",
      h.projectDir,
      "--yes",
      "--no-install",
      "--no-git",
      "--modules=",
      "--locales=en",
      "--default-locale=en",
      "--title=My App",
      "--name=my-app",
      `--source=${h.kitDir}`,
    ]);
    expect(create.stdio).toBe("pipe");
    for (const name of [GIT_INIT, NPM_INSTALL, GIT_ADD, COMMIT]) {
      expect(callNamed(h, name).cwd).toBe(h.projectDir);
    }
    expect(callNamed(h, COMMIT).args).toEqual([
      "commit",
      "-q",
      "--no-verify",
      "-m",
      "chore: initial commit from GatoJS v0.9.0",
    ]);
  });

  it("nie uruchamia dockera ani migracji", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(h.calls.some((call) => call.command === "docker")).toBe(false);
    expect(h.calls.some((call) => call.command === "npx")).toBe(false);
  });

  it("dopisuje do .env COMPOSE_PROJECT_NAME z przyrostkiem z randomBytes i nie rusza reszty", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(env).toContain("COMPOSE_PROJECT_NAME=my-app-abc9ad");
    expect(
      env.filter((line) => line.startsWith("COMPOSE_PROJECT_NAME=")),
    ).toHaveLength(1);
    expect(env).toContain(`BETTER_AUTH_SECRET=${AUTH_SECRET}`);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
    expect(env).toContain("ADMIN_EMAIL=");
  });

  it("istniejący COMPOSE_PROJECT_NAME zostaje bez zmian", async () => {
    const h = await harness({
      projectEnvExtra: "COMPOSE_PROJECT_NAME=keep-me\n",
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(env).toContain("COMPOSE_PROJECT_NAME=keep-me");
    expect(
      env.filter((line) => line.startsWith("COMPOSE_PROJECT_NAME=")),
    ).toEqual(["COMPOSE_PROJECT_NAME=keep-me"]);
  });

  it("the next steps are Docker with the way without it, the migration, the admin and dev, without npm install and the commit", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toEqual([
      "cd my-app",
      "docker compose up -d --wait",
      "Your own PostgreSQL instead: set DATABASE_URL in .env, and leave out docker compose.",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("does not say the project is ready when the database is not set up", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(h.uiLines.at(-1)).toBe(
      "Created My App in my-app. Finish the setup with the steps below.",
    );
    expect(output(h)).not.toContain("Done:");
  });

  it("wyjście gato create nie trafia do użytkownika, gdy się udało", async () => {
    const h = await harness({
      results: {
        [GATO_CREATE]: { stdout: "Projekt gotowy", stderr: "Ostrzeżenie" },
      },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain("Projekt gotowy");
    expect(output(h)).not.toContain("Ostrzeżenie");
  });

  it("względny --source jest liczony od cwd", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", "../kit", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(callNamed(h, GATO_CREATE).args.at(-1)).toBe(`--source=${h.kitDir}`);
  });

  it("--cli-source i --admin-email trafiają do gato create", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-install",
          "--cli-source",
          "/t/gato-cli.tgz",
          "--admin-email",
          "a@b.co",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(callNamed(h, GATO_CREATE).args).toEqual([
      GATO,
      "create",
      h.projectDir,
      "--yes",
      "--no-install",
      "--no-git",
      "--modules=",
      "--locales=en",
      "--default-locale=en",
      "--title=My App",
      "--name=my-app",
      "--admin-email=a@b.co",
      "--cli-source=/t/gato-cli.tgz",
      `--source=${h.kitDir}`,
    ]);
  });
});

describe("run: --skip-install", () => {
  it("runs only gato create, git init and the lockfile step, without a commit", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expectOnlySkipInstallSteps(h);
    expect(nextStepsOf(h).slice(0, 2)).toEqual(["cd my-app", "npm install"]);
    expect(nextStepsOf(h)).toContain(COMMIT_HINT);
  });

  it("dalej zapisuje COMPOSE_PROJECT_NAME", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(await projectEnv(h)).toContain("COMPOSE_PROJECT_NAME=my-app-abc9ad");
  });
});

describe("run: --skip-install completes package-lock.json", () => {
  it.each([
    ["--skip-install", ["--skip-install"]],
    ["--no-install", ["--no-install"]],
    ["--skip-install --no-git", ["--skip-install", "--no-git"]],
  ])(
    "%s runs npm once, only for the lockfile, in the project directory after gato create",
    async (_name, flags) => {
      const h = await harness();
      await expect(
        run(["my-app", "--source", h.kitDir, "--yes", ...flags], h.deps),
      ).resolves.toBe(0);
      expect(npmCalls(h)).toEqual([
        {
          command: "npm",
          args: [
            "install",
            "--package-lock-only",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
          ],
          cwd: h.projectDir,
          stdio: "pipe",
        },
      ]);
      const task = h.events.indexOf(`task ${LOCKFILE_TASK}`);
      expect(task).toBeGreaterThan(h.events.indexOf(`spawn ${GATO_CREATE}`));
      expect(h.events[task + 1]).toBe(`spawn ${COMPLETE_LOCKFILE}`);
    },
  );

  it("a failing npm gives one warning with its stderr, exit code 0 and npm install in the next steps", async () => {
    const h = await harness({
      results: {
        [COMPLETE_LOCKFILE]: { code: 1, stderr: "npm error code ENOTFOUND" },
      },
    });
    const warnings = recordWarnings(h);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(warnings).toEqual([
      "Could not complete package-lock.json, so npm ci will fail until you run npm install:\nnpm error code ENOTFOUND",
    ]);
    expect(h.errors).toEqual([]);
    expect(nextStepsOf(h).slice(0, 2)).toEqual(["cd my-app", "npm install"]);
  });

  it("npm that cannot start gives one warning with the reason and exit code 0", async () => {
    const h = await harness({ rejects: [COMPLETE_LOCKFILE] });
    const warnings = recordWarnings(h);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^Could not complete package-lock\.json, [^]*spawn npm ENOENT$/,
    );
    expect(h.errors).toEqual([]);
    expect(nextStepsOf(h)).toContain("npm install");
  });

  it("a completed lockfile gives no warning, keeps npm install in the next steps and makes no commit", async () => {
    const h = await harness();
    const warnings = recordWarnings(h);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).toContain(COMPLETE_LOCKFILE);
    expect(warnings).toEqual([]);
    expect(nextStepsOf(h).slice(0, 2)).toEqual(["cd my-app", "npm install"]);
    expect(nextStepsOf(h)).toContain(COMMIT_HINT);
    expect(steps(h)).not.toContain(GIT_ADD);
    expect(steps(h)).not.toContain(COMMIT);
  });

  it.each([
    ["with Docker", []],
    ["with --skip-docker", ["--skip-docker"]],
  ])(
    "without --skip-install, %s, npm install runs in full and never only for the lockfile",
    async (_name, flags) => {
      const h = await harness();
      await expect(
        run(["my-app", "--source", h.kitDir, "--yes", ...flags], h.deps),
      ).resolves.toBe(0);
      expect(npmCalls(h).map(label)).toEqual([NPM_INSTALL]);
      expect(h.events).not.toContain(`task ${LOCKFILE_TASK}`);
    },
  );

  it("a failed gato create exits 1 without running npm", async () => {
    const h = await harness({
      results: { [GATO_CREATE]: { code: 2, stderr: "boom" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(npmCalls(h)).toEqual([]);
  });
});

describe("run: pełna konfiguracja z --yes", () => {
  it("przy wolnych portach uruchamia Dockera, instalację, migrację i commit w tej kolejności", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      DOCKER_INFO,
      COMPOSE_UP,
      GIT_INIT,
      NPM_INSTALL,
      MIGRATE,
      GIT_ADD,
      COMMIT,
    ]);
    expect(callNamed(h, COMPOSE_UP).cwd).toBe(h.projectDir);
    expect(callNamed(h, MIGRATE).cwd).toBe(h.projectDir);
    expect(nextStepsOf(h)).toEqual([
      "cd my-app",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
      MAILPIT_LINE,
    ]);
    expect(h.uiLines.at(-1)).toBe("Done: My App is ready in my-app.");
  });

  it("probes the app, db and mail ports before docker info", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect([...h.probed].sort((a, b) => a - b)).toEqual([
      1025, 3000, 5432, 8025,
    ]);
  });

  it(".env ma COMPOSE_PROJECT_NAME, zanim ruszy docker compose up", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(h.envAtComposeUp).toHaveLength(1);
    expect(h.envAtComposeUp[0]?.split("\n")).toContain(
      "COMPOSE_PROJECT_NAME=my-app-abc9ad",
    );
  });

  it("z --admin-email tworzy administratora po migracji, przed commitem, na terminalu użytkownika", async () => {
    const h = await harness();
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      DOCKER_INFO,
      COMPOSE_UP,
      GIT_INIT,
      NPM_INSTALL,
      MIGRATE,
      ADMIN_CREATE,
      GIT_ADD,
      COMMIT,
    ]);
    expect(callNamed(h, ADMIN_CREATE).stdio).toBe("inherit");
    expect(callNamed(h, ADMIN_CREATE).cwd).toBe(h.projectDir);
    expect(nextStepsOf(h)).toEqual([
      "cd my-app",
      "npm run dev",
      OPEN_AND_SIGN_IN,
      MAILPIT_LINE,
    ]);
  });

  it("the app address in the next steps comes from APP_URL in the project .env", async () => {
    const h = await harness({
      projectEnvExtra: "APP_URL=http://localhost:3100\n",
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toContain(
      "Open http://localhost:3100 and sign in as a@b.co (the password is printed above)",
    );
  });

  it("a mail provider other than the local mailpit gives no Emails line", async () => {
    const h = await harness();
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--mail-provider", "console"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(nextStepsOf(h).some((step) => step.startsWith("Emails:"))).toBe(
      false,
    );
  });

  it("--modules none creates the project with no modules", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-install",
          "--modules",
          "none",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(callNamed(h, GATO_CREATE).args).toContain("--modules=");
  });

  it("uploads z S3 uruchamia profil s3, sprawdza porty MinIO i zapisuje magazyn w .env", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--modules",
          "uploads",
          "--storage",
          "s3",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).toContain("docker compose --profile s3 up -d --wait");
    expect(steps(h)).not.toContain(COMPOSE_UP);
    expect(h.probed).toEqual(expect.arrayContaining([5432, 9000, 9001]));
    expect(callNamed(h, GATO_CREATE).args).toContain(
      "--modules=storage,uploads",
    );
    const env = await projectEnv(h);
    expect(env).toContain("STORAGE_PROVIDER=s3");
    expect(env).toContain("S3_ENDPOINT=http://localhost:9000");
    expect(env).not.toContain("STORAGE_PROVIDER=local");
  });

  it("uploads z lokalnym magazynem nie włącza profilu s3 ani portów MinIO", async () => {
    const h = await harness();
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--modules", "uploads"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).toContain(COMPOSE_UP);
    expect(h.probed).not.toContain(9000);
    expect(await projectEnv(h)).toContain("STORAGE_PROVIDER=local");
  });

  it("DB_PORT z otoczenia zmienia sprawdzany port bazy", async () => {
    const h = await harness({ env: { DB_PORT: "5544" } });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(h.probed).toContain(5544);
    expect(h.probed).not.toContain(5432);
  });
});

describe("run: porażki kroków", () => {
  it("a busy port whose variable is set in the shell env skips Docker and migration, installs, commits and exits 1", async () => {
    const h = await harness({ env: { DB_PORT: "5544" }, busy: [5544] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(steps(h)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      GIT_INIT,
      NPM_INSTALL,
      GIT_ADD,
      COMMIT,
    ]);
    expect(output(h)).toContain(
      "Port 5544 (DB_PORT, service db) is already in use, so the Docker services were not started.",
    );
    expect(nextStepsOf(h)).toContain("docker compose up -d --wait");
    expect(nextStepsOf(h)).toContain("npx prisma migrate dev --name init");
    const env = await projectEnv(h);
    expect(env.filter((line) => line.startsWith("DB_PORT="))).toEqual([]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
  });

  it("with --setup an unavailable Docker exits 1 without compose and migration", async () => {
    const h = await harness({
      results: { [DOCKER_INFO]: { code: 1, stderr: "Cannot connect" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--setup"], h.deps),
    ).resolves.toBe(1);
    expect(steps(h).filter((name) => name === DOCKER_INFO)).toHaveLength(2);
    expect(steps(h).some((name) => name.startsWith("docker compose"))).toBe(
      false,
    );
    expect(steps(h)).not.toContain(MIGRATE);
    expect(output(h)).toContain("Docker is not available");
  });

  it("nieudane docker compose up pomija migrację i admina, ale commituje i kończy się kodem 1", async () => {
    const h = await harness({
      results: { "docker compose": { code: 1, stderr: "port is allocated" } },
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(1);
    expect(steps(h)).not.toContain(MIGRATE);
    expect(steps(h)).not.toContain(ADMIN_CREATE);
    expect(steps(h)).toContain(NPM_INSTALL);
    expect(steps(h).at(-1)).toBe(COMMIT);
    expect(output(h)).toContain("docker compose up failed");
  });

  it("nieudane npm install pomija migrację i commit i kończy się kodem 1", async () => {
    const h = await harness({
      results: { [NPM_INSTALL]: { code: 1, stderr: "ERESOLVE" } },
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(1);
    expect(steps(h)).not.toContain(MIGRATE);
    expect(steps(h)).not.toContain(ADMIN_CREATE);
    expect(steps(h)).not.toContain(GIT_ADD);
    expect(steps(h)).not.toContain(COMMIT);
    expect(output(h)).toContain("npm install failed");
    expect(nextStepsOf(h)).toContain("npm install");
    expect(nextStepsOf(h)).toContain(COMMIT_HINT);
  });

  it("nieudane npm install bez Dockera też nie commituje", async () => {
    const h = await harness({ results: { [NPM_INSTALL]: { code: 1 } } });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(1);
    expect(steps(h)).toEqual([GATO_CREATE, GIT_INIT, NPM_INSTALL]);
  });

  it("nieudana migracja pomija admin:create, commituje i kończy się kodem 1", async () => {
    const h = await harness({
      results: { "npx prisma": { code: 1, stderr: "P1001" } },
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(1);
    expect(steps(h)).toContain(MIGRATE);
    expect(steps(h)).not.toContain(ADMIN_CREATE);
    expect(steps(h).at(-1)).toBe(COMMIT);
    expect(nextStepsOf(h)).toContain("npx prisma migrate dev --name init");
  });

  it("nieudane admin:create kończy się kodem 1", async () => {
    const h = await harness({
      results: { "npm run admin:create": { code: 1 } },
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(1);
    expect(nextStepsOf(h)).toContain("npm run admin:create -- --email a@b.co");
  });

  it("nieudany pierwszy commit to tylko ostrzeżenie z kodem 0", async () => {
    const h = await harness({
      results: { "git commit": { code: 1, stderr: "Author identity unknown" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).toContain("Could not create the first commit");
    expect(nextStepsOf(h)).toContain(COMMIT_HINT);
  });

  it("--no-git nie uruchamia git", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--no-git"], h.deps),
    ).resolves.toBe(0);
    expect(h.calls.some((call) => call.command === "git")).toBe(false);
    expect(nextStepsOf(h)).not.toContain(COMMIT_HINT);
  });

  it("nieudane gato create pokazuje jego wyjście, kończy się kodem 1 i nic więcej nie uruchamia", async () => {
    const h = await harness({
      results: { [GATO_CREATE]: { code: 2, stderr: "boom" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain("boom");
    expect(steps(h)).toEqual([DOCKER_INFO, GATO_CREATE]);
  });
});

describe("run: porty z .env projektu i dodatkowe porażki", () => {
  it("DB_PORT z .env projektu zmienia sprawdzany port, a zakomentowana linia nie", async () => {
    const h = await harness({
      projectEnvExtra: "DB_PORT=5544\n# DB_PORT=6000\n",
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(h.probed).toContain(5544);
    expect(h.probed).not.toContain(5432);
    expect(h.probed).not.toContain(6000);
  });

  it("busy MinIO ports move to distinct free ports and compose runs with the s3 profile", async () => {
    const h = await harness({ busy: [9000, 9001] });
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--modules",
          "uploads",
          "--storage",
          "s3",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).toContain("docker compose --profile s3 up -d --wait");
    expect(h.envAtComposeUp).toHaveLength(1);
    const envAtUp = h.envAtComposeUp[0]?.split("\n") ?? [];
    expect(envAtUp).toContain("MINIO_PORT=9002");
    expect(envAtUp).toContain("MINIO_CONSOLE_PORT=9003");
    expect(envAtUp).toContain("S3_ENDPOINT=http://localhost:9002");
    expect(envAtUp).not.toContain("S3_ENDPOINT=http://localhost:9000");
  });

  it("nieudany git init ostrzega, nie commituje i nie podpowiada commita", async () => {
    const h = await harness({
      results: { [GIT_INIT]: { code: 1, stderr: "fatal" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).not.toContain(GIT_ADD);
    expect(steps(h)).not.toContain(COMMIT);
    expect(nextStepsOf(h)).not.toContain(COMMIT_HINT);
  });

  it("nieudany git add nie uruchamia git commit i ostrzega", async () => {
    const h = await harness({
      results: { [GIT_ADD]: { code: 1, stderr: "fatal" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).toContain(GIT_ADD);
    expect(steps(h)).not.toContain(COMMIT);
    expect(output(h)).toContain("Could not create the first commit");
  });

  it("with --setup a missing docker program exits 1 with the Docker-not-available message", async () => {
    const h = await harness({ rejects: ["docker"] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--setup"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain("Docker is not available");
    expect(steps(h).some((name) => name.startsWith("docker compose"))).toBe(
      false,
    );
    expect(steps(h)).not.toContain(MIGRATE);
  });

  it("odrzucone uruchomienie admin:create kończy się kodem 1", async () => {
    const h = await harness({ rejects: ["npm run admin:create"] });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(1);
  });
});

describe("run: pytania interaktywne", () => {
  it("odpowiedzi z promptera trafiają do gato create i .env", async () => {
    const h = await harness({
      script: [
        { method: "multiselect", answer: ["uploads"] },
        { method: "multiselect", answer: ["pl"] },
        { method: "text", answer: "" },
        { method: "text", answer: "Sklep" },
        { method: "text", answer: "" },
        { method: "select", answer: "local" },
        { method: "select", answer: "docker" },
        { method: "select", answer: "smtp" },
        { method: "text", answer: "127.0.0.1" },
        { method: "confirm", answer: false },
      ],
    });
    await expect(run(["my-app", "--source", h.kitDir], h.deps)).resolves.toBe(
      0,
    );
    expect(callNamed(h, GATO_CREATE).args).toEqual([
      GATO,
      "create",
      h.projectDir,
      "--yes",
      "--no-install",
      "--no-git",
      "--modules=storage,uploads",
      "--locales=pl",
      "--default-locale=pl",
      "--title=Sklep",
      "--name=my-app",
      `--source=${h.kitDir}`,
    ]);
    expect(steps(h).filter((name) => name.startsWith("docker"))).toEqual([
      DOCKER_INFO,
    ]);
    expect(await projectEnv(h)).toContain("STORAGE_PROVIDER=local");
  });

  it("a chosen relay goes to .env with SMTP_URL blanked", async () => {
    const h = await harness({
      script: [
        { method: "multiselect", answer: [] },
        { method: "multiselect", answer: ["en"] },
        { method: "text", answer: "" },
        { method: "text", answer: "Sklep" },
        { method: "text", answer: "" },
        { method: "select", answer: "docker" },
        { method: "select", answer: "smtp" },
        { method: "text", answer: "relay.internal" },
        { method: "text", answer: "2525" },
        { method: "text", answer: "" },
        { method: "confirm", answer: false },
      ],
    });
    await expect(run(["my-app", "--source", h.kitDir], h.deps)).resolves.toBe(
      0,
    );
    const env = await projectEnv(h);
    expect(env.filter((line) => line.startsWith("SMTP_URL="))).toEqual([
      "SMTP_URL=",
    ]);
    expect(env).toContain("MAIL_PROVIDER=smtp");
    expect(env).toContain("SMTP_HOST=relay.internal");
    expect(env).toContain("SMTP_PORT=2525");
    expect(env.some((line) => line.startsWith("SMTP_USER="))).toBe(false);
  });
});

describe("run: locales passed to gato create", () => {
  function createArgs(h: Harness): string[] {
    return callNamed(h, GATO_CREATE).args;
  }

  it.each([
    [[], ["--locales=en", "--default-locale=en"]],
    [
      ["--locales", "pl"],
      ["--locales=pl", "--default-locale=pl"],
    ],
    [
      ["--locales", "de"],
      ["--locales=de", "--default-locale=de"],
    ],
    [
      ["--locales", "pl,en", "--default-locale", "en"],
      ["--locales=pl,en", "--default-locale=en"],
    ],
  ])("--yes %j delegates %j", async (flags, expected) => {
    const h = await harness();
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--skip-install", ...flags],
        h.deps,
      ),
    ).resolves.toBe(0);
    const delegated = createArgs(h).filter(
      (arg) =>
        arg.startsWith("--locales=") || arg.startsWith("--default-locale="),
    );
    expect(delegated).toEqual(expected);
  });

  it("the wizard offers the locales the GatoJS checkout ships and delegates the chosen default", async () => {
    const offered: string[] = [];
    const h = await harness({
      script: [
        { method: "multiselect", answer: [] },
        {
          method: "multiselect",
          answer: (input: PromptInput) => {
            offered.push(
              ...(input.options ?? []).map((option) => option.value),
            );
            return ["en", "pl"];
          },
        },
        { method: "text", answer: "cs" },
        { method: "select", answer: "pl" },
        { method: "text", answer: "Sklep" },
        { method: "text", answer: "" },
        { method: "select", answer: "console" },
        { method: "confirm", answer: false },
      ],
    });
    await writeFile(
      join(h.kitDir, "src", "app", "messages", "de.json"),
      '{ "common": { "save": "Speichern" } }\n',
    );
    await expect(
      run(["my-app", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect([...offered].sort()).toEqual(["de", "en", "pl"]);
    expect(createArgs(h)).toContain("--locales=en,pl,cs");
    expect(createArgs(h)).toContain("--default-locale=pl");
  });
});

describe("run: languages without a translation", () => {
  function languageNotes(h: Harness): string[] {
    const printed: string[] = [];
    h.deps.ui = {
      ...h.deps.ui,
      info: (message) => {
        printed.push(message);
      },
    };
    return printed;
  }

  function aboutLanguages(printed: string[]): string[] {
    return printed.filter((line) => /language|English|locale/i.test(line));
  }

  it("--yes --locales en,de says once that de starts in English", async () => {
    const h = await harness();
    const printed = languageNotes(h);
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-install",
          "--locales",
          "en,de",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(aboutLanguages(printed)).toEqual([
      "These languages start as English copies: de. Translate src/app/messages/<code>.json and src/features/*/i18n/<code>.json.",
    ]);
  });

  it.each([[["--locales", "en"]], [["--locales", "pl,en"]], [[]]])(
    "--yes %j says nothing about languages",
    async (flags) => {
      const h = await harness();
      const printed = languageNotes(h);
      await expect(
        run(
          ["my-app", "--source", h.kitDir, "--yes", "--skip-install", ...flags],
          h.deps,
        ),
      ).resolves.toBe(0);
      expect(aboutLanguages(printed)).toEqual([]);
      expect(output(h)).not.toContain("English copies");
    },
  );

  it("names the typed language after the last question, not the shipped ones", async () => {
    const promptsAtNote: number[] = [];
    const h = await harness({
      script: [
        { method: "multiselect", answer: [] },
        { method: "multiselect", answer: ["en", "pl"] },
        { method: "text", answer: "cs" },
        { method: "select", answer: "en" },
        { method: "text", answer: "Sklep" },
        { method: "text", answer: "" },
        { method: "select", answer: "console" },
        { method: "confirm", answer: false },
      ],
    });
    h.deps.ui = {
      ...h.deps.ui,
      info: (message) => {
        if (message.includes("English copies")) {
          promptsAtNote.push(h.prompts.length);
          h.uiLines.push(message);
        }
      },
    };
    await expect(
      run(["my-app", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(h.uiLines).toContain(
      "These languages start as English copies: cs. Translate src/app/messages/<code>.json and src/features/*/i18n/<code>.json.",
    );
    expect(promptsAtNote).toEqual([h.prompts.length]);
  });

  it("says nothing when the checkout does not tell which languages it ships", async () => {
    const h = await harness();
    const printed = languageNotes(h);
    await rm(join(h.kitDir, "src", "app", "messages"), { recursive: true });
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-install",
          "--locales",
          "de",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(aboutLanguages(printed)).toEqual([]);
  });
});

describe("run: offered languages", () => {
  it("offers only the .json message files of the checkout, in code point order", async () => {
    const offered: string[][] = [];
    const h = await harness({
      script: [
        { method: "multiselect", answer: [] },
        {
          method: "multiselect",
          answer: (input: PromptInput) => {
            offered.push((input.options ?? []).map((option) => option.value));
            return ["en"];
          },
        },
        { method: "text", answer: "" },
        { method: "text", answer: "Sklep" },
        { method: "text", answer: "" },
        { method: "select", answer: "console" },
        { method: "confirm", answer: false },
      ],
    });
    const messagesDir = join(h.kitDir, "src", "app", "messages");
    await writeFile(
      join(messagesDir, "de.json"),
      '{ "common": { "save": "Speichern" } }\n',
    );
    await writeFile(join(messagesDir, "README.md"), "# Messages\n");
    await expect(
      run(["my-app", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(offered).toEqual([["de", "en", "pl"]]);
  });
});

describe("run: mail in .env", () => {
  it("--yes without mail flags keeps the local mailpit SMTP_URL and writes no MAIL_PROVIDER", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(env.filter((line) => line.startsWith("SMTP_URL="))).toEqual([
      "SMTP_URL=smtp://localhost:1025",
    ]);
    expect(env.some((line) => line.startsWith("MAIL_PROVIDER="))).toBe(false);
  });

  it("--yes --mail-provider console writes MAIL_PROVIDER=console and an empty SMTP_URL", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-docker",
          "--mail-provider",
          "console",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(env).toContain("MAIL_PROVIDER=console");
    expect(env.filter((line) => line.startsWith("SMTP_URL="))).toEqual([
      "SMTP_URL=",
    ]);
  });

  it("--yes --mail-provider resend writes the key", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-docker",
          "--mail-provider",
          "resend",
          "--resend-api-key",
          "re_x",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(env).toContain("MAIL_PROVIDER=resend");
    expect(env).toContain("RESEND_API_KEY=re_x");
    expect(env.filter((line) => line.startsWith("SMTP_URL="))).toEqual([
      "SMTP_URL=",
    ]);
  });
});

describe("run: zakres Node z kitu", () => {
  it("kit wymagający ^24.0.0 odrzuca Node v22.23.2 przed jakimkolwiek procesem, także z --yes", async () => {
    const h = await harness({
      nodeVersion: "v22.23.2",
      kitPackageJson: { engines: { node: "^24.0.0" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain("too old");
    expect(h.calls).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("z --skip-install ten sam Node tylko ostrzega i kreator idzie dalej", async () => {
    const h = await harness({
      nodeVersion: "v22.23.2",
      kitPackageJson: { engines: { node: "^24.0.0" } },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).toContain("too old");
    expectOnlySkipInstallSteps(h);
  });

  it("nieparzysty Node jest odrzucony z zakresem kitu", async () => {
    const h = await harness({ nodeVersion: "v23.3.0" });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain(
      `Node 23.3.0 is an unsupported odd-numbered release line: GatoJS supports Node ${KIT_NODE_RANGE}.`,
    );
    expect(h.calls).toEqual([]);
  });

  it("kit bez engines.node jest sprawdzany względem >=22", async () => {
    const h = await harness({
      nodeVersion: "v21.7.3",
      kitPackageJson: { name: "gatojs" },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain(
      "Node 21.7.3 is too old: GatoJS needs Node >=22.",
    );
    expect(h.calls).toEqual([]);
  });

  it("kit bez engines.node przepuszcza Node 22.1.0", async () => {
    const h = await harness({
      nodeVersion: "v22.1.0",
      kitPackageJson: { name: "gatojs" },
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expectOnlySkipInstallSteps(h);
  });
});

describe("run: pobieranie kitu", () => {
  it("bez --gato-version pobiera listę tagów, potem package.json najwyższego tagu, potem archiwum", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([
          { name: "v0.60.0" },
          { name: "v0.61.0" },
          { name: "v0.10.0-rc.1" },
        ]),
        [CONTENTS_0610]: KIT_PACKAGE,
        [GATO_JSON_0610]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0610]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_0610,
      GATO_JSON_0610,
      CODELOAD_TARBALL_0610,
    ]);
  });

  it("za stary Node wobec engines kitu z GitHuba jest odrzucony przed pobraniem archiwum", async () => {
    const h = await harness({
      nodeVersion: "v22.1.0",
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_0600,
    ]);
    expect(output(h)).toContain("too old");
    expect(h.calls).toEqual([]);
    expect(h.removed).toEqual(h.tempDirs);
  });

  it("--yes nie omija sprawdzenia Node przy pobieraniu wskazanej wersji", async () => {
    const h = await harness({
      nodeVersion: "v20.0.0",
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--gato-version", "0.60.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([CONTENTS_0600]);
    expect(output(h)).toContain(
      `Node 20.0.0 is too old: GatoJS needs Node ${KIT_NODE_RANGE}.`,
    );
    expect(h.calls).toEqual([]);
  });

  it("kit z GitHuba bez engines.node przepuszcza Node 22.1.0", async () => {
    const h = await harness({
      nodeVersion: "v22.1.0",
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
        [CONTENTS_0600]: contentsResponse({ name: "gatojs" }),
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_0600,
      GATO_JSON_0600,
      CODELOAD_TARBALL_0600,
    ]);
  });

  it("niezrozumiały zakres Node kitu daje ostrzeżenie i sprawdzenie względem >=22", async () => {
    const h = await harness({
      routes: {
        [CONTENTS_0600]: contentsResponse({ engines: { node: "22.x" } }),
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(output(h)).toContain(
      `This GatoJS version's Node range "22.x" is not one create-gato-app understands; checking against >=22 instead.`,
    );
  });

  it("pobiera wskazaną wersję z tokenem z env, przekazuje kit do gato create i usuwa katalog tymczasowy", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: "tok" },
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [API_TARBALL_0600]: bytesResponse([31, 139]),
      },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      CONTENTS_0600,
      GATO_JSON_0600,
      API_TARBALL_0600,
    ]);
    expect(h.fetchCalls.map((call) => call.headers.Authorization)).toEqual([
      "Bearer tok",
      "Bearer tok",
      "Bearer tok",
    ]);
    expect(h.tempDirs).toHaveLength(1);
    const tmp = h.tempDirs[0] as string;
    expect(h.calls.slice(0, 3).map((call) => call.command)).toEqual([
      "tar",
      "git",
      "git",
    ]);
    expect(callNamed(h, GATO_CREATE).args.at(-1)).toBe(`--source=${tmp}/kit`);
    expect(h.removed).toEqual([tmp]);
    expect(h.events.indexOf("remove")).toBeGreaterThan(
      h.events.indexOf(`spawn ${GATO_CREATE}`),
    );
  });

  it("moduły pochodzą z pobranego kitu", async () => {
    const h = await harness({
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(
        [
          "my-app",
          "--gato-version",
          "0.60.0",
          "--yes",
          "--skip-install",
          "--modules",
          "api-keys",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(callNamed(h, GATO_CREATE).args).toContain("--modules=api-keys");
  });

  it("bez tokenu pobiera z codeload bez Authorization", async () => {
    const h = await harness({
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      CONTENTS_0600,
      GATO_JSON_0600,
      CODELOAD_TARBALL_0600,
    ]);
    for (const call of h.fetchCalls) {
      expect(call.headers).not.toHaveProperty("Authorization");
    }
  });

  it("używa tokenu z gh, gdy env go nie ma", async () => {
    const h = await harness({
      gh: "gho_fromgh\n",
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [API_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.fetchCalls.at(-1)?.headers.Authorization).toBe(
      "Bearer gho_fromgh",
    );
  });

  it("nieudane gato create z pobranym kitem daje kod 1 i usuwa katalog tymczasowy", async () => {
    const h = await harness({
      results: { [GATO_CREATE]: { code: 2, stderr: "boom" } },
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--gato-version", "0.60.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.removed).toEqual(h.tempDirs);
    expect(h.removed).toHaveLength(1);
  });

  it("błąd tar daje kod 1, usuwa katalog tymczasowy i nie uruchamia gato create", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: SECRET },
      tarResult: {
        code: 2,
        stdout: "",
        stderr: "gzip: stdin: not in gzip format",
      },
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [API_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--gato-version", "0.60.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain("Could not extract");
    expect(h.removed).toEqual(h.tempDirs);
    expect(h.removed).toHaveLength(1);
    expect(h.calls.map((call) => call.command)).toEqual(["tar"]);
    expect(output(h)).not.toContain(SECRET);
  });

  it("404 na archiwum daje kod 1, podpowiada prywatne repozytorium i usuwa katalog tymczasowy", async () => {
    const h = await harness({
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: statusResponse(404),
      },
    });
    await expect(
      run(["my-app", "--gato-version", "0.60.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain("may be private");
    expect(h.removed).toEqual(h.tempDirs);
    expect(h.calls).toEqual([]);
  });

  it("404 na package.json kitu daje kod 1 bez pobierania archiwum", async () => {
    const h = await harness({
      routes: {
        [CONTENTS_0600]: statusResponse(404),
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--gato-version", "0.60.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain("GitHub returned 404");
    expect(h.fetchCalls.map((call) => call.url)).toEqual([CONTENTS_0600]);
    expect(h.calls).toEqual([]);
  });

  it("404 z tokenem nigdy nie wypisuje tokenu", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: SECRET },
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [API_TARBALL_0600]: statusResponse(404),
      },
    });
    await expect(
      run(["my-app", "--gato-version", "0.60.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(output(h)).toContain("404");
    expect(output(h)).not.toContain(SECRET);
  });

  it("udane pobranie nigdy nie wypisuje tokenu", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: SECRET },
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [API_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain(SECRET);
  });

  it("błąd listy tagów daje kod 1 bez wypisania tokenu", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: SECRET },
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: statusResponse(401),
      },
    });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(output(h)).toContain("401");
    expect(output(h)).not.toContain(SECRET);
    expect(h.calls).toEqual([]);
    expect(h.removed).toEqual(h.tempDirs);
  });
});

describe("run: odrzucony token jest raz ponawiany bez niego", () => {
  const BOGUS = "bogus";

  type Route = { withToken?: HttpResponse; anonymous?: HttpResponse };

  function routeByToken(h: Harness, routes: Record<string, Route>): void {
    const withLatest: Record<string, Route> = {
      [RELEASES_LATEST]: {
        withToken: LATEST_NOT_FOUND,
        anonymous: LATEST_NOT_FOUND,
      },
      ...routes,
    };
    h.deps.fetch = async (url, init) => {
      h.fetchCalls.push({ url, headers: init.headers });
      h.events.push(`fetch ${url}`);
      const route = withLatest[url];
      const response =
        init.headers.Authorization === undefined
          ? route?.anonymous
          : route?.withToken;
      if (!response) throw new Error(`unexpected request: ${url}`);
      return response;
    };
  }

  function retryWarnings(h: Harness): number {
    return lines(h).filter((line) => line === RETRY_WARNING).length;
  }

  it("401 na liście tagów ponawia listę, package.json i archiwum bez tokenu", async () => {
    const h = await harness({ env: { GITHUB_TOKEN: BOGUS } });
    routeByToken(h, {
      [TAGS_PAGE_1]: {
        withToken: statusResponse(401),
        anonymous: jsonResponse([{ name: "v0.60.0" }, { name: "v0.61.0" }]),
      },
      [CONTENTS_0610]: { anonymous: KIT_PACKAGE },
      [GATO_JSON_0610]: {
        withToken: GATO_JSON_SUPPORTED,
        anonymous: GATO_JSON_SUPPORTED,
      },
      [CODELOAD_TARBALL_0610]: { anonymous: bytesResponse([1]) },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_0610,
      GATO_JSON_0610,
      CODELOAD_TARBALL_0610,
    ]);
    expect(h.fetchCalls.map((call) => call.headers.Authorization)).toEqual([
      "Bearer bogus",
      "Bearer bogus",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(retryWarnings(h)).toBe(1);
    expect(steps(h).filter((name) => name === GATO_CREATE)).toHaveLength(1);
  });

  it("401 on the latest release retries the run without the token", async () => {
    const h = await harness({ env: { GITHUB_TOKEN: BOGUS } });
    routeByToken(h, {
      [RELEASES_LATEST]: {
        withToken: statusResponse(401),
        anonymous: jsonResponse({ tag_name: "v0.61.0" }),
      },
      [CONTENTS_0610]: { anonymous: KIT_PACKAGE },
      [GATO_JSON_0610]: { anonymous: GATO_JSON_SUPPORTED },
      [CODELOAD_TARBALL_0610]: { anonymous: bytesResponse([1]) },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      RELEASES_LATEST,
      CONTENTS_0610,
      GATO_JSON_0610,
      CODELOAD_TARBALL_0610,
    ]);
    expect(h.fetchCalls.map((call) => call.headers.Authorization)).toEqual([
      "Bearer bogus",
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(retryWarnings(h)).toBe(1);
  });

  it("401 na package.json kitu ponawia bez tokenu", async () => {
    const h = await harness({ env: { GITHUB_TOKEN: BOGUS } });
    routeByToken(h, {
      [CONTENTS_0600]: {
        withToken: statusResponse(401),
        anonymous: KIT_PACKAGE,
      },
      [GATO_JSON_0600]: { anonymous: GATO_JSON_SUPPORTED },
      [CODELOAD_TARBALL_0600]: { anonymous: bytesResponse([1]) },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    const contents = h.fetchCalls.filter((call) => call.url === CONTENTS_0600);
    expect(contents.map((call) => call.headers.Authorization)).toEqual([
      "Bearer bogus",
      undefined,
    ]);
    expect(h.fetchCalls.at(-1)?.url).toBe(CODELOAD_TARBALL_0600);
    expect(retryWarnings(h)).toBe(1);
  });

  it("401 na archiwum z API przechodzi na codeload bez tokenu", async () => {
    const h = await harness({ env: { GITHUB_TOKEN: BOGUS } });
    routeByToken(h, {
      [CONTENTS_0600]: { withToken: KIT_PACKAGE, anonymous: KIT_PACKAGE },
      [GATO_JSON_0600]: {
        withToken: GATO_JSON_SUPPORTED,
        anonymous: GATO_JSON_SUPPORTED,
      },
      [API_TARBALL_0600]: { withToken: statusResponse(401) },
      [CODELOAD_TARBALL_0600]: { anonymous: bytesResponse([1]) },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    const tarballs = h.fetchCalls.filter(
      (call) =>
        call.url === API_TARBALL_0600 || call.url === CODELOAD_TARBALL_0600,
    );
    expect(tarballs.map((call) => call.url)).toEqual([
      API_TARBALL_0600,
      CODELOAD_TARBALL_0600,
    ]);
    expect(tarballs.map((call) => call.headers.Authorization)).toEqual([
      "Bearer bogus",
      undefined,
    ]);
    expect(retryWarnings(h)).toBe(1);
    expectOnlySkipInstallSteps(h);
  });

  it("ponowienie nigdy nie wypisuje tokenu", async () => {
    const h = await harness({ env: { GITHUB_TOKEN: SECRET } });
    routeByToken(h, {
      [TAGS_PAGE_1]: {
        withToken: statusResponse(401),
        anonymous: jsonResponse([{ name: "v0.60.0" }]),
      },
      [CONTENTS_0600]: { anonymous: KIT_PACKAGE },
      [GATO_JSON_0600]: {
        withToken: GATO_JSON_SUPPORTED,
        anonymous: GATO_JSON_SUPPORTED,
      },
      [CODELOAD_TARBALL_0600]: { anonymous: bytesResponse([1]) },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain(SECRET);
  });

  it("drugie 401 bez tokenu kończy się błędem bez kolejnego ponowienia", async () => {
    const h = await harness({ env: { GITHUB_TOKEN: BOGUS } });
    routeByToken(h, {
      [TAGS_PAGE_1]: {
        withToken: statusResponse(401),
        anonymous: statusResponse(401),
      },
    });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(h.fetchCalls.map((call) => call.headers.Authorization)).toEqual([
      "Bearer bogus",
      "Bearer bogus",
      undefined,
      undefined,
    ]);
    expect(retryWarnings(h)).toBe(1);
    expect(output(h)).toContain("GitHub returned 401 for the tag list.");
    expect(h.calls).toEqual([]);
  });

  it.each([403, 404, 429, 500])(
    "%i z tokenem nie jest ponawiane",
    async (status) => {
      const h = await harness({ env: { GITHUB_TOKEN: BOGUS } });
      routeByToken(h, {
        [TAGS_PAGE_1]: {
          withToken: statusResponse(status),
          anonymous: jsonResponse([{ name: "v0.60.0" }]),
        },
        [CONTENTS_0600]: { anonymous: KIT_PACKAGE },
        [GATO_JSON_0600]: {
          withToken: GATO_JSON_SUPPORTED,
          anonymous: GATO_JSON_SUPPORTED,
        },
        [CODELOAD_TARBALL_0600]: { anonymous: bytesResponse([1]) },
      });
      await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
      expect(h.fetchCalls.map((call) => call.headers.Authorization)).toEqual([
        "Bearer bogus",
        "Bearer bogus",
      ]);
      expect(output(h)).toContain(`GitHub returned ${status}`);
      expect(retryWarnings(h)).toBe(0);
    },
  );

  it("401 bez żadnego tokenu nie jest ponawiane", async () => {
    const h = await harness();
    routeByToken(h, {
      [CONTENTS_0600]: { anonymous: KIT_PACKAGE },
      [GATO_JSON_0600]: {
        withToken: GATO_JSON_SUPPORTED,
        anonymous: GATO_JSON_SUPPORTED,
      },
      [CODELOAD_TARBALL_0600]: { anonymous: statusResponse(401) },
    });
    await expect(
      run(["my-app", "--gato-version", "0.60.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(
      h.fetchCalls.filter((call) => call.url === CODELOAD_TARBALL_0600),
    ).toHaveLength(1);
    expect(retryWarnings(h)).toBe(0);
  });
});

const NAME_ERROR_SUFFIX =
  "use lowercase letters, digits and hyphens, start with a letter, 2-50 characters";
const FIFTY = `a${"b".repeat(49)}`;
const FIFTY_ONE = `a${"b".repeat(50)}`;

describe("run: nazwa projektu", () => {
  it.each(["Bad Name", "UPPER", "123app", "a", "ąę", FIFTY_ONE])(
    "%j jest odrzucona przed pobraniem z kodem 1",
    async (target) => {
      const h = await harness({
        env: { GITHUB_TOKEN: SECRET },
        routes: {
          [RELEASES_LATEST]: LATEST_NOT_FOUND,
          [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
        },
      });
      await expect(run([target, "--yes"], h.deps)).resolves.toBe(1);
      expect(lines(h)).toContain(
        `Project name "${target}": ${NAME_ERROR_SUFFIX}`,
      );
      expect(h.fetchCalls).toEqual([]);
      expect(h.calls).toEqual([]);
      expect(h.tempDirs).toEqual([]);
    },
  );

  it("nazwą jest ostatni segment ścieżki", async () => {
    const h = await harness();
    await expect(
      run(["nested/Bad Dir", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(lines(h)).toContain(`Project name "Bad Dir": ${NAME_ERROR_SUFFIX}`);
    expect(h.calls).toEqual([]);
  });

  it(". w źle nazwanym cwd jest odrzucona z nazwą cwd", async () => {
    const h = await harness({ cwdName: "Bad Dir" });
    await expect(
      run([".", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(lines(h)).toContain(`Project name "Bad Dir": ${NAME_ERROR_SUFFIX}`);
    expect(h.calls).toEqual([]);
  });

  it.each(["ab", FIFTY, "nested/dir/my-app"])(
    "%j jest przyjęta i przekazana do gato create",
    async (target) => {
      const h = await harness();
      await expect(
        run([target, "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
      ).resolves.toBe(0);
      expect(callNamed(h, GATO_CREATE).args[2]).toBe(join(h.cwd, target));
    },
  );

  it(". w pustym cwd o poprawnej nazwie tworzy projekt w cwd bez kroku cd", async () => {
    const h = await harness({ cwdName: "acme-crm" });
    h.projectDir = h.cwd;
    await expect(
      run([".", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(callNamed(h, GATO_CREATE).args[2]).toBe(h.cwd);
    expect(callNamed(h, GATO_CREATE).args).toContain("--title=Acme Crm");
    expect(nextStepsOf(h)[0]).toBe("npm install");
  });

  test.prop(
    [
      fc
        .string({ minLength: 1, maxLength: 60 })
        .filter(
          (name) =>
            !/^[a-z][a-z0-9-]{1,49}$/.test(name) &&
            !name.includes("/") &&
            !/[\n\r]/.test(name) &&
            !name.startsWith("-") &&
            name !== "." &&
            name !== "..",
        ),
    ],
    { numRuns: 40 },
  )(
    "każda inna nazwa jednosegmentowa jest odrzucona bez skutków ubocznych",
    async (name) => {
      const h = await harness();
      await expect(
        run([name, "--source", h.kitDir, "--yes"], h.deps),
      ).resolves.toBe(1);
      expect(lines(h)).toContain(
        `Project name "${name}": ${NAME_ERROR_SUFFIX}`,
      );
      expect(h.calls).toEqual([]);
      expect(h.fetchCalls).toEqual([]);
    },
  );
});

describe("run: busy ports move to free ports before docker compose up", () => {
  async function envAtComposeUp(h: Harness): Promise<string[]> {
    expect(h.envAtComposeUp).toHaveLength(1);
    return h.envAtComposeUp[0]?.split("\n") ?? [];
  }

  it("busy 5432 writes DB_PORT=5433 and the rewritten DATABASE_URL before compose up, then migrates and exits 0", async () => {
    const h = await harness({ busy: [5432] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      DOCKER_INFO,
      COMPOSE_UP,
      GIT_INIT,
      NPM_INSTALL,
      MIGRATE,
      GIT_ADD,
      COMMIT,
    ]);
    const envAtUp = await envAtComposeUp(h);
    expect(envAtUp).toContain("DB_PORT=5433");
    expect(databaseUrlOf(envAtUp)).toEqual(devDatabaseOnPort("5433"));
    expect(envAtUp.filter((line) => line.startsWith("DB_PORT="))).toEqual([
      "DB_PORT=5433",
    ]);
    expect(envAtUp).toContain("SMTP_URL=smtp://localhost:1025");
  });

  it("busy 5432 probes the ports before docker info", async () => {
    const h = await harness();
    h.deps.isPortBusy = async (port) => {
      h.probed.push(port);
      h.events.push(`probe ${port}`);
      return port === 5432;
    };
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const dockerInfo = h.events.lastIndexOf(`spawn ${DOCKER_INFO}`);
    expect(dockerInfo).toBeGreaterThan(-1);
    expect(
      h.events.slice(dockerInfo).some((event) => event.startsWith("probe ")),
    ).toBe(false);
    expect(h.events.slice(0, dockerInfo)).toContain("probe 5432");
    expect(h.envAtComposeUp[0]?.split("\n")).toContain("DB_PORT=5433");
  });

  it("busy 5432 reports the move from 5432 to 5433 on one plain line", async () => {
    const h = await harness({ busy: [5432] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(h.uiLines).toContain(
      "Port 5432 was taken: the database uses 5433 (saved in .env).",
    );
    expect(output(h)).not.toContain(
      "is already in use, so the Docker services were not started",
    );
  });

  it("busy 5432 says nothing about the test commands", async () => {
    const h = await harness({ busy: [5432] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain("read the moved ports from .env");
    expect(output(h)).not.toContain("npm run test:integration");
  });

  it("busy 8025 puts the moved mailpit port in the Emails line", async () => {
    const h = await harness({ busy: [8025] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toContain("Emails: http://localhost:8026 (mailpit)");
  });

  it("all ports free say nothing about moved ports for the tests", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain("read the moved ports from .env");
  });

  it("all ports free write no port variables and keep DATABASE_URL on 5432", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const envAtUp = await envAtComposeUp(h);
    expect(
      envAtUp.filter((line) =>
        /^(DB_PORT|MAILPIT_UI_PORT|MAILPIT_SMTP_PORT|MINIO_PORT|MINIO_CONSOLE_PORT)=/.test(
          line,
        ),
      ),
    ).toEqual([]);
    expect(databaseUrlOf(envAtUp)).toEqual(devDatabaseOnPort("5432"));
    expect(envAtUp).toContain("SMTP_URL=smtp://localhost:1025");
  });

  it("busy 1025 writes MAILPIT_SMTP_PORT=1026 and SMTP_URL on 1026 and leaves the database alone", async () => {
    const h = await harness({ busy: [1025] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const envAtUp = await envAtComposeUp(h);
    expect(envAtUp).toContain("MAILPIT_SMTP_PORT=1026");
    expect(envAtUp).toContain("SMTP_URL=smtp://localhost:1026");
    expect(envAtUp).not.toContain("SMTP_URL=smtp://localhost:1025");
    expect(envAtUp.some((line) => line.startsWith("DB_PORT="))).toBe(false);
    expect(envAtUp.some((line) => line.startsWith("MAILPIT_UI_PORT="))).toBe(
      false,
    );
    expect(databaseUrlOf(envAtUp)).toEqual(devDatabaseOnPort("5432"));
  });

  it("after moving busy 5432 the project .env is readable by its owner only", async () => {
    const h = await harness({ busy: [5432] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(await projectEnv(h)).toContain("DB_PORT=5433");
    expect((await stat(join(h.projectDir, ".env"))).mode & 0o777).toBe(0o600);
  });

  it("busy 5432 and 5433 write DB_PORT=5434", async () => {
    const h = await harness({ busy: [5432, 5433] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const envAtUp = await envAtComposeUp(h);
    expect(envAtUp).toContain("DB_PORT=5434");
    expect(databaseUrlOf(envAtUp)).toEqual(devDatabaseOnPort("5434"));
  });

  it("a moved port skips another service's published port even when that port is free", async () => {
    const h = await harness({ busy: [9000] });
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--modules",
          "uploads",
          "--storage",
          "s3",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    const envAtUp = await envAtComposeUp(h);
    expect(envAtUp).toContain("MINIO_PORT=9002");
    expect(envAtUp).toContain("S3_ENDPOINT=http://localhost:9002");
    expect(envAtUp.some((line) => line.startsWith("MINIO_CONSOLE_PORT="))).toBe(
      false,
    );
  });

  it("busy 5432 with all of the next 100 ports busy refuses compose and exits 1", async () => {
    const busy = Array.from({ length: 101 }, (_, index) => 5432 + index);
    const h = await harness({ busy });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(steps(h).some((name) => name.startsWith("docker compose"))).toBe(
      false,
    );
    expect(steps(h)).not.toContain(MIGRATE);
    expect(output(h)).toContain(
      "Port 5432 (DB_PORT, service db) is already in use, so the Docker services were not started.",
    );
    expect(
      (await projectEnv(h)).some((line) => line.startsWith("DB_PORT=")),
    ).toBe(false);
  });

  it("DB_PORT=5544 in the shell env with 5544 busy refuses compose, names DB_PORT and exits 1", async () => {
    const h = await harness({ env: { DB_PORT: "5544" }, busy: [5544] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(steps(h).some((name) => name.startsWith("docker compose"))).toBe(
      false,
    );
    expect(h.envAtComposeUp).toEqual([]);
    expect(output(h)).toContain("DB_PORT");
    expect(
      (await projectEnv(h)).filter((line) => line.startsWith("DB_PORT=")),
    ).toEqual([]);
  });

  it("--skip-docker moves a busy 5432 to 5433 with DATABASE_URL, says so and exits 0", async () => {
    const h = await harness({ busy: [5432] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(env.filter((line) => line.startsWith("DB_PORT="))).toEqual([
      "DB_PORT=5433",
    ]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5433"));
    expect(h.uiLines).toContain(
      "Port 5432 was taken: the database uses 5433 (saved in .env).",
    );
    expect(h.errors).toEqual([]);
  });

  it("a commented DATABASE_URL in the project .env stays as it was when 5432 moves", async () => {
    const h = await harness({
      busy: [5432],
      projectEnvExtra:
        "# DATABASE_URL=postgresql://localhost:5432/old\nOTHER_URL=http://localhost:54321/x\n",
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const envAtUp = await envAtComposeUp(h);
    expect(envAtUp).toContain("# DATABASE_URL=postgresql://localhost:5432/old");
    expect(envAtUp).toContain("OTHER_URL=http://localhost:54321/x");
    expect(databaseUrlOf(envAtUp)).toEqual(devDatabaseOnPort("5433"));
  });
});

const REFUSAL_059 =
  "GatoJS 0.59.0 needs create-gato-app 0.3.19: npx create-gato-app@0.3.19 <dir> --kit-version 0.59.0";

describe("run: GatoJS version and layout refusals", () => {
  it("refuses --gato-version 0.59.0 before any request, process or temp directory", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--gato-version", "0.59.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([REFUSAL_059]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(h.tempDirs).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("refuses the deprecated --kit-version 0.59.0 the same way", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--kit-version", "0.59.0", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toContain(REFUSAL_059);
    expect(h.fetchCalls).toEqual([]);
  });

  it("names the requested version in the refusal", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--gato-version", "0.9.4", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      "GatoJS 0.9.4 needs create-gato-app 0.3.19: npx create-gato-app@0.3.19 <dir> --kit-version 0.9.4",
    ]);
    expect(h.fetchCalls).toEqual([]);
  });

  it("accepts --gato-version 0.60.0, the first format-13 release, and downloads it", async () => {
    const h = await harness({
      routes: {
        "https://api.github.com/repos/webamigos/gatojs/contents/package.json?ref=v0.60.0":
          KIT_PACKAGE,
        "https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v0.60.0":
          GATO_JSON_SUPPORTED,
        "https://codeload.github.com/webamigos/gatojs/tar.gz/refs/tags/v0.60.0":
          bytesResponse([1]),
      },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.events).toContain("task Downloading GatoJS v0.60.0");
    expect(lines(h).some((line) => line.startsWith("Downloading"))).toBe(false);
  });

  it("refuses a --source checkout without gato/gato.json with the version of its kit/kit.json", async () => {
    const h = await harness({ legacySourceVersion: "0.59.0" });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([REFUSAL_059]);
    expect(h.calls).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("refuses a downloaded checkout without gato/gato.json and removes the temp directory", async () => {
    const h = await harness({
      legacySourceVersion: "0.60.0",
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      "GatoJS 0.60.0 needs create-gato-app 0.3.19: npx create-gato-app@0.3.19 <dir> --kit-version 0.60.0",
    ]);
    expect(steps(h)).toEqual([]);
    expect(h.removed).toEqual(h.tempDirs);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("refuses a --source directory that is not a GatoJS checkout at all without creating the project", async () => {
    const h = await harness();
    const empty = join(h.root, "empty");
    await mkdir(empty);
    await expect(
      run(["my-app", "--source", empty, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.calls).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });
});

describe("run: GatoJS wording and the deprecated --kit alias", () => {
  it("downloads GatoJS v<version> in a task with a spinner, not a log line", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: jsonResponse({ tag_name: "v0.60.0" }),
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(
      h.events.filter((event) => event.startsWith("task Downloading")),
    ).toEqual(["task Downloading GatoJS v0.60.0"]);
    expect(lines(h).some((line) => line.startsWith("Downloading"))).toBe(false);
  });

  it("creates a project with --kit as with --source and passes --source= to gato create", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--kit", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(callNamed(h, GATO_CREATE).args).toContain(`--source=${h.kitDir}`);
    expect(
      callNamed(h, GATO_CREATE).args.some((arg) => arg.startsWith("--kit")),
    ).toBe(false);
  });

  it("takes the first commit's version from .gato/state.json", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(callNamed(h, COMMIT).args.at(-1)).toBe(
      "chore: initial commit from GatoJS v0.9.0",
    );
  });

  it("does not fall back to .wa/kit.json for the first commit's version", async () => {
    const h = await harness({ legacyState: true });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(
      callNamed(
        h,
        "git commit -q --no-verify -m chore: initial commit from GatoJS vunknown",
      ).args.at(-1),
    ).toBe("chore: initial commit from GatoJS vunknown");
  });
});

describe("run: checkouts without any gato layout", () => {
  it("accepts --gato-version 1.2.0, a major above zero, and fetches that tag", async () => {
    const h = await harness({
      routes: {
        "https://api.github.com/repos/webamigos/gatojs/contents/package.json?ref=v1.2.0":
          KIT_PACKAGE,
        "https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v1.2.0":
          GATO_JSON_SUPPORTED,
        "https://codeload.github.com/webamigos/gatojs/tar.gz/refs/tags/v1.2.0":
          bytesResponse([1]),
      },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "1.2.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      "https://api.github.com/repos/webamigos/gatojs/contents/package.json?ref=v1.2.0",
      "https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v1.2.0",
      "https://codeload.github.com/webamigos/gatojs/tar.gz/refs/tags/v1.2.0",
    ]);
  });

  test.prop([fc.nat(59), fc.nat(99)])(
    "refuses every 0.<minor below 60>.<patch> before any request",
    async (minor, patch) => {
      const h = await harness();
      const version = `0.${minor}.${patch}`;
      await expect(
        run(["my-app", "--gato-version", version, "--yes"], h.deps),
      ).resolves.toBe(1);
      expect(h.errors).toEqual([
        `GatoJS ${version} needs create-gato-app 0.3.19: npx create-gato-app@0.3.19 <dir> --kit-version ${version}`,
      ]);
      expect(h.fetchCalls).toEqual([]);
    },
  );

  test.prop([fc.integer({ min: 1, max: 50 }), fc.nat(99), fc.nat(99)])(
    "never refuses a major above zero",
    async (major, minor, patch) => {
      const h = await harness();
      await expect(
        run(
          ["my-app", "--gato-version", `${major}.${minor}.${patch}`, "--yes"],
          h.deps,
        ),
      ).resolves.toBe(1);
      expect(h.errors.join("\n")).not.toContain("needs create-gato-app");
    },
  );

  it("refuses a --source checkout with neither gato/gato.json nor kit/kit.json without spawning anything", async () => {
    const h = await harness({ bareSource: true });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      `${h.kitDir} has no gato/gato.json: it is not a GatoJS 0.60.0 or newer checkout; older ones need create-gato-app 0.3.19`,
    ]);
    expect(h.calls).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("refuses a downloaded v0.60.0 without gato/gato.json and kit/kit.json, naming 0.60.0, and removes the temp directory", async () => {
    const h = await harness({
      bareSource: true,
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      "GatoJS 0.60.0 needs create-gato-app 0.3.19: npx create-gato-app@0.3.19 <dir> --kit-version 0.60.0",
    ]);
    expect(steps(h)).toEqual([]);
    expect(h.tempDirs).toHaveLength(1);
    expect(h.removed).toEqual(h.tempDirs);
  });
});

describe("run: the target directory must be empty", () => {
  it("refuses a directory with only .DS_Store, Thumbs.db, .idea and .vscode, because gato create refuses it too", async () => {
    const h = await harness();
    await mkdir(join(h.projectDir, ".idea"), { recursive: true });
    await mkdir(join(h.projectDir, ".vscode"));
    await writeFile(join(h.projectDir, ".DS_Store"), "x");
    await writeFile(join(h.projectDir, "Thumbs.db"), "x");
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(lines(h)).toContain(
      `Directory ${h.projectDir} exists and is not empty (.DS_Store, .idea, .vscode and 1 more); choose another name or empty it.`,
    );
    expect(h.calls).toEqual([]);
  });
});

describe("run: the project name error suggests a fix", () => {
  it.each([
    ["Bad Name", "bad-name"],
    ["My_App", "my-app"],
    ["UPPER", "upper"],
    ["123app", "app"],
    ["ąę", "ae"],
    [FIFTY_ONE, FIFTY],
  ])("%j suggests %j on the next line", async (target, suggestion) => {
    const h = await harness();
    await expect(
      run([target, "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      `Project name "${target}": ${NAME_ERROR_SUFFIX}\nTry: ${suggestion}`,
    ]);
  });

  it.each(["a", "1", "_-_", "ł"])(
    "%j has no valid fix, so there is no suggestion",
    async (target) => {
      const h = await harness();
      await expect(
        run([target, "--source", h.kitDir, "--yes"], h.deps),
      ).resolves.toBe(1);
      expect(h.errors).toEqual([
        `Project name "${target}": ${NAME_ERROR_SUFFIX}`,
      ]);
    },
  );
});

describe("run: unknown options", () => {
  it("point to --help", async () => {
    const h = await harness();
    await expect(run(["my-app", "--foo"], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([
      "Unknown option: --foo. Run create-gato-app --help for the list of options.",
    ]);
  });
});

const REMOVED = "Stopped. Removed the partly created my-app.";
const DOCKER_HINT =
  " Its Docker services may be running: stop them with docker compose down -v in that directory.";
const INSTALL_TASK = "Installing dependencies (npm install)";
const ASSEMBLE_TASK = "Assembling the project";
const DOCKER_TASK = "Starting Docker services";
const MIGRATE_TASK = "Creating the database schema (prisma migrate dev)";

function interruptAt(h: Harness, interruptedLabel: string): void {
  const task = h.deps.ui.task;
  h.deps.ui = {
    ...h.deps.ui,
    task: async (taskLabel, work) => {
      if (taskLabel === interruptedLabel) {
        await work();
        throw new InterruptedError();
      }
      return task(taskLabel, work);
    },
  };
}

describe("run: Ctrl+C during a step", () => {
  it("after docker compose up keeps the directory, exits 130, adds the Docker hint and runs nothing after it", async () => {
    const h = await harness();
    interruptAt(h, INSTALL_TASK);
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(130);
    expect(h.errors).toEqual([`${STOPPED}${DOCKER_HINT}`]);
    expect(h.removed).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(true);
    expect(steps(h)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      DOCKER_INFO,
      COMPOSE_UP,
      GIT_INIT,
      NPM_INSTALL,
    ]);
    expect(h.notes).toEqual([]);
  });

  it("during docker compose up keeps the directory, because the services may already be starting", async () => {
    const h = await harness();
    interruptAt(h, DOCKER_TASK);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(130);
    expect(h.errors).toEqual([`${STOPPED}${DOCKER_HINT}`]);
    expect(h.removed).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(true);
  });

  it("during npm install without Docker removes the directory the run created", async () => {
    const h = await harness();
    interruptAt(h, INSTALL_TASK);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(130);
    expect(h.removed).toEqual([h.projectDir]);
    expect(h.errors).toEqual([REMOVED]);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(steps(h)).toEqual([GATO_CREATE, GIT_INIT, NPM_INSTALL]);
    expect(h.notes).toEqual([]);
  });

  it("during the lockfile step of --skip-install stops with 130 and removes the directory the run created", async () => {
    const h = await harness();
    interruptAt(h, LOCKFILE_TASK);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(130);
    expect(h.removed).toEqual([h.projectDir]);
    expect(h.errors).toEqual([REMOVED]);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(h.notes).toEqual([]);
  });

  it("during the assembly removes the directory the run created", async () => {
    const h = await harness();
    interruptAt(h, ASSEMBLE_TASK);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(130);
    expect(h.removed).toEqual([h.projectDir]);
    expect(h.errors).toEqual([REMOVED]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("never removes a directory that existed before the run", async () => {
    const h = await harness();
    await mkdir(h.projectDir);
    interruptAt(h, INSTALL_TASK);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(130);
    expect(h.removed).toEqual([]);
    expect(h.errors).toEqual([STOPPED]);
    expect(existsSync(h.projectDir)).toBe(true);
  });

  it("never removes a directory that existed before the run, and names its Docker services", async () => {
    const h = await harness();
    await mkdir(h.projectDir);
    interruptAt(h, INSTALL_TASK);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(130);
    expect(h.removed).toEqual([]);
    expect(h.errors).toEqual([`${STOPPED}${DOCKER_HINT}`]);
  });

  it("during prisma migrate dev on an own database removes the directory the run created", async () => {
    const h = await harness();
    interruptAt(h, MIGRATE_TASK);
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--database",
          "own",
          "--database-url",
          "postgresql://localhost:5432/app",
        ],
        h.deps,
      ),
    ).resolves.toBe(130);
    expect(h.removed).toEqual([h.projectDir]);
    expect(h.errors).toEqual([REMOVED]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("falls back to the keep-it message when the removal fails, still exiting 130", async () => {
    const h = await harness();
    h.deps.removeDir = async () => {
      throw new Error("EBUSY: resource busy or locked");
    };
    interruptAt(h, INSTALL_TASK);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(130);
    expect(h.errors).toEqual([STOPPED]);
  });

  it("removes a downloaded run's directory before its temporary download directory", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.61.0" }]),
        [CONTENTS_0610]: KIT_PACKAGE,
        [GATO_JSON_0610]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0610]: bytesResponse([1]),
      },
    });
    interruptAt(h, INSTALL_TASK);
    await expect(
      run(["my-app", "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(130);
    expect(h.tempDirs).toHaveLength(1);
    expect(h.removed).toEqual([h.projectDir, ...h.tempDirs]);
    expect(h.errors).toEqual([REMOVED]);
  });

  it("during the GatoJS download stops with nothing created, exits 130 and removes the temporary directory", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: LATEST_NOT_FOUND,
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.61.0" }]),
        [CONTENTS_0610]: KIT_PACKAGE,
        [GATO_JSON_0610]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0610]: bytesResponse([1]),
      },
    });
    interruptAt(h, "Downloading GatoJS v0.61.0");
    await expect(
      run(["my-app", "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(130);
    expect(h.errors).toEqual(["Stopped. Nothing was created."]);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(h.tempDirs).toHaveLength(1);
    expect(h.removed).toEqual(h.tempDirs);
    expect(steps(h)).not.toContain(GATO_CREATE);
    expect(h.notes).toEqual([]);
  });

  it("names the removed project directory as the user gave it", async () => {
    const h = await harness();
    h.projectDir = join(h.cwd, "nested", "my-app");
    h.deps.ui = {
      ...h.deps.ui,
      task: async () => {
        throw new InterruptedError();
      },
    };
    await expect(
      run(["nested/my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(130);
    expect(h.removed).toEqual([h.projectDir]);
    expect(h.errors).toEqual([
      "Stopped. Removed the partly created nested/my-app.",
    ]);
  });
});

describe("run: no terminal for the admin's generated password", () => {
  it("skips admin:create with an info line and keeps it in the next steps", async () => {
    const h = await harness({ interactive: false });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).not.toContain(ADMIN_CREATE);
    expect(steps(h)).toContain(MIGRATE);
    expect(h.uiLines).toContain(
      "Skipped creating the admin: no terminal to show its generated password. Run it later in a terminal: npm run admin:create -- --email a@b.co",
    );
    expect(nextStepsOf(h)).toContain("npm run admin:create -- --email a@b.co");
    expect(nextStepsOf(h)).toContain(OPEN_APP);
  });

  it("creates the admin when ADMIN_PASSWORD is set in the shell", async () => {
    const h = await harness({
      interactive: false,
      env: { ADMIN_PASSWORD: "a-long-enough-password" },
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).toContain(ADMIN_CREATE);
    expect(output(h)).not.toContain("Skipped creating the admin");
    expect(nextStepsOf(h)).toContain(
      "Open http://localhost:3000 and sign in as a@b.co with the ADMIN_PASSWORD you set.",
    );
    expect(output(h)).not.toContain("the password is printed above");
  });

  it("with a terminal and ADMIN_PASSWORD set, the next steps name ADMIN_PASSWORD too", async () => {
    const h = await harness({
      env: { ADMIN_PASSWORD: "a-long-enough-password" },
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toContain(
      "Open http://localhost:3000 and sign in as a@b.co with the ADMIN_PASSWORD you set.",
    );
  });

  it("a blank ADMIN_PASSWORD counts as unset", async () => {
    const h = await harness({
      interactive: false,
      env: { ADMIN_PASSWORD: "" },
    });
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).not.toContain(ADMIN_CREATE);
  });
});

describe("run: the app port", () => {
  const APP_URL_3000 = "APP_URL=http://localhost:3000\n";
  const APP_MOVED = "Port 3000 was taken: the app uses 3001 (saved in .env).";

  function portLines(env: string[]): string[] {
    return env.filter((line) => line.startsWith("PORT="));
  }

  it("busy 3000 writes PORT=3001 and APP_URL=http://localhost:3001 to .env", async () => {
    const h = await harness({ busy: [3000], projectEnvExtra: APP_URL_3000 });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(portLines(env)).toEqual(["PORT=3001"]);
    expect(env).toContain("APP_URL=http://localhost:3001");
    expect(env).not.toContain("APP_URL=http://localhost:3000");
  });

  it("busy 3000 reports the move on one plain line", async () => {
    const h = await harness({ busy: [3000], projectEnvExtra: APP_URL_3000 });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(h.uiLines).toContain(APP_MOVED);
    expect(output(h)).not.toContain("is already in use");
  });

  it("busy 3000 shows the moved app address in the next steps", async () => {
    const h = await harness({ busy: [3000], projectEnvExtra: APP_URL_3000 });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toContain("Open http://localhost:3001");
    expect(nextStepsOf(h)).not.toContain(OPEN_APP);
  });

  it("busy 3000 with --skip-docker still moves the app port", async () => {
    const h = await harness({ busy: [3000], projectEnvExtra: APP_URL_3000 });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(portLines(env)).toEqual(["PORT=3001"]);
    expect(env).toContain("APP_URL=http://localhost:3001");
    expect(h.uiLines).toContain(APP_MOVED);
    expect(nextStepsOf(h)).toContain("Open http://localhost:3001");
  });

  it("busy 3000 with --skip-docker probes the Compose ports too, without running docker", async () => {
    const h = await harness({ busy: [3000], projectEnvExtra: APP_URL_3000 });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(h.probed).toEqual(expect.arrayContaining([3000, 5432, 1025, 8025]));
    expect(h.probed).not.toContain(9000);
    expect(h.calls.some((call) => call.command === "docker")).toBe(false);
  });

  it("free 3000 leaves .env without PORT and with APP_URL on 3000", async () => {
    const h = await harness({ projectEnvExtra: APP_URL_3000 });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(portLines(env)).toEqual([]);
    expect(env).toContain("APP_URL=http://localhost:3000");
    expect(h.probed).toContain(3000);
    expect(output(h)).not.toContain("the app uses");
  });

  it("free 3000 with --skip-docker leaves .env without PORT", async () => {
    const h = await harness({ projectEnvExtra: APP_URL_3000 });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(portLines(env)).toEqual([]);
    expect(env).toContain("APP_URL=http://localhost:3000");
  });

  it("probes the port of APP_URL from the project .env", async () => {
    const h = await harness({
      projectEnvExtra: "APP_URL=http://localhost:3100\n",
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(h.probed).toContain(3100);
    expect(h.probed).not.toContain(3000);
  });

  it("probes PORT from the project .env before the APP_URL port", async () => {
    const h = await harness({
      projectEnvExtra: "PORT=3200\nAPP_URL=http://localhost:3100\n",
    });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(h.probed).toContain(3200);
    expect(h.probed).not.toContain(3100);
    expect(h.probed).not.toContain(3000);
  });

  it("a busy PORT set in the shell is reported, not moved", async () => {
    const h = await harness({
      env: { PORT: "4000" },
      busy: [4000],
      projectEnvExtra: APP_URL_3000,
    });
    await run(["my-app", "--source", h.kitDir, "--yes"], h.deps);
    expect(h.probed).toContain(4000);
    expect(h.probed).not.toContain(3000);
    expect(output(h)).toContain(
      "Port 4000 (PORT, service app) is already in use",
    );
    expect(output(h)).not.toContain("the app uses");
    const env = await projectEnv(h);
    expect(portLines(env)).toEqual([]);
    expect(env).toContain("APP_URL=http://localhost:3000");
  });
});

const TAGS_01201 = jsonResponse([{ name: "v0.119.0" }, { name: "v0.120.1" }]);
const CONTENTS_01201 =
  "https://api.github.com/repos/webamigos/gatojs/contents/package.json?ref=v0.120.1";
const GATO_JSON_01201 =
  "https://api.github.com/repos/webamigos/gatojs/contents/gato/gato.json?ref=v0.120.1";
const CODELOAD_TARBALL_01201 =
  "https://codeload.github.com/webamigos/gatojs/tar.gz/refs/tags/v0.120.1";
const API_TARBALL_01201 =
  "https://api.github.com/repos/webamigos/gatojs/tarball/refs/tags/v0.120.1";
const DOWNLOAD_FORMAT_REFUSAL =
  "GatoJS v0.120.1 needs a newer create-gato-app (you are running 0.4.16). Run: npx create-gato-app@latest my-app";
const SOURCE_FORMAT_REFUSAL =
  "This GatoJS source needs a newer create-gato-app (you are running 0.4.16). Run: npx create-gato-app@latest my-app";

function gatoJsonOfFormat(gatoFormat: unknown): HttpResponse {
  return contentsResponse({ version: "0.120.1", gatoFormat });
}

function routesWithGatoJson(
  gatoJson: HttpResponse,
): Record<string, HttpResponse> {
  return {
    [RELEASES_LATEST]: LATEST_NOT_FOUND,
    [TAGS_PAGE_1]: TAGS_01201,
    [CONTENTS_01201]: KIT_PACKAGE,
    [GATO_JSON_01201]: gatoJson,
    [CODELOAD_TARBALL_01201]: bytesResponse([1]),
    [API_TARBALL_01201]: bytesResponse([1]),
  };
}

async function writeSourceGatoJson(h: Harness, content: string): Promise<void> {
  await writeFile(join(h.kitDir, "gato", "gato.json"), content);
}

describe("run: the GatoJS format is checked before the download", () => {
  it("refuses gatoFormat 99 at the resolved tag with exit code 1, without the tarball or a temp directory", async () => {
    const h = await harness({
      routes: routesWithGatoJson(gatoJsonOfFormat(99)),
    });
    h.deps.packageVersion = "0.4.16";
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([DOWNLOAD_FORMAT_REFUSAL]);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_01201,
      GATO_JSON_01201,
    ]);
    expect(h.tempDirs).toEqual([]);
    expect(h.events).not.toContain("mktemp");
    expect(h.calls).toEqual([]);
    expect(lines(h).some((line) => line.startsWith("Downloading"))).toBe(false);
    expect(h.events.some((event) => event.startsWith("task Downloading"))).toBe(
      false,
    );
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("refuses gatoFormat 99 of --gato-version 0.120.1 with a token, before the API tarball", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: "tok" },
      routes: routesWithGatoJson(gatoJsonOfFormat(99)),
    });
    h.deps.packageVersion = "0.4.16";
    await expect(
      run(["my-app", "--gato-version", "0.120.1", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([DOWNLOAD_FORMAT_REFUSAL]);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      CONTENTS_01201,
      GATO_JSON_01201,
    ]);
    expect(h.fetchCalls.map((call) => call.headers.Authorization)).toEqual([
      "Bearer tok",
      "Bearer tok",
    ]);
    expect(h.tempDirs).toEqual([]);
  });

  it("names the target as typed and the running create-gato-app version in the refusal", async () => {
    const h = await harness({
      routes: routesWithGatoJson(gatoJsonOfFormat(99)),
    });
    h.deps.packageVersion = "0.6.5";
    await expect(run(["shop", "--yes"], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([
      "GatoJS v0.120.1 needs a newer create-gato-app (you are running 0.6.5). Run: npx create-gato-app@latest shop",
    ]);
    expect(h.tempDirs).toEqual([]);
  });

  it.each([12, 29])(
    "refuses gatoFormat %i, just outside the supported list",
    async (format) => {
      const h = await harness({
        routes: routesWithGatoJson(gatoJsonOfFormat(format)),
      });
      h.deps.packageVersion = "0.4.16";
      await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
      expect(h.errors).toEqual([DOWNLOAD_FORMAT_REFUSAL]);
      expect(h.tempDirs).toEqual([]);
    },
  );

  it.each([13, 28])(
    "with gatoFormat %i proceeds to the download and creates the project",
    async (format) => {
      const h = await harness({
        routes: routesWithGatoJson(gatoJsonOfFormat(format)),
      });
      h.deps.packageVersion = "0.4.16";
      await expect(
        run(["my-app", "--yes", "--skip-install"], h.deps),
      ).resolves.toBe(0);
      expect(h.fetchCalls.map((call) => call.url)).toEqual([
        RELEASES_LATEST,
        TAGS_PAGE_1,
        CONTENTS_01201,
        GATO_JSON_01201,
        CODELOAD_TARBALL_01201,
      ]);
      expect(h.events).toContain("task Downloading GatoJS v0.120.1");
      expect(h.tempDirs).toHaveLength(1);
      expect(h.errors).toEqual([]);
      expectOnlySkipInstallSteps(h);
    },
  );

  it.each([
    ["a string", "99"],
    ["a fraction", 21.5],
  ])(
    "does not refuse a gatoFormat that is %s and proceeds to the download",
    async (_label, format) => {
      const h = await harness({
        routes: routesWithGatoJson(gatoJsonOfFormat(format)),
      });
      await expect(
        run(["my-app", "--yes", "--skip-install"], h.deps),
      ).resolves.toBe(0);
      expect(h.fetchCalls.map((call) => call.url)).toContain(
        CODELOAD_TARBALL_01201,
      );
      expect(output(h)).not.toContain("needs a newer create-gato-app");
    },
  );

  it.each([
    ["a 404", statusResponse(404)],
    ["a body that is not JSON", bytesResponse([1, 2, 3])],
    [
      "base64 content that is not JSON",
      jsonResponse({ encoding: "base64", content: base64Wrapped("not json") }),
    ],
    [
      "a gato.json without gatoFormat",
      contentsResponse({ version: "0.120.1" }),
    ],
  ])(
    "proceeds to the download when the gato/gato.json request answers %s",
    async (_label, gatoJson) => {
      const h = await harness({ routes: routesWithGatoJson(gatoJson) });
      await expect(
        run(["my-app", "--yes", "--skip-install"], h.deps),
      ).resolves.toBe(0);
      expect(h.fetchCalls.map((call) => call.url)).toEqual([
        RELEASES_LATEST,
        TAGS_PAGE_1,
        CONTENTS_01201,
        GATO_JSON_01201,
        CODELOAD_TARBALL_01201,
      ]);
      expect(h.events).toContain("task Downloading GatoJS v0.120.1");
      expect(output(h)).not.toContain("needs a newer create-gato-app");
      expectOnlySkipInstallSteps(h);
    },
  );

  it("proceeds to the API tarball when gato/gato.json answers 404 with a token", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: SECRET },
      routes: routesWithGatoJson(statusResponse(404)),
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.120.1", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      CONTENTS_01201,
      GATO_JSON_01201,
      API_TARBALL_01201,
    ]);
    expect(output(h)).not.toContain(SECRET);
  });

  it("checks the Node range before the format, so a too-old Node never fetches gato/gato.json", async () => {
    const h = await harness({
      nodeVersion: "v20.0.0",
      routes: routesWithGatoJson(gatoJsonOfFormat(99)),
    });
    await expect(
      run(["my-app", "--gato-version", "0.120.1", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([CONTENTS_01201]);
    expect(output(h)).toContain("too old");
  });
});

describe("run: a failing gato/gato.json request stops before the download", () => {
  it("a 500 on gato/gato.json exits 1 with the HTTP error, without the tarball or a temp directory", async () => {
    const h = await harness({
      routes: routesWithGatoJson(statusResponse(500)),
    });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(h.errors).toContain(
      "GitHub returned 500 for gato/gato.json of GatoJS v0.120.1.",
    );
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_01201,
      GATO_JSON_01201,
    ]);
    expect(h.tempDirs).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("a 500 on gato/gato.json with a token does not reach the API tarball nor print the token", async () => {
    const h = await harness({
      env: { GITHUB_TOKEN: SECRET },
      routes: routesWithGatoJson(statusResponse(500)),
    });
    await expect(
      run(["my-app", "--gato-version", "0.120.1", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toContain(
      "GitHub returned 500 for gato/gato.json of GatoJS v0.120.1.",
    );
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      CONTENTS_01201,
      GATO_JSON_01201,
    ]);
    expect(h.tempDirs).toEqual([]);
    expect(output(h)).not.toContain(SECRET);
  });

  it("a 403 without a token exits 1 with the rate-limit error, without the tarball or a temp directory", async () => {
    const h = await harness({
      routes: routesWithGatoJson(statusResponse(403)),
    });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(h.errors).toContain(
      'GitHub returned 403 for gato/gato.json of GatoJS v0.120.1. This is a rate limit or missing access: set GITHUB_TOKEN (or GH_TOKEN) or log in with "gh auth login", wait for the limit to reset, or pass --source <path> to use a local GatoJS checkout.',
    );
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_01201,
      GATO_JSON_01201,
    ]);
    expect(h.tempDirs).toEqual([]);
    expect(h.calls).toEqual([]);
  });
});

describe("run: the GatoJS format of a --source checkout", () => {
  it("refuses a source with gatoFormat 99 with exit code 1 before the wizard", async () => {
    const h = await harness();
    await writeSourceGatoJson(
      h,
      JSON.stringify({ version: "0.120.1", gatoFormat: 99 }),
    );
    h.deps.packageVersion = "0.4.16";
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([SOURCE_FORMAT_REFUSAL]);
    expect(h.calls).toEqual([]);
    expect(h.uiLines.filter((line) => line !== "create-gato-app")).toEqual([]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.tempDirs).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("refuses an interactive run from a source with gatoFormat 99 before any question", async () => {
    const h = await harness({ interactive: true, script: [] });
    await writeSourceGatoJson(
      h,
      JSON.stringify({ version: "0.120.1", gatoFormat: 99 }),
    );
    h.deps.packageVersion = "0.6.5";
    await expect(run(["shop", "--source", h.kitDir], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([
      "This GatoJS source needs a newer create-gato-app (you are running 0.6.5). Run: npx create-gato-app@latest shop",
    ]);
    expect(h.uiLines).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("creates the project from a source with gatoFormat 24", async () => {
    const h = await harness();
    await writeSourceGatoJson(
      h,
      JSON.stringify({ version: "0.129.0", gatoFormat: 24 }),
    );
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expectOnlySkipInstallSteps(h);
  });

  it.each([
    ["is not JSON", "not json"],
    ["has no gatoFormat", JSON.stringify({ version: "0.121.1" })],
    ["has a string gatoFormat", JSON.stringify({ gatoFormat: "99" })],
  ])(
    "does not refuse a source whose gato/gato.json %s",
    async (_label, content) => {
      const h = await harness();
      await writeSourceGatoJson(h, content);
      await expect(
        run(
          ["my-app", "--source", h.kitDir, "--yes", "--skip-install"],
          h.deps,
        ),
      ).resolves.toBe(0);
      expect(output(h)).not.toContain("needs a newer create-gato-app");
      expectOnlySkipInstallSteps(h);
    },
  );
});

const OWN_URL = "postgresql://app@db.example.com:5433/app";
const MIGRATE_FAILED =
  "prisma migrate dev failed (is PostgreSQL running at DATABASE_URL in .env?):";
const START_POSTGRES = "Start your PostgreSQL (DATABASE_URL in .env), then:";
const JOBS_NEED_REDIS =
  "The jobs worker needs Redis: set REDIS_URL in .env (now redis://localhost:6379).";
const OWN_FLAGS = ["--database", "own", "--database-url", OWN_URL];

async function addJobsModule(kitDir: string): Promise<void> {
  await writeFile(
    join(kitDir, "gato", "modules", "jobs.json"),
    JSON.stringify({
      name: "jobs",
      version: "0.1.0",
      description: "Background jobs",
      requires: [],
    }),
  );
}

describe("run: own PostgreSQL without Docker", () => {
  it("never starts Docker, migrates, creates the admin and ends with Done", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--admin-email",
          "a@b.co",
          ...OWN_FLAGS,
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.calls.some((call) => call.command === "docker")).toBe(false);
    expect(steps(h)).toEqual([
      GATO_CREATE,
      GIT_INIT,
      NPM_INSTALL,
      MIGRATE,
      ADMIN_CREATE,
      GIT_ADD,
      COMMIT,
    ]);
    expect(callNamed(h, MIGRATE).cwd).toBe(h.projectDir);
    expect(h.uiLines.at(-1)?.startsWith("Done:")).toBe(true);
  });

  it("writes the own DATABASE_URL and MAIL_PROVIDER=console to .env", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", ...OWN_FLAGS], h.deps),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(env.filter((line) => line.startsWith("DATABASE_URL="))).toEqual([
      `DATABASE_URL=${OWN_URL}`,
    ]);
    expect(env).toContain("MAIL_PROVIDER=console");
  });

  it("the next steps have no docker compose and no Emails line", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", ...OWN_FLAGS], h.deps),
    ).resolves.toBe(0);
    const next = nextStepsOf(h);
    expect(next.some((step) => step.startsWith("docker compose"))).toBe(false);
    expect(next.some((step) => step.startsWith("Emails:"))).toBe(false);
    expect(next).not.toContain(START_POSTGRES);
  });

  it("probes only the app port and moves no database port even when 5432 is busy", async () => {
    const h = await harness({ busy: [5432] });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", ...OWN_FLAGS], h.deps),
    ).resolves.toBe(0);
    expect(h.probed).toEqual([3000]);
    const env = await projectEnv(h);
    expect(env.some((line) => line.startsWith("DB_PORT="))).toBe(false);
    expect(env).toContain(`DATABASE_URL=${OWN_URL}`);
  });

  it("--skip-docker with an own database still migrates", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-docker",
          "--setup",
          ...OWN_FLAGS,
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.calls.some((call) => call.command === "docker")).toBe(false);
    expect(steps(h)).toContain(MIGRATE);
    expect(h.uiLines.at(-1)?.startsWith("Done:")).toBe(true);
  });

  it("a failed migrate names DATABASE_URL, skips admin:create, exits 1 and never says Done", async () => {
    const h = await harness({
      results: { "npx prisma": { code: 1, stderr: "P1001" } },
    });
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--admin-email",
          "a@b.co",
          ...OWN_FLAGS,
        ],
        h.deps,
      ),
    ).resolves.toBe(1);
    expect(h.errors.some((line) => line.startsWith(MIGRATE_FAILED))).toBe(true);
    expect(h.errors.find((line) => line.startsWith(MIGRATE_FAILED))).toContain(
      "P1001",
    );
    expect(steps(h)).toContain(MIGRATE);
    expect(steps(h)).not.toContain(ADMIN_CREATE);
    expect(h.uiLines.at(-1)).toBe(
      "The project is in my-app, but some steps did not finish (see above).",
    );
    expect(output(h)).not.toContain("Done:");
    const next = nextStepsOf(h);
    expect(next).toContain(START_POSTGRES);
    expect(next).toContain("npx prisma migrate dev --name init");
    expect(next.some((step) => step.startsWith("docker compose"))).toBe(false);
  });

  it("--skip-install with an own database does not migrate and says to start PostgreSQL", async () => {
    const h = await harness();
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-install",
          ...OWN_FLAGS,
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(steps(h)).not.toContain(MIGRATE);
    expect(h.calls.some((call) => call.command === "docker")).toBe(false);
    expect(nextStepsOf(h)).toContain(START_POSTGRES);
  });

  it("--skip-docker without an own database tells to start Docker, not to start an own PostgreSQL", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toContain("docker compose up -d --wait");
    expect(output(h)).not.toContain("Point DATABASE_URL");
    expect(nextStepsOf(h)).not.toContain(START_POSTGRES);
  });

  it("warns that the jobs worker needs Redis for an own database with jobs", async () => {
    const h = await harness();
    await addJobsModule(h.kitDir);
    await expect(
      run(
        [
          "my-app",
          "--source",
          h.kitDir,
          "--yes",
          "--modules",
          "jobs",
          ...OWN_FLAGS,
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.uiLines).toContain(JOBS_NEED_REDIS);
  });

  it("does not warn about Redis for an own database without jobs", async () => {
    const h = await harness();
    await addJobsModule(h.kitDir);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", ...OWN_FLAGS], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain(JOBS_NEED_REDIS);
  });

  it("does not warn about Redis for Docker with jobs", async () => {
    const h = await harness();
    await addJobsModule(h.kitDir);
    await expect(
      run(
        ["my-app", "--source", h.kitDir, "--yes", "--modules", "jobs"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain(JOBS_NEED_REDIS);
  });

  it("an interactive own database with jobs writes the answered REDIS_URL", async () => {
    const h = await harness();
    h.deps = {
      ...h.deps,
      prompter: rulePrompter([
        { method: "multiselect", message: /^Modules/, answer: ["jobs"] },
        { method: "multiselect", message: /^Languages/, answer: ["en"] },
        { method: "text", message: /^Other language codes/, answer: "" },
        { method: "text", message: "Display name", answer: "Sklep" },
        {
          method: "text",
          message: "First admin's email (empty to skip)",
          answer: "",
        },
        { method: "select", message: "Database", answer: "own" },
        { method: "text", message: "PostgreSQL URL", answer: OWN_URL },
        { method: "select", message: /send mail/, answer: "console" },
        {
          method: "text",
          message: "Redis URL (the jobs worker needs Redis)",
          answer: "redis://r:6380",
        },
        {
          method: "confirm",
          message: "Run migrations and create the admin now?",
          answer: false,
        },
      ]).prompter,
    };
    await addJobsModule(h.kitDir);
    await expect(run(["my-app", "--source", h.kitDir], h.deps)).resolves.toBe(
      0,
    );
    const env = await projectEnv(h);
    expect(env).toContain(`DATABASE_URL=${OWN_URL}`);
    expect(env).toContain("REDIS_URL=redis://r:6380");
    expect(steps(h).filter((name) => name.startsWith("docker"))).toEqual([
      DOCKER_INFO,
    ]);
    expect(output(h)).not.toContain(JOBS_NEED_REDIS);
  });
});

const INTRO = "create-gato-app";
const PROJECT_DIRECTORY = "Project directory";
const DOCKER_NOT_FOUND =
  "Docker not found (docker info failed): the database will not be started with Docker.";
const DOCKER_SETUP_QUESTION =
  "Start the database with Docker, run migrations and create the admin now?";
const UNAVAILABLE_DOCKER = {
  [DOCKER_INFO]: { code: 1, stderr: "Cannot connect" },
};

function recordIntro(h: Harness): void {
  const intro = h.deps.ui.intro;
  h.deps.ui = {
    ...h.deps.ui,
    intro: (title) => {
      h.events.push(`intro ${title}`);
      intro(title);
    },
    warn: (message) => {
      h.events.push(`warn ${message}`);
      h.uiLines.push(message);
    },
  };
}

function introCount(h: Harness): number {
  return h.events.filter((event) => event === `intro ${INTRO}`).length;
}

function answerAndRecord(h: Harness, message: string, answer: unknown) {
  return (input: PromptInput) => {
    h.events.push(`prompt ${message}`);
    return typeof answer === "function"
      ? (answer as (input: PromptInput) => unknown)(input)
      : answer;
  };
}

const TAKE_DEFAULT = (input: PromptInput) => input.defaultValue;

function wizardRules(h: Harness, first: PromptRule[] = []): PromptRule[] {
  return [
    ...first,
    {
      method: "text",
      message: PROJECT_DIRECTORY,
      answer: answerAndRecord(h, PROJECT_DIRECTORY, "shop-app"),
    },
    {
      method: "multiselect",
      message: /^Modules/,
      answer: answerAndRecord(h, "Modules", []),
    },
    { method: "multiselect", message: /^Languages/, answer: ["en"] },
    { method: "text", message: /^Other language codes/, answer: "" },
    { method: "text", message: "Display name", answer: TAKE_DEFAULT },
    {
      method: "text",
      message: "First admin's email (empty to skip)",
      answer: "",
    },
    { method: "select", message: "Database", answer: "docker" },
    { method: "select", message: /send mail/, answer: "console" },
    { method: "confirm", message: DOCKER_SETUP_QUESTION, answer: false },
    {
      method: "confirm",
      message: "Run migrations and create the admin now?",
      answer: false,
    },
  ];
}

function usePrompter(h: Harness, rules: PromptRule[]): PromptCall[] {
  const { prompter, calls } = rulePrompter(rules);
  h.deps.prompter = prompter;
  return calls;
}

function promptNamed(calls: PromptCall[], message: string): PromptCall {
  const call = calls.find((candidate) => candidate.input.message === message);
  expect(call, `prompt ${message}`).toBeDefined();
  return call as PromptCall;
}

function directoryValidator(
  calls: PromptCall[],
): (value: string) => string | undefined {
  const validate = promptNamed(calls, PROJECT_DIRECTORY).input.validate;
  expect(validate, "validate of the project directory prompt").toBeDefined();
  return validate as (value: string) => string | undefined;
}

describe("run: no project directory without a terminal or with --yes", () => {
  it("without a terminal exits 1 with the missing-directory error and asks nothing", async () => {
    const h = await harness({ interactive: false });
    const calls = usePrompter(h, wizardRules(h));
    await expect(run([], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([`Missing project directory.\n${USAGE}`]);
    expect(calls).toEqual([]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("with a terminal and --yes exits 1 with the missing-directory error and asks nothing", async () => {
    const h = await harness();
    const calls = usePrompter(h, wizardRules(h));
    await expect(run(["--yes", "--source", h.kitDir], h.deps)).resolves.toBe(1);
    expect(h.errors[0]?.startsWith("Missing project directory.")).toBe(true);
    expect(h.errors).toEqual([`Missing project directory.\n${USAGE}`]);
    expect(calls).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("without a terminal and without --yes still names the missing directory", async () => {
    const h = await harness({ interactive: false });
    const calls = usePrompter(h, wizardRules(h));
    await expect(run(["--source", h.kitDir], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([`Missing project directory.\n${USAGE}`]);
    expect(calls).toEqual([]);
  });
});

describe("run: asking for the project directory", () => {
  it("creates the project in the answered directory after one intro printed before the prompt", async () => {
    const h = await harness();
    recordIntro(h);
    const calls = usePrompter(h, wizardRules(h));
    h.projectDir = join(h.cwd, "shop-app");
    await expect(
      run(["--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(callNamed(h, GATO_CREATE).args[2]).toBe(join(h.cwd, "shop-app"));
    expect(callNamed(h, GATO_CREATE).args).toContain("--title=Shop App");
    expect(nextStepsOf(h)[0]).toBe("cd shop-app");
    const prompt = promptNamed(calls, PROJECT_DIRECTORY);
    expect(prompt.method).toBe("text");
    expect(prompt.input.defaultValue).toBe("my-gato-app");
    expect(prompt.input.placeholder).toBe("my-gato-app");
    expect(calls[0]?.input.message).toBe(PROJECT_DIRECTORY);
    expect(introCount(h)).toBe(1);
    expect(h.events.indexOf(`intro ${INTRO}`)).toBeLessThan(
      h.events.indexOf(`prompt ${PROJECT_DIRECTORY}`),
    );
    expect(h.events.indexOf(`intro ${INTRO}`)).toBeGreaterThan(-1);
  });

  it.each([
    ["", "my-gato-app", "My Gato App"],
    ["   ", "my-gato-app", "My Gato App"],
    ["  shop-app  ", "shop-app", "Shop App"],
  ])(
    "the answer %j creates the project in %s",
    async (answer, directory, title) => {
      const h = await harness();
      usePrompter(
        h,
        wizardRules(h, [
          { method: "text", message: PROJECT_DIRECTORY, answer },
        ]),
      );
      h.projectDir = join(h.cwd, directory);
      await expect(
        run(["--source", h.kitDir, "--skip-install"], h.deps),
      ).resolves.toBe(0);
      expect(callNamed(h, GATO_CREATE).args[2]).toBe(join(h.cwd, directory));
      expect(callNamed(h, GATO_CREATE).args).toContain(`--title=${title}`);
    },
  );

  it("the prompt validates the name and refuses a non-empty existing directory", async () => {
    const h = await harness();
    await mkdir(join(h.cwd, "taken"));
    await writeFile(join(h.cwd, "taken", "README.md"), "x");
    await mkdir(join(h.cwd, "empty-dir"));
    const calls = usePrompter(h, wizardRules(h));
    h.projectDir = join(h.cwd, "shop-app");
    await expect(
      run(["--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    const validate = directoryValidator(calls);
    expect(validate("Shop App")).toBe(
      `Project name "Shop App": ${NAME_ERROR_SUFFIX}\nTry: shop-app`,
    );
    expect(validate("  Shop App  ")).toBe(
      `Project name "Shop App": ${NAME_ERROR_SUFFIX}\nTry: shop-app`,
    );
    expect(validate("a")).toBe(`Project name "a": ${NAME_ERROR_SUFFIX}`);
    expect(validate("taken")).toBe(
      `Directory ${join(h.cwd, "taken")} exists and is not empty (README.md); choose another name or empty it.`,
    );
    expect(validate(" taken ")).toBe(
      `Directory ${join(h.cwd, "taken")} exists and is not empty (README.md); choose another name or empty it.`,
    );
    expect(validate("good-name")).toBeUndefined();
    expect(validate("empty-dir")).toBeUndefined();
    expect(validate("")).toBeUndefined();
  });

  it("an empty answer is validated as the default directory", async () => {
    const h = await harness();
    await mkdir(join(h.cwd, "my-gato-app"));
    await writeFile(join(h.cwd, "my-gato-app", "README.md"), "x");
    const calls = usePrompter(h, wizardRules(h));
    h.projectDir = join(h.cwd, "shop-app");
    await expect(
      run(["--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(directoryValidator(calls)("")).toBe(
      `Directory ${join(h.cwd, "my-gato-app")} exists and is not empty (README.md); choose another name or empty it.`,
    );
  });

  it("with a directory argument asks no directory question and prints the intro once", async () => {
    const h = await harness();
    recordIntro(h);
    const calls = usePrompter(h, wizardRules(h));
    await expect(
      run(["my-app", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(calls.map((call) => call.input.message)).not.toContain(
      PROJECT_DIRECTORY,
    );
    expect(introCount(h)).toBe(1);
    expect(h.events.indexOf(`intro ${INTRO}`)).toBeLessThan(
      h.events.indexOf("prompt Modules"),
    );
  });

  it("with --yes prints the intro once, before the first step", async () => {
    const h = await harness();
    recordIntro(h);
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(introCount(h)).toBe(1);
    const intro = h.events.indexOf(`intro ${INTRO}`);
    const firstWork = h.events.findIndex(
      (event) => event.startsWith("task ") || event.startsWith("spawn "),
    );
    expect(intro).toBeGreaterThan(-1);
    expect(intro).toBeLessThan(firstWork);
  });
});

describe("run: Docker is checked before the questions", () => {
  it("--yes without Docker warns, skips the Docker setup and finishes with exit 0", async () => {
    const h = await harness({ results: UNAVAILABLE_DOCKER });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(h.uiLines).toContain(DOCKER_NOT_FOUND);
    expect(steps(h)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      GIT_INIT,
      NPM_INSTALL,
      GIT_ADD,
      COMMIT,
    ]);
    expect(steps(h)).not.toContain(MIGRATE);
    expect(steps(h).some((name) => name.startsWith("docker compose"))).toBe(
      false,
    );
    expect(nextStepsOf(h)).toContain("docker compose up -d --wait");
    expect(h.uiLines.at(-1)).toBe(
      "Created My App in my-app. Finish the setup with the steps below.",
    );
    expect(output(h)).not.toContain("Docker is not available");
  });

  it("--yes --setup without Docker still sets up and reports the unavailable Docker with exit 1", async () => {
    const h = await harness({ results: UNAVAILABLE_DOCKER });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--setup"], h.deps),
    ).resolves.toBe(1);
    expect(h.uiLines).toContain(DOCKER_NOT_FOUND);
    expect(steps(h).filter((name) => name === DOCKER_INFO)).toHaveLength(2);
    expect(steps(h).slice(0, 2)).toEqual([DOCKER_INFO, GATO_CREATE]);
    expect(output(h)).toContain("Docker is not available");
    expect(steps(h)).not.toContain(MIGRATE);
  });

  it("asked without Docker, the database defaults to own and the Docker setup to no, after the warning", async () => {
    const h = await harness({ results: UNAVAILABLE_DOCKER });
    recordIntro(h);
    const calls = usePrompter(h, wizardRules(h));
    await expect(run(["my-app", "--source", h.kitDir], h.deps)).resolves.toBe(
      0,
    );
    expect(promptNamed(calls, "Database").input.initialValue).toBe("own");
    expect(promptNamed(calls, DOCKER_SETUP_QUESTION).input.initialValue).toBe(
      false,
    );
    const warning = h.events.indexOf(`warn ${DOCKER_NOT_FOUND}`);
    expect(warning).toBeGreaterThan(-1);
    expect(warning).toBeLessThan(h.events.indexOf("prompt Modules"));
    expect(steps(h)[0]).toBe(DOCKER_INFO);
  });

  it("asked with Docker, there is no warning and the defaults stay docker and yes", async () => {
    const h = await harness();
    const calls = usePrompter(h, wizardRules(h));
    await expect(run(["my-app", "--source", h.kitDir], h.deps)).resolves.toBe(
      0,
    );
    expect(output(h)).not.toContain(DOCKER_NOT_FOUND);
    expect(promptNamed(calls, "Database").input.initialValue).toBe("docker");
    expect(promptNamed(calls, DOCKER_SETUP_QUESTION).input.initialValue).toBe(
      true,
    );
    expect(steps(h)[0]).toBe(DOCKER_INFO);
  });

  it("--yes with Docker runs docker info before gato create and sets up as before", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    expect(output(h)).not.toContain(DOCKER_NOT_FOUND);
    expect(steps(h).slice(0, 3)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      DOCKER_INFO,
    ]);
    expect(steps(h)).toContain(MIGRATE);
  });

  it.each([
    [["--skip-docker"]],
    [["--skip-install"]],
    [["--database", "own"]],
    [OWN_FLAGS],
  ])("%j does not run docker info before the questions", async (flags) => {
    const h = await harness({ results: UNAVAILABLE_DOCKER });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", ...flags], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).not.toContain(DOCKER_INFO);
    expect(output(h)).not.toContain(DOCKER_NOT_FOUND);
  });

  it("an interactive --database own run does not check Docker", async () => {
    const h = await harness({ results: UNAVAILABLE_DOCKER });
    usePrompter(
      h,
      wizardRules(h, [
        { method: "text", message: "PostgreSQL URL", answer: OWN_URL },
      ]),
    );
    await expect(
      run(["my-app", "--source", h.kitDir, "--database", "own"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).not.toContain(DOCKER_INFO);
  });
});

describe("run: the latest GatoJS release and the download task", () => {
  it("takes the version from the latest release with one API call before the package.json", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: jsonResponse({ tag_name: "v0.61.0" }),
        [CONTENTS_0610]: KIT_PACKAGE,
        [GATO_JSON_0610]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0610]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      CONTENTS_0610,
      GATO_JSON_0610,
      CODELOAD_TARBALL_0610,
    ]);
  });

  it("a latest release that is not v<x.y.z> falls back to the tags", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: jsonResponse({ tag_name: "nightly" }),
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }, { name: "v0.61.0" }]),
        [CONTENTS_0610]: KIT_PACKAGE,
        [GATO_JSON_0610]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0610]: bytesResponse([1]),
      },
    });
    await expect(
      run(["my-app", "--yes", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).toEqual([
      RELEASES_LATEST,
      TAGS_PAGE_1,
      CONTENTS_0610,
      GATO_JSON_0610,
      CODELOAD_TARBALL_0610,
    ]);
  });

  it("a 500 on the latest release exits 1 without the tags or a download", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: statusResponse(500),
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.60.0" }]),
      },
    });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(output(h)).toContain("GitHub returned 500");
    expect(h.fetchCalls.map((call) => call.url)).toEqual([RELEASES_LATEST]);
    expect(h.tempDirs).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it("--gato-version makes no release or tag request", async () => {
    const h = await harness({
      routes: {
        [RELEASES_LATEST]: jsonResponse({ tag_name: "v0.61.0" }),
        [TAGS_PAGE_1]: jsonResponse([{ name: "v0.61.0" }]),
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(h.fetchCalls.map((call) => call.url)).not.toContain(RELEASES_LATEST);
    expect(h.fetchCalls.map((call) => call.url)).not.toContain(TAGS_PAGE_1);
  });

  it("downloads in the Downloading GatoJS v<version> task after the single intro, without a log line", async () => {
    const h = await harness({
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    recordIntro(h);
    await expect(
      run(
        ["my-app", "--gato-version", "0.60.0", "--yes", "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    const download = h.events.indexOf("task Downloading GatoJS v0.60.0");
    expect(download).toBeGreaterThan(-1);
    expect(h.events.indexOf(`intro ${INTRO}`)).toBeGreaterThan(-1);
    expect(h.events.indexOf(`intro ${INTRO}`)).toBeLessThan(download);
    expect(introCount(h)).toBe(1);
    expect(h.events.indexOf(`fetch ${CODELOAD_TARBALL_0600}`)).toBeGreaterThan(
      download,
    );
    expect(h.logs.some((line) => line.startsWith("Downloading"))).toBe(false);
    expect(lines(h).some((line) => line.startsWith("Downloading"))).toBe(false);
  });

  it("asks for the directory before the download when none was given", async () => {
    const h = await harness({
      routes: {
        [CONTENTS_0600]: KIT_PACKAGE,
        [GATO_JSON_0600]: GATO_JSON_SUPPORTED,
        [CODELOAD_TARBALL_0600]: bytesResponse([1]),
      },
    });
    recordIntro(h);
    usePrompter(h, wizardRules(h));
    h.projectDir = join(h.cwd, "shop-app");
    await expect(
      run(["--gato-version", "0.60.0", "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(introCount(h)).toBe(1);
    expect(h.events.indexOf(`prompt ${PROJECT_DIRECTORY}`)).toBeLessThan(
      h.events.indexOf("task Downloading GatoJS v0.60.0"),
    );
    expect(callNamed(h, GATO_CREATE).args[2]).toBe(join(h.cwd, "shop-app"));
  });
});

const WINDOWS_REFUSED =
  "create-gato-app does not run on Windows directly yet. Run it inside WSL2 (https://learn.microsoft.com/windows/wsl/install), in a Linux directory such as ~/projects.";

const LATEST_0610_ROUTES = {
  [RELEASES_LATEST]: jsonResponse({ tag_name: "v0.61.0" }),
  [CONTENTS_0610]: KIT_PACKAGE,
  [GATO_JSON_0610]: GATO_JSON_SUPPORTED,
  [CODELOAD_TARBALL_0610]: bytesResponse([1]),
};

describe("run: native Windows is refused", () => {
  it("on win32 a --yes run exits 1 with only the WSL2 message, before any fetch, spawn, prompt or directory", async () => {
    const h = await harness({ platform: "win32", routes: LATEST_0610_ROUTES });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([WINDOWS_REFUSED]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(h.prompts).toEqual([]);
    expect(h.tempDirs).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("on win32 a run with a local source exits 1 before Docker is checked", async () => {
    const h = await harness({ platform: "win32" });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([WINDOWS_REFUSED]);
    expect(h.calls).toEqual([]);
    expect(h.probed).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("on win32 an interactive run without arguments exits 1 without asking anything", async () => {
    const h = await harness({
      platform: "win32",
      routes: LATEST_0610_ROUTES,
      script: [{ method: "text", answer: "my-app" }],
    });
    await expect(run([], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([WINDOWS_REFUSED]);
    expect(h.prompts).toEqual([]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("on win32 --help still exits 0 with the usage", async () => {
    const h = await harness({ platform: "win32" });
    await expect(run(["--help"], h.deps)).resolves.toBe(0);
    expect(h.logs).toContain(USAGE);
    expect(h.errors).toEqual([]);
  });

  it("on win32 --version still exits 0 with exactly the package version", async () => {
    const h = await harness({ platform: "win32" });
    await expect(run(["--version"], h.deps)).resolves.toBe(0);
    expect(h.logs).toEqual(["9.8.7"]);
    expect(h.errors).toEqual([]);
  });

  it.each(["linux", "darwin"] as const)(
    "on %s the full --yes run goes on as before",
    async (platform) => {
      const h = await harness({ platform });
      await expect(
        run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
      ).resolves.toBe(0);
      expect(h.errors).toEqual([]);
      expect(steps(h)).toEqual([
        DOCKER_INFO,
        GATO_CREATE,
        DOCKER_INFO,
        COMPOSE_UP,
        GIT_INIT,
        NPM_INSTALL,
        MIGRATE,
        GIT_ADD,
        COMMIT,
      ]);
      expect(h.uiLines.at(-1)).toBe("Done: My App is ready in my-app.");
    },
  );

  it.each(["linux", "darwin"] as const)(
    "on %s a run that downloads the latest release goes on as before",
    async (platform) => {
      const h = await harness({ platform, routes: LATEST_0610_ROUTES });
      await expect(
        run(["my-app", "--yes", "--skip-install"], h.deps),
      ).resolves.toBe(0);
      expect(h.fetchCalls.map((call) => call.url)).toEqual([
        RELEASES_LATEST,
        CONTENTS_0610,
        GATO_JSON_0610,
        CODELOAD_TARBALL_0610,
      ]);
    },
  );
});

describe("run: the ports of the shell and Docker started later", () => {
  const APP_ENV = "# PORT=3000\nAPP_URL=http://localhost:3000\n";
  const JOBS_ENV =
    "# REDIS_URL=redis://localhost:6379\nREDIS_URL=redis://localhost:6379\n";
  const WORKER = "The jobs worker, in a second terminal: npm run worker:dev";
  const OWN_POSTGRES_INSTEAD =
    "Your own PostgreSQL instead: set DATABASE_URL in .env, and leave out docker compose.";
  const OWN_POSTGRES_AND_REDIS_INSTEAD =
    "Your own PostgreSQL and Redis instead: set DATABASE_URL and REDIS_URL in .env, and leave out docker compose.";
  const DATABASE_MOVED =
    "Port 5432 was taken: the database uses 5433 (saved in .env).";
  const SAVED = "Saved in .env from your shell:";
  const BUSY_5432_TO_5532 = Array.from(
    { length: 101 },
    (_, index) => 5432 + index,
  );

  async function moduleHarness(
    options: HarnessOptions = {},
    extra = "",
  ): Promise<Harness> {
    const h = await harness({
      projectEnvExtra: `${APP_ENV}${extra}`,
      ...options,
    });
    await addJobsModule(h.kitDir);
    await writeFile(
      join(h.kitDir, "gato", "modules", "webhooks.json"),
      JSON.stringify({
        name: "webhooks",
        version: "0.1.0",
        description: "Webhooks",
        requires: ["jobs"],
      }),
    );
    return h;
  }

  function jobsHarness(
    options: HarnessOptions = {},
    extra = "",
  ): Promise<Harness> {
    return moduleHarness(
      { compose: KIT_COMPOSE_WITH_REDIS, ...options },
      `${JOBS_ENV}${extra}`,
    );
  }

  function start(h: Harness, ...flags: string[]): Promise<number> {
    return run(["my-app", "--source", h.kitDir, "--yes", ...flags], h.deps);
  }

  function linesOf(env: string[], key: string): string[] {
    return env.filter((line) => line.startsWith(`${key}=`));
  }

  function portVariables(env: string[]): string[] {
    return env.filter((line) => /^([A-Z_]+_)?PORT=\d/.test(line));
  }

  function savedLines(h: Harness): string[] {
    return lines(h).filter((line) => line.startsWith(SAVED));
  }

  async function envAtUp(h: Harness): Promise<string[]> {
    expect(h.envAtComposeUp).toHaveLength(1);
    return h.envAtComposeUp[0]?.split("\n") ?? [];
  }

  it("--skip-docker with jobs saves DB_PORT, REDIS_PORT and PORT of the shell once each, with their URLs, and says so", async () => {
    const h = await jobsHarness({
      env: { DB_PORT: "5470", REDIS_PORT: "6390", PORT: "3010" },
    });
    await expect(start(h, "--skip-docker", "--modules", "jobs")).resolves.toBe(
      0,
    );
    const env = await projectEnv(h);
    expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=5470"]);
    expect(linesOf(env, "REDIS_PORT")).toEqual(["REDIS_PORT=6390"]);
    expect(linesOf(env, "PORT")).toEqual(["PORT=3010"]);
    expect(linesOf(env, "REDIS_URL")).toEqual([
      "REDIS_URL=redis://localhost:6390",
    ]);
    expect(linesOf(env, "APP_URL")).toEqual(["APP_URL=http://localhost:3010"]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5470"));
    expect(env).toContain("COMPOSE_PROJECT_NAME=my-app-abc9ad");
    expect(env).toContain("SMTP_URL=smtp://localhost:1025");
    expect(savedLines(h)).toEqual([
      "Saved in .env from your shell: PORT=3010, DB_PORT=5470, REDIS_PORT=6390.",
    ]);
    expect(nextStepsOf(h)).toContain("Open http://localhost:3010");
    expect(h.probed).toEqual(expect.arrayContaining([3010, 5470, 6390]));
    expect(h.probed).not.toContain(5432);
    expect(h.errors).toEqual([]);
  });

  it("after saving the ports of the shell .env is readable by its owner only", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "5470" } });
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    expect(linesOf(await projectEnv(h), "DB_PORT")).toEqual(["DB_PORT=5470"]);
    expect((await stat(join(h.projectDir, ".env"))).mode & 0o777).toBe(0o600);
  });

  it("DB_PORT of the shell and DATABASE_URL on it are in .env before docker compose up, and the migration comes after", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "5470" } });
    await expect(start(h)).resolves.toBe(0);
    const env = await envAtUp(h);
    expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=5470"]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5470"));
    expect(steps(h).indexOf(MIGRATE)).toBeGreaterThan(
      steps(h).indexOf(COMPOSE_UP),
    );
    expect(savedLines(h)).toEqual([
      "Saved in .env from your shell: DB_PORT=5470.",
    ]);
  });

  it("the mailpit ports of the shell reach SMTP_URL and the Emails line", async () => {
    const h = await moduleHarness({
      env: { MAILPIT_UI_PORT: "8125", MAILPIT_SMTP_PORT: "2525" },
    });
    await expect(start(h)).resolves.toBe(0);
    const env = await envAtUp(h);
    expect(linesOf(env, "MAILPIT_UI_PORT")).toEqual(["MAILPIT_UI_PORT=8125"]);
    expect(linesOf(env, "MAILPIT_SMTP_PORT")).toEqual([
      "MAILPIT_SMTP_PORT=2525",
    ]);
    expect(linesOf(env, "SMTP_URL")).toEqual([
      "SMTP_URL=smtp://localhost:2525",
    ]);
    expect(nextStepsOf(h)).toContain("Emails: http://localhost:8125 (mailpit)");
  });

  it.each([
    ["with Docker", []],
    ["with --skip-docker", ["--skip-docker"]],
  ])(
    "%s the default ports in the shell write nothing and print no line",
    async (_name, flags) => {
      const h = await moduleHarness({ env: { DB_PORT: "5432", PORT: "3000" } });
      await expect(start(h, ...flags)).resolves.toBe(0);
      const env = await projectEnv(h);
      expect(portVariables(env)).toEqual([]);
      expect(env).toContain("APP_URL=http://localhost:3000");
      expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
      expect(savedLines(h)).toEqual([]);
    },
  );

  it("a busy DB_PORT of the shell with Docker exits 1, is not saved and is not said to be saved", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "5544" }, busy: [5544] });
    await expect(start(h)).resolves.toBe(1);
    const env = await projectEnv(h);
    expect(linesOf(env, "DB_PORT")).toEqual([]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
    expect(h.errors.join("\n")).toContain(
      "Port 5544 (DB_PORT, service db) is already in use, so the Docker services were not started.",
    );
    expect(savedLines(h)).toEqual([]);
  });

  it("a busy DB_PORT of the shell with --skip-docker is only a warning, and the free REDIS_PORT is still saved", async () => {
    const h = await jobsHarness({
      env: { DB_PORT: "5544", REDIS_PORT: "6390" },
      busy: [5544],
    });
    const warnings = recordWarnings(h);
    await expect(start(h, "--skip-docker", "--modules", "jobs")).resolves.toBe(
      0,
    );
    const env = await projectEnv(h);
    expect(linesOf(env, "DB_PORT")).toEqual([]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
    expect(linesOf(env, "REDIS_PORT")).toEqual(["REDIS_PORT=6390"]);
    expect(linesOf(env, "REDIS_URL")).toEqual([
      "REDIS_URL=redis://localhost:6390",
    ]);
    expect(warnings.join("\n")).toContain("Port 5544 (DB_PORT, service db)");
    expect(savedLines(h)).toEqual([
      "Saved in .env from your shell: REDIS_PORT=6390.",
    ]);
    expect(h.errors).toEqual([]);
  });

  it("a busy PORT of the shell with --skip-docker is an error and is not saved", async () => {
    const h = await moduleHarness({ env: { PORT: "4000" }, busy: [4000] });
    await expect(start(h, "--skip-docker")).resolves.toBe(1);
    const env = await projectEnv(h);
    expect(linesOf(env, "PORT")).toEqual([]);
    expect(env).toContain("APP_URL=http://localhost:3000");
    expect(h.errors.join("\n")).toContain(
      "Port 4000 (PORT, service app) is already in use",
    );
    expect(savedLines(h)).toEqual([]);
  });

  it.each(["abc", "70000"])(
    "DB_PORT=%s of the shell is not saved and not probed, with a warning to unset it",
    async (value) => {
      const h = await jobsHarness({
        env: { DB_PORT: value, REDIS_PORT: "6390" },
      });
      const warnings = recordWarnings(h);
      await expect(
        start(h, "--skip-docker", "--modules", "jobs"),
      ).resolves.toBe(0);
      const env = await projectEnv(h);
      expect(linesOf(env, "DB_PORT")).toEqual([]);
      expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
      expect(linesOf(env, "REDIS_PORT")).toEqual(["REDIS_PORT=6390"]);
      expect(warnings).toEqual([
        `DB_PORT=${value} in your shell is not a port. Unset it before you run docker compose.`,
      ]);
      expect(h.probed).not.toContain(70000);
    },
  );

  it("PORT=abc of the shell warns about npm run dev, not docker compose, and is not saved", async () => {
    const h = await moduleHarness({ env: { PORT: "abc" } });
    const warnings = recordWarnings(h);
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    expect(warnings).toEqual([
      "PORT=abc in your shell is not a port. Unset it before you run npm run dev.",
    ]);
    const env = await projectEnv(h);
    expect(linesOf(env, "PORT")).toEqual([]);
    expect(env).toContain("APP_URL=http://localhost:3000");
  });

  it("DB_PORT=abc of the shell does not stop a busy 5432 from moving", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "abc" }, busy: [5432] });
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=5433"]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5433"));
    expect(h.uiLines).toContain(DATABASE_MOVED);
  });

  it("a busy DB_PORT of the shell with Docker suggests a free port and DATABASE_URL on it, one per line", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "5544" }, busy: [5544] });
    await expect(start(h)).resolves.toBe(1);
    expect(h.errors).toEqual([
      [
        "Port 5544 (DB_PORT, service db) is already in use, so the Docker services were not started.",
        "Set free ports in .env, then run the remaining steps below:",
        "  DB_PORT=5545",
        `  DATABASE_URL=postgresql://${DEV_CREDENTIALS}@localhost:5545/my_app`,
      ].join("\n"),
    ]);
  });

  it("a busy DB_PORT of the shell with --skip-docker suggests a free port with DATABASE_URL and says to unset the variable", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "5544" }, busy: [5544] });
    const warnings = recordWarnings(h);
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    expect(warnings).toEqual([
      [
        "Port 5544 (DB_PORT, service db) is already in use.",
        "Set free ports in .env before you run docker compose:",
        "  DB_PORT=5545",
        `  DATABASE_URL=postgresql://${DEV_CREDENTIALS}@localhost:5545/my_app`,
        "Unset DB_PORT in your shell too: it wins over .env.",
      ].join("\n"),
    ]);
  });

  it("a default port that cannot move with --skip-docker asks for a free port and names no shell variable", async () => {
    const h = await moduleHarness({ busy: BUSY_5432_TO_5532 });
    const warnings = recordWarnings(h);
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    expect(warnings).toEqual([
      [
        "Port 5432 (DB_PORT, service db) is already in use.",
        "Set free ports in .env before you run docker compose:",
        "  DB_PORT=<free port>",
      ].join("\n"),
    ]);
  });

  it("busy PORT and DB_PORT of the shell with --skip-docker: the error has only the app port, the warning only the database", async () => {
    const h = await moduleHarness({
      env: { PORT: "4000", DB_PORT: "5544" },
      busy: [4000, 5544],
    });
    const warnings = recordWarnings(h);
    await expect(start(h, "--skip-docker")).resolves.toBe(1);
    expect(h.errors).toHaveLength(1);
    const error = (h.errors[0] ?? "").split("\n");
    expect(error[0]).toContain(
      "Port 4000 (PORT, service app) is already in use",
    );
    expect(error.slice(-2)).toEqual([
      "  PORT=4001",
      "  APP_URL=http://localhost:4001",
    ]);
    expect(h.errors[0]).not.toContain("DB_PORT");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("  DB_PORT=5545");
    expect(warnings[0]).not.toMatch(/\bPORT\b|APP_URL|4000/);
  });

  it.each([
    ["--skip-docker", ["--skip-docker"]],
    ["an own database", ["--database", "own"]],
  ])(
    "%s: a busy PORT of the shell says to unset it and suggests a free port, without a word about Docker",
    async (_name, flags) => {
      const h = await moduleHarness({ env: { PORT: "4000" }, busy: [4000] });
      await expect(start(h, ...flags)).resolves.toBe(1);
      expect(h.errors).toEqual([
        [
          "Port 4000 (PORT, service app) is already in use.",
          "Unset PORT in your shell: it wins over .env.",
          "Set a free port in .env before you run npm run dev:",
          "  PORT=4001",
          "  APP_URL=http://localhost:4001",
        ].join("\n"),
      ]);
    },
  );

  it("--skip-docker: a busy default app port that cannot move asks for a free port and names no shell variable", async () => {
    const busy = Array.from({ length: 101 }, (_, index) => 3000 + index);
    const h = await moduleHarness({ busy });
    await expect(start(h, "--skip-docker")).resolves.toBe(1);
    expect(h.errors).toEqual([
      [
        "Port 3000 (PORT, service app) is already in use.",
        "Set a free port in .env before you run npm run dev:",
        "  PORT=<free port>",
      ].join("\n"),
    ]);
  });

  it("a busy PORT of the shell with Docker says that the Docker services were not started", async () => {
    const h = await moduleHarness({ env: { PORT: "4000" }, busy: [4000] });
    await expect(start(h)).resolves.toBe(1);
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]).toContain(
      "Port 4000 (PORT, service app) is already in use, so the Docker services were not started.",
    );
  });

  it("DB_PORT of the shell wins over a busy 5432: nothing moves", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "5470" }, busy: [5432] });
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    expect(linesOf(await projectEnv(h), "DB_PORT")).toEqual(["DB_PORT=5470"]);
    expect(output(h)).not.toContain("was taken");
  });

  it("a port that moves does not take a port chosen in the shell", async () => {
    const h = await moduleHarness({ env: { DB_PORT: "8026" }, busy: [8025] });
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=8026"]);
    expect(linesOf(env, "MAILPIT_UI_PORT")).toEqual(["MAILPIT_UI_PORT=8027"]);
  });

  it("--skip-docker with 3000 and 5432 busy saves both moves", async () => {
    const h = await moduleHarness({ busy: [3000, 5432] });
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(linesOf(env, "PORT")).toEqual(["PORT=3001"]);
    expect(linesOf(env, "APP_URL")).toEqual(["APP_URL=http://localhost:3001"]);
    expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=5433"]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5433"));
  });

  it.each([
    ["with Docker", []],
    ["with --skip-docker", ["--skip-docker"]],
  ])(
    "%s a chosen PORT and moved ports are all saved, also in one value that names two of them",
    async (_name, flags) => {
      const h = await moduleHarness(
        { env: { PORT: "3010" }, busy: [5432, 8025] },
        "ORIGINS=http://localhost:3000,http://localhost:8025\n",
      );
      await expect(start(h, ...flags)).resolves.toBe(0);
      const env = await projectEnv(h);
      expect(linesOf(env, "PORT")).toEqual(["PORT=3010"]);
      expect(linesOf(env, "APP_URL")).toEqual([
        "APP_URL=http://localhost:3010",
      ]);
      expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=5433"]);
      expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5433"));
      expect(linesOf(env, "MAILPIT_UI_PORT")).toEqual(["MAILPIT_UI_PORT=8026"]);
      expect(linesOf(env, "ORIGINS")).toEqual([
        "ORIGINS=http://localhost:3010,http://localhost:8026",
      ]);
      expect(savedLines(h)).toEqual([
        "Saved in .env from your shell: PORT=3010.",
      ]);
      expect(h.uiLines).toContain(DATABASE_MOVED);
    },
  );

  it.each([
    [
      "chosen in the shell",
      { env: { DB_PORT: "5470" } },
      "DB_PORT=5470",
      "SHOP_URL=postgresql://localhost:5470/shop",
    ],
    [
      "moved from a busy one",
      { busy: [5432] },
      "DB_PORT=5433",
      "SHOP_URL=postgresql://localhost:5433/shop",
    ],
  ])(
    "a .env that names a variable twice ends with the port %s, because the last line wins",
    async (_name, options, port, url) => {
      const h = await moduleHarness(
        options,
        [
          "DB_PORT=5440",
          "SHOP_URL=postgresql://localhost:5440/shop",
          "DB_PORT=5432",
          "SHOP_URL=postgresql://localhost:5432/shop",
          "",
        ].join("\n"),
      );
      await expect(start(h, "--skip-docker")).resolves.toBe(0);
      const env = await projectEnv(h);
      expect(linesOf(env, "DB_PORT").at(-1)).toBe(port);
      expect(linesOf(env, "SHOP_URL").at(-1)).toBe(url);
    },
  );

  const WAYS_WITHOUT_DOCKER: [string, HarnessOptions, string[]][] = [
    ["--skip-docker", {}, ["--yes", "--skip-docker"]],
    ["--skip-install", {}, ["--yes", "--skip-install"]],
    ["a stopped Docker", { results: UNAVAILABLE_DOCKER }, ["--yes"]],
    ["no docker program", { rejects: ["docker"] }, ["--yes"]],
    ["a no to the setup", {}, []],
  ];

  describe.each(WAYS_WITHOUT_DOCKER)("%s", (_name, options, flags) => {
    async function startWithoutDocker(
      more: HarnessOptions,
    ): Promise<{ h: Harness; code: number; warnings: string[] }> {
      const h = await moduleHarness({ ...options, ...more });
      if (!flags.includes("--yes")) {
        usePrompter(h, wizardRules(h));
      }
      const warnings = recordWarnings(h);
      const code = await run(
        ["my-app", "--source", h.kitDir, ...flags],
        h.deps,
      );
      expect(steps(h).some((name) => name.startsWith("docker compose"))).toBe(
        false,
      );
      return { h, code, warnings };
    }

    it("saves DB_PORT of the shell and DATABASE_URL on it", async () => {
      const { h, code } = await startWithoutDocker({
        env: { DB_PORT: "5470" },
      });
      expect(code).toBe(0);
      const env = await projectEnv(h);
      expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=5470"]);
      expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5470"));
    });

    it("moves a busy 5432 and exits 0", async () => {
      const { h, code } = await startWithoutDocker({ busy: [5432] });
      expect(code).toBe(0);
      const env = await projectEnv(h);
      expect(linesOf(env, "DB_PORT")).toEqual(["DB_PORT=5433"]);
      expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5433"));
      expect(h.uiLines).toContain(DATABASE_MOVED);
    });

    it("only warns when 5432 cannot move, still moves the app port and exits 0", async () => {
      const { h, code, warnings } = await startWithoutDocker({
        busy: [...BUSY_5432_TO_5532, 3000],
      });
      expect(code).toBe(0);
      expect(
        warnings.filter((warning) => warning.includes("DB_PORT=<free port>")),
      ).toHaveLength(1);
      expect(h.errors).toEqual([]);
      const env = await projectEnv(h);
      expect(linesOf(env, "DB_PORT")).toEqual([]);
      expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
      expect(linesOf(env, "PORT")).toEqual(["PORT=3001"]);
      expect(linesOf(env, "APP_URL")).toEqual([
        "APP_URL=http://localhost:3001",
      ]);
      expect(h.uiLines.at(-1)).toMatch(
        /^Created .+ in my-app\. Finish the setup with the steps below\.$/,
      );
    });
  });

  it("--skip-docker never runs docker, also when it is not installed", async () => {
    const h = await moduleHarness({ rejects: ["docker"], busy: [5432] });
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    expect(h.calls.some((call) => call.command === "docker")).toBe(false);
  });

  it("an own database takes only PORT of the shell: DATABASE_URL and REDIS_URL stay, and a wrong DB_PORT is not mentioned", async () => {
    const h = await jobsHarness({
      env: { DB_PORT: "5470", REDIS_PORT: "abc", PORT: "3010" },
    });
    await expect(
      start(h, "--database", "own", "--modules", "jobs"),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(portVariables(env)).toEqual(["PORT=3010"]);
    expect(databaseUrlOf(env)).toEqual(devDatabaseOnPort("5432"));
    expect(linesOf(env, "REDIS_URL")).toEqual([
      "REDIS_URL=redis://localhost:6379",
    ]);
    expect(linesOf(env, "APP_URL")).toEqual(["APP_URL=http://localhost:3010"]);
    expect(savedLines(h)).toEqual([
      "Saved in .env from your shell: PORT=3010.",
    ]);
    expect(output(h)).not.toContain("is not a port");
    expect([...new Set(h.probed)]).toEqual([3010, 3100]);
  });

  const WORKER_MOVED =
    "Port 3100 was taken: the jobs worker uses 3101 (saved in .env).";

  function workerPorts(env: string[]): string[] {
    return linesOf(env, "JOBS_WORKER_PORT");
  }

  it("a free port of the worker is checked and not written", async () => {
    const h = await jobsHarness();
    await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
    expect(h.probed).toContain(3100);
    expect(workerPorts(await projectEnv(h))).toEqual([]);
    expect(output(h)).not.toContain("jobs worker uses");
  });

  it.each([
    ["with Docker", ["--modules", "jobs"]],
    ["with --skip-docker", ["--skip-docker", "--modules", "jobs"]],
    ["with an own database", ["--database", "own", "--modules", "jobs"]],
    ["with a module that requires jobs", ["--modules", "webhooks"]],
  ])(
    "%s a taken port of the worker moves to the next free one, saved and printed",
    async (_name, flags) => {
      const h = await jobsHarness({ busy: [3100] });
      await expect(start(h, ...flags)).resolves.toBe(0);
      expect(workerPorts(await projectEnv(h))).toEqual([
        "JOBS_WORKER_PORT=3101",
      ]);
      expect(h.uiLines).toContain(WORKER_MOVED);
      expect(h.errors).toEqual([]);
    },
  );

  it("the worker passes over taken ports and changes the line that .env already has", async () => {
    const h = await jobsHarness(
      { busy: [3100, 3101] },
      "JOBS_WORKER_PORT=3100\n",
    );
    await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
    expect(workerPorts(await projectEnv(h))).toEqual(["JOBS_WORKER_PORT=3102"]);
  });

  it("the worker moves from the port that .env names, not from 3100", async () => {
    const h = await jobsHarness(
      { busy: [3100, 3300] },
      "JOBS_WORKER_PORT=3300\n",
    );
    await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
    expect(workerPorts(await projectEnv(h))).toEqual(["JOBS_WORKER_PORT=3301"]);
    expect(h.probed).not.toContain(3100);
  });

  it("a free JOBS_WORKER_PORT of the shell is saved", async () => {
    const h = await jobsHarness({ env: { JOBS_WORKER_PORT: "3200" } });
    await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
    expect(workerPorts(await projectEnv(h))).toEqual(["JOBS_WORKER_PORT=3200"]);
    expect(savedLines(h)).toEqual([
      "Saved in .env from your shell: JOBS_WORKER_PORT=3200.",
    ]);
  });

  it.each([
    ["the app", "PORT"],
    ["the database", "DB_PORT"],
    ["Redis", "REDIS_PORT"],
  ])(
    "the worker leaves its port to %s, also when nothing listens there",
    async (_name, variable) => {
      const h = await jobsHarness({ env: { [variable]: "3100" } });
      await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
      const env = await projectEnv(h);
      expect(linesOf(env, variable)).toEqual([`${variable}=3100`]);
      expect(workerPorts(env)).toEqual(["JOBS_WORKER_PORT=3101"]);
      expect(h.uiLines).toContain(WORKER_MOVED);
    },
  );

  it("the worker does not move to the port of the app or of a service", async () => {
    const h = await jobsHarness({
      env: { PORT: "3101", DB_PORT: "3102" },
      busy: [3100],
    });
    await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
    expect(workerPorts(await projectEnv(h))).toEqual(["JOBS_WORKER_PORT=3103"]);
  });

  it("a busy JOBS_WORKER_PORT of the shell is only a warning and is not saved", async () => {
    const h = await jobsHarness({
      env: { JOBS_WORKER_PORT: "3200" },
      busy: [3200],
    });
    const warnings = recordWarnings(h);
    await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
    expect(warnings).toEqual([
      [
        "Port 3200 (JOBS_WORKER_PORT, the jobs worker) is already in use.",
        "Unset JOBS_WORKER_PORT in your shell: it wins over .env.",
        "Set JOBS_WORKER_PORT in .env to a free port before you run npm run worker:dev.",
      ].join("\n"),
    ]);
    expect(workerPorts(await projectEnv(h))).toEqual([]);
    expect(output(h)).not.toContain("the jobs worker uses");
    expect(savedLines(h)).toEqual([]);
    expect(h.errors).toEqual([]);
  });

  it("a worker without any free port is only a warning and nothing is written", async () => {
    const h = await jobsHarness({
      busy: Array.from({ length: 101 }, (_, index) => 3100 + index),
    });
    const warnings = recordWarnings(h);
    await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
    expect(warnings).toEqual([
      [
        "Port 3100 (JOBS_WORKER_PORT, the jobs worker) is already in use.",
        "Set JOBS_WORKER_PORT in .env to a free port before you run npm run worker:dev.",
      ].join("\n"),
    ]);
    expect(workerPorts(await projectEnv(h))).toEqual([]);
    expect(output(h)).not.toContain("the jobs worker uses");
    expect(h.errors).toEqual([]);
  });

  it.each([
    ["free", [], "JOBS_WORKER_PORT=3300"],
    ["taken", [3300], "JOBS_WORKER_PORT=3301"],
  ])(
    "JOBS_WORKER_PORT=abc of the shell warns, and the %s port of .env counts",
    async (_name, busy, line) => {
      const h = await jobsHarness(
        { env: { JOBS_WORKER_PORT: "abc" }, busy },
        "JOBS_WORKER_PORT=3300\n",
      );
      const warnings = recordWarnings(h);
      await expect(start(h, "--modules", "jobs")).resolves.toBe(0);
      expect(warnings).toEqual([
        "JOBS_WORKER_PORT=abc in your shell is not a port. Unset it before you run npm run worker:dev.",
      ]);
      expect(h.probed).toContain(3300);
      expect(h.probed).not.toContain(3100);
      expect(workerPorts(await projectEnv(h))).toEqual([line]);
    },
  );

  it("without jobs the port of the worker is neither checked nor written", async () => {
    const h = await moduleHarness({
      busy: [3100],
      env: { JOBS_WORKER_PORT: "3200" },
    });
    await expect(start(h)).resolves.toBe(0);
    expect(h.probed).not.toContain(3100);
    expect(h.probed).not.toContain(3200);
    expect(workerPorts(await projectEnv(h))).toEqual([]);
  });

  it("without jobs REDIS_PORT of the shell is neither saved nor checked", async () => {
    const h = await moduleHarness({ env: { REDIS_PORT: "abc" } });
    await expect(start(h, "--skip-docker")).resolves.toBe(0);
    expect(linesOf(await projectEnv(h), "REDIS_PORT")).toEqual([]);
    expect(output(h)).not.toContain("REDIS_PORT");
  });

  it("--skip-docker with a local MinIO saves MINIO_PORT of the shell with S3_ENDPOINT and moves a busy console port", async () => {
    const h = await moduleHarness({
      env: { MINIO_PORT: "9100" },
      busy: [9001],
    });
    await expect(
      start(h, "--skip-docker", "--modules", "uploads", "--storage", "s3"),
    ).resolves.toBe(0);
    const env = await projectEnv(h);
    expect(linesOf(env, "MINIO_PORT")).toEqual(["MINIO_PORT=9100"]);
    expect(linesOf(env, "S3_ENDPOINT")).toEqual([
      "S3_ENDPOINT=http://localhost:9100",
    ]);
    expect(linesOf(env, "MINIO_CONSOLE_PORT")).toEqual([
      "MINIO_CONSOLE_PORT=9002",
    ]);
  });

  it("--skip-docker with jobs prints exactly the steps that are left", async () => {
    const h = await jobsHarness();
    await expect(
      run(
        [
          "first-day",
          "--source",
          h.kitDir,
          "--yes",
          "--skip-docker",
          "--modules",
          "jobs",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toEqual([
      "cd first-day",
      "docker compose up -d --wait",
      OWN_POSTGRES_AND_REDIS_INSTEAD,
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      WORKER,
      OPEN_APP,
    ]);
  });

  it("--skip-docker with a module that requires jobs names Redis and the worker", async () => {
    const h = await jobsHarness();
    await expect(
      start(h, "--skip-docker", "--modules", "webhooks"),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toContain(OWN_POSTGRES_AND_REDIS_INSTEAD);
    expect(nextStepsOf(h)).toContain(WORKER);
  });

  it("--skip-docker with a local MinIO and no jobs starts the s3 profile and names no worker", async () => {
    const h = await moduleHarness();
    await expect(
      start(h, "--skip-docker", "--modules", "uploads", "--storage", "s3"),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toEqual([
      "cd my-app",
      "docker compose up -d --wait && docker compose --profile s3 up -d",
      OWN_POSTGRES_INSTEAD,
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("a finished setup with jobs leaves dev, the worker, the address and the emails", async () => {
    const h = await jobsHarness();
    await expect(
      start(h, "--modules", "jobs", "--admin-email", "a@b.co"),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toEqual([
      "cd my-app",
      "npm run dev",
      WORKER,
      OPEN_AND_SIGN_IN,
      MAILPIT_LINE,
    ]);
  });

  it("an own database with jobs gets the worker and no docker step", async () => {
    const h = await jobsHarness();
    await expect(
      start(h, "--modules", "jobs", "--admin-email", "a@b.co", ...OWN_FLAGS),
    ).resolves.toBe(0);
    expect(nextStepsOf(h)).toEqual([
      "cd my-app",
      "npm run dev",
      WORKER,
      OPEN_AND_SIGN_IN,
    ]);
  });
});

const SUBFOLDER = "/usr/local/bin/node /nm/gato-cli/dist/gato.mjs subfolder";
const NPM_PREFIX = "npm prefix";
const READ_HOOKS = "git config --local core.hooksPath";
const UNSET_HOOKS = "git config --local --unset core.hooksPath";
const PROJECT_HOOKS = "frontend/.husky/_";
const PROJECT_NAME = "Project name";
const AGENT_SESSIONS = "Agent sessions started in";
const SUPPORTED_VERSION = "0.161.0";

type RepositoryHarness = Harness & { repo: string; target: string };

async function repositoryHarness(
  options: HarnessOptions & {
    repoName?: string;
    target?: string;
    files?: Record<string, string>;
  } = {},
): Promise<RepositoryHarness> {
  const { repoName = "acme", target = "frontend", files, ...rest } = options;
  const h = await harness({
    realGit: true,
    gatoVersion: SUPPORTED_VERSION,
    cwdName: repoName,
    ...rest,
  });
  await createRepository(h.cwd, files);
  h.projectDir = join(h.cwd, target);
  return { ...h, repo: await realpath(h.cwd), target };
}

function create(h: RepositoryHarness, ...flags: string[]): Promise<number> {
  return run(
    [h.target, "--source", h.kitDir, "--yes", "--skip-docker", ...flags],
    h.deps,
  );
}

function createArguments(h: Harness): string[] {
  return callNamed(h, GATO_CREATE).args;
}

function withoutGit(h: Harness): string[] {
  return steps(h).filter((name) => !name.startsWith("git "));
}

function gitWrites(h: Harness): string[] {
  return steps(h).filter((name) => /^git (init|add|commit)\b/.test(name));
}

async function subjectsOf(dir: string): Promise<string[]> {
  return (await gitOutput(["log", "--format=%s"], dir)).split("\n");
}

describe("run: --name", () => {
  it("names the project acme-portal in the folder frontend", async () => {
    const h = await harness();
    h.projectDir = join(h.cwd, "frontend");
    await expect(
      run(
        [
          "frontend",
          "--name",
          "acme-portal",
          "--yes",
          "--no-install",
          "--skip-docker",
          "--source",
          h.kitDir,
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(createArguments(h)).toEqual([
      GATO,
      "create",
      join(h.cwd, "frontend"),
      "--yes",
      "--no-install",
      "--no-git",
      "--modules=",
      "--locales=en",
      "--default-locale=en",
      "--title=Acme Portal",
      "--name=acme-portal",
      `--source=${h.kitDir}`,
    ]);
    expect(await projectEnv(h)).toContain(
      "COMPOSE_PROJECT_NAME=acme-portal-abc9ad",
    );
  });

  it("allows any folder name", async () => {
    const h = await harness();
    h.projectDir = join(h.cwd, "Front End");
    await expect(
      run(
        [
          "Front End",
          "--name=acme-portal",
          "--yes",
          "--skip-install",
          "--source",
          h.kitDir,
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(createArguments(h)[2]).toBe(join(h.cwd, "Front End"));
    expect(createArguments(h)).toContain("--name=acme-portal");
  });

  it("the prompt for the directory allows any folder name with --name", async () => {
    const h = await harness();
    const calls = usePrompter(h, wizardRules(h));
    h.projectDir = join(h.cwd, "shop-app");
    await expect(
      run(
        ["--name", "acme-portal", "--source", h.kitDir, "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(directoryValidator(calls)("Front End")).toBeUndefined();
    expect(createArguments(h)).toContain("--name=acme-portal");
  });

  it("Bad_Name exits 1 with a suggestion, writes nothing and downloads nothing", async () => {
    const h = await harness();
    await expect(
      run(["frontend", "--name", "Bad_Name", "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      'Project name "Bad_Name": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters\nTry: bad-name',
    ]);
    expect(existsSync(join(h.cwd, "frontend"))).toBe(false);
    expect(h.fetchCalls).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(h.tempDirs).toEqual([]);
  });

  it("a bad --name stops an interactive run before the first question", async () => {
    const h = await harness();
    const calls = usePrompter(h, wizardRules(h));
    await expect(
      run(["--name", "Bad_Name", "--source", h.kitDir], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      'Project name "Bad_Name": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters\nTry: bad-name',
    ]);
    expect(calls).toEqual([]);
    expect(h.calls).toEqual([]);
  });

  it.each([[["--name"]], [["--name="]]])(
    "%j without a value exits 1 and runs nothing",
    async (flags) => {
      const h = await harness();
      await expect(run(["frontend", "--yes", ...flags], h.deps)).resolves.toBe(
        1,
      );
      expect(h.errors).toEqual(["--name needs a value"]);
      expect(h.fetchCalls).toEqual([]);
      expect(h.calls).toEqual([]);
    },
  );
});

describe("run: inside an existing repository", () => {
  it("takes the name of the repository, runs gato subfolder last and never creates a repository or a commit", async () => {
    const h = await repositoryHarness();
    await expect(
      run(
        ["frontend", "--source", h.kitDir, "--yes", "--admin-email", "a@b.co"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(withoutGit(h)).toEqual([
      DOCKER_INFO,
      GATO_CREATE,
      NPM_PREFIX,
      DOCKER_INFO,
      COMPOSE_UP,
      NPM_INSTALL,
      MIGRATE,
      ADMIN_CREATE,
      SUBFOLDER,
    ]);
    expect(callNamed(h, SUBFOLDER)).toEqual({
      command: NODE,
      args: [GATO, "subfolder"],
      cwd: h.projectDir,
      stdio: "pipe",
    });
    expect(gitWrites(h)).toEqual([]);
    expect(createArguments(h)).toContain("--name=acme");
    expect(createArguments(h)).toContain("--title=Acme");
    expect(await projectEnv(h)).toContain("COMPOSE_PROJECT_NAME=acme-abc9ad");
    expect(existsSync(join(h.projectDir, ".git"))).toBe(false);
    expect(await subjectsOf(h.repo)).toEqual(["existing commit"]);
  });

  it("stages nothing in the repository", async () => {
    const h = await repositoryHarness();
    await expect(create(h)).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=acme");
    expect(await gitOutput(["diff", "--cached", "--name-only"], h.repo)).toBe(
      "",
    );
  });

  it("the next steps name the repository and the hooks before npm run dev, without a commit line", async () => {
    const h = await repositoryHarness();
    await expect(create(h)).resolves.toBe(0);
    const review = `The project is in frontend/ of the repository at ${h.repo}. Review and commit it there.`;
    const agents = `Agent sessions started in ${h.repo} need the hooks of the project: npx gato subfolder prints them for ${h.repo}/.claude/settings.json.`;
    const next = nextStepsOf(h);
    expect(next).toContain(review);
    expect(next).toContain(agents);
    expect(next.indexOf(review)).toBeLessThan(next.indexOf("npm run dev"));
    expect(next.indexOf(agents)).toBeLessThan(next.indexOf("npm run dev"));
    expect(next.some((step) => step.includes("git add"))).toBe(false);
  });

  it("finds the repository of a target given by its path, two folders deep", async () => {
    const h = await harness({
      realGit: true,
      gatoVersion: SUPPORTED_VERSION,
    });
    const repo = join(h.root, "acme");
    await createRepository(repo);
    h.projectDir = join(repo, "apps", "web");
    await expect(
      run(
        [h.projectDir, "--source", h.kitDir, "--yes", "--skip-docker"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=acme");
    expect(callNamed(h, SUBFOLDER).cwd).toBe(h.projectDir);
    expect(gitWrites(h)).toEqual([]);
    expect(nextStepsOf(h)).toContain(
      `The project is in apps/web/ of the repository at ${await realpath(repo)}. Review and commit it there.`,
    );
  });

  it("--skip-install runs gato subfolder too", async () => {
    const h = await repositoryHarness();
    await expect(create(h, "--skip-install")).resolves.toBe(0);
    expect(withoutGit(h)).toEqual([
      GATO_CREATE,
      NPM_PREFIX,
      COMPLETE_LOCKFILE,
      SUBFOLDER,
    ]);
    expect(gitWrites(h)).toEqual([]);
    expect(nextStepsOf(h).some((step) => step.includes("git add"))).toBe(false);
  });

  it("a failed npm install still ends with gato subfolder and exit code 1", async () => {
    const h = await repositoryHarness({
      results: { [NPM_INSTALL]: { code: 1, stderr: "npm error" } },
    });
    await expect(create(h)).resolves.toBe(1);
    expect(withoutGit(h)).toEqual([
      GATO_CREATE,
      NPM_PREFIX,
      NPM_INSTALL,
      SUBFOLDER,
    ]);
    expect(gitWrites(h)).toEqual([]);
  });

  it("does not print the hook block of gato subfolder", async () => {
    const h = await repositoryHarness({
      results: { [SUBFOLDER]: { stdout: '{ "hooks": "PreToolUse" }' } },
    });
    await expect(create(h)).resolves.toBe(0);
    expect(steps(h)).toContain(SUBFOLDER);
    expect(output(h)).not.toContain("PreToolUse");
  });

  it("Ctrl+C before the end leaves gato subfolder unrun", async () => {
    const h = await repositoryHarness();
    interruptAt(h, INSTALL_TASK);
    await expect(create(h)).resolves.toBe(130);
    expect(withoutGit(h)).toEqual([GATO_CREATE, NPM_PREFIX, NPM_INSTALL]);
    expect(gitWrites(h)).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(await subjectsOf(h.repo)).toEqual(["existing commit"]);
  });
});

describe("run: the project name inside a repository", () => {
  it.each([
    ["Acme_Portal", "frontend", "--name=acme-portal"],
    ["123", "frontend", "--name=frontend"],
    ["acme", "Frontend", "--name=acme"],
  ])(
    "repository %s and folder %s give %s",
    async (repoName, target, expected) => {
      const h = await repositoryHarness({ repoName, target });
      await expect(create(h)).resolves.toBe(0);
      expect(createArguments(h)[2]).toBe(h.projectDir);
      expect(createArguments(h)).toContain(expected);
      expect(steps(h)).toContain(SUBFOLDER);
    },
  );

  it("--name wins over the name of the repository", async () => {
    const h = await repositoryHarness();
    await expect(create(h, "--name", "shop")).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=shop");
    expect(await projectEnv(h)).toContain("COMPOSE_PROJECT_NAME=shop-abc9ad");
  });

  it("a repository without a usable name leaves the folder's name to the rule", async () => {
    const h = await repositoryHarness({ repoName: "123", target: "Frontend" });
    await expect(create(h)).resolves.toBe(1);
    expect(h.errors).toEqual([
      'Project name "Frontend": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters\nTry: frontend',
    ]);
    expect(steps(h)).not.toContain(GATO_CREATE);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("Bad_Name exits 1 and creates nothing", async () => {
    const h = await repositoryHarness();
    await expect(create(h, "--name", "Bad_Name")).resolves.toBe(1);
    expect(h.errors).toEqual([
      'Project name "Bad_Name": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters\nTry: bad-name',
    ]);
    expect(withoutGit(h)).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });
});

describe("run: the wizard asks for the project name", () => {
  function nameQuestions(calls: PromptCall[]): PromptCall[] {
    return calls.filter((call) => call.input.message === PROJECT_NAME);
  }

  it.each([
    [
      "acme-portal",
      "--name=acme-portal",
      "--title=Acme Portal",
      "COMPOSE_PROJECT_NAME=acme-portal-abc9ad",
    ],
    ["", "--name=acme", "--title=Acme", "COMPOSE_PROJECT_NAME=acme-abc9ad"],
  ])(
    "inside a repository the answer %j gives %s",
    async (answer, name, title, composeName) => {
      const h = await repositoryHarness();
      const calls = usePrompter(
        h,
        wizardRules(h, [{ method: "text", message: PROJECT_NAME, answer }]),
      );
      await expect(
        run(["frontend", "--source", h.kitDir, "--skip-install"], h.deps),
      ).resolves.toBe(0);
      const asked = nameQuestions(calls);
      expect(asked).toHaveLength(1);
      expect(asked[0]?.input.defaultValue).toBe("acme");
      expect(asked[0]?.input.placeholder).toBe("acme");
      expect(createArguments(h)).toContain(name);
      expect(createArguments(h)).toContain(title);
      expect(await projectEnv(h)).toContain(composeName);
    },
  );

  it("prints the intro before the question", async () => {
    const h = await repositoryHarness();
    const printed: string[][] = [];
    usePrompter(
      h,
      wizardRules(h, [
        {
          method: "text",
          message: PROJECT_NAME,
          answer: () => {
            printed.push([...h.uiLines]);
            return "acme-portal";
          },
        },
      ]),
    );
    await expect(
      run(["frontend", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(printed).toEqual([["create-gato-app"]]);
  });

  it("offers the folder's name when the repository has no usable one", async () => {
    const h = await repositoryHarness({ repoName: "123" });
    const calls = usePrompter(
      h,
      wizardRules(h, [{ method: "text", message: PROJECT_NAME, answer: "" }]),
    );
    await expect(
      run(["frontend", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(nameQuestions(calls)[0]?.input.defaultValue).toBe("frontend");
    expect(createArguments(h)).toContain("--name=frontend");
  });

  it("the directory question inside a repository still refuses Frontend without --name", async () => {
    const h = await repositoryHarness();
    const calls = usePrompter(
      h,
      wizardRules(h, [
        { method: "text", message: PROJECT_DIRECTORY, answer: "frontend" },
        { method: "text", message: PROJECT_NAME, answer: "" },
      ]),
    );
    await expect(
      run(["--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(directoryValidator(calls)("Frontend")).toBe(
      'Project name "Frontend": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters\nTry: frontend',
    );
    expect(directoryValidator(calls)("frontend-2")).toBeUndefined();
    expect(nameQuestions(calls)).toHaveLength(1);
    expect(createArguments(h)).toContain("--name=acme");
  });

  it("cancelling the question creates nothing", async () => {
    const h = await repositoryHarness();
    usePrompter(
      h,
      wizardRules(h, [
        {
          method: "text",
          message: PROJECT_NAME,
          answer: new CancelledError(),
        },
      ]),
    );
    await expect(
      run(["frontend", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(1);
    expect(h.uiLines).toContain(
      "Cancelled. Nothing was created. Run npx create-gato-app again to start over.",
    );
    expect(withoutGit(h)).toEqual([]);
    expect(existsSync(h.projectDir)).toBe(false);
  });

  it("does not ask with --name", async () => {
    const h = await repositoryHarness();
    const calls = usePrompter(h, wizardRules(h));
    await expect(
      run(
        [
          "frontend",
          "--name",
          "acme-portal",
          "--source",
          h.kitDir,
          "--skip-install",
        ],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(nameQuestions(calls)).toEqual([]);
    expect(createArguments(h)).toContain("--name=acme-portal");
  });

  it("does not ask with --yes", async () => {
    const h = await repositoryHarness();
    const calls = usePrompter(h, []);
    await expect(create(h, "--skip-install")).resolves.toBe(0);
    expect(calls).toEqual([]);
    expect(createArguments(h)).toContain("--name=acme");
  });

  it("does not ask with --no-git", async () => {
    const h = await repositoryHarness();
    const calls = usePrompter(h, wizardRules(h));
    await expect(
      run(
        ["frontend", "--no-git", "--source", h.kitDir, "--skip-install"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(nameQuestions(calls)).toEqual([]);
    expect(createArguments(h)).toContain("--name=frontend");
  });

  it("does not ask outside a repository", async () => {
    const h = await harness();
    const calls = usePrompter(h, wizardRules(h));
    await expect(
      run(["my-app", "--source", h.kitDir, "--skip-install"], h.deps),
    ).resolves.toBe(0);
    expect(nameQuestions(calls)).toEqual([]);
    expect(createArguments(h)).toContain("--name=my-app");
  });

  it("does not ask without a terminal", async () => {
    const h = await repositoryHarness({ interactive: false });
    const calls = usePrompter(h, wizardRules(h));
    await expect(run(["frontend", "--source", h.kitDir], h.deps)).resolves.toBe(
      1,
    );
    expect(calls).toEqual([]);
    expect(withoutGit(h)).toEqual([]);
  });
});

describe("run: outside a repository nothing changes", () => {
  it("spawns exactly the known commands in the known order", async () => {
    const h = await harness();
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(0);
    const quietly = (
      command: string,
      args: string[],
      cwd: string,
    ): SpawnCall => ({ command, args, cwd, stdio: "pipe" });
    expect(h.calls).toEqual([
      quietly("docker", ["info"], h.cwd),
      quietly(
        NODE,
        [
          GATO,
          "create",
          h.projectDir,
          "--yes",
          "--no-install",
          "--no-git",
          "--modules=",
          "--locales=en",
          "--default-locale=en",
          "--title=My App",
          "--name=my-app",
          `--source=${h.kitDir}`,
        ],
        h.cwd,
      ),
      quietly("docker", ["info"], h.projectDir),
      quietly("docker", ["compose", "up", "-d", "--wait"], h.projectDir),
      quietly("git", ["init", "-q"], h.projectDir),
      quietly("npm", ["install"], h.projectDir),
      quietly(
        "npx",
        ["prisma", "migrate", "dev", "--name", "init"],
        h.projectDir,
      ),
      quietly("git", ["add", "-A"], h.projectDir),
      quietly(
        "git",
        [
          "commit",
          "-q",
          "--no-verify",
          "-m",
          "chore: initial commit from GatoJS v0.9.0",
        ],
        h.projectDir,
      ),
    ]);
  });

  it("creates a repository with one commit, also on a GatoJS that knows subfolders", async () => {
    const h = await harness({ realGit: true, gatoVersion: SUPPORTED_VERSION });
    await expect(
      run(["my-app", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(steps(h)).toEqual([
      GATO_CREATE,
      GIT_INIT,
      NPM_INSTALL,
      GIT_ADD,
      "git commit -q --no-verify -m chore: initial commit from GatoJS v0.161.0",
    ]);
    expect(await subjectsOf(h.projectDir)).toEqual([
      "chore: initial commit from GatoJS v0.161.0",
    ]);
  });
});

describe("run: a repository that does not count", () => {
  async function expectOwnRepository(h: RepositoryHarness): Promise<void> {
    expect(createArguments(h)).toContain("--name=frontend");
    expect(withoutGit(h)).toEqual([GATO_CREATE, NPM_INSTALL]);
    expect(gitWrites(h)).toEqual([
      GIT_INIT,
      GIT_ADD,
      "git commit -q --no-verify -m chore: initial commit from GatoJS v0.161.0",
    ]);
    expect(await subjectsOf(h.projectDir)).toEqual([
      "chore: initial commit from GatoJS v0.161.0",
    ]);
    expect(await subjectsOf(h.repo)).toEqual(["existing commit"]);
    expect(output(h)).not.toContain(AGENT_SESSIONS);
  }

  it("the home folder as a repository leaves the project its own repository", async () => {
    const h = await repositoryHarness();
    h.deps.homeDir = h.repo;
    await expect(create(h)).resolves.toBe(0);
    await expectOwnRepository(h);
  });

  it("a repository that ignores the target leaves the project its own repository", async () => {
    const h = await repositoryHarness({
      files: { ".gitignore": "frontend/\n" },
    });
    await expect(create(h)).resolves.toBe(0);
    await expectOwnRepository(h);
  });

  it("a missing git does not stop the run", async () => {
    const h = await repositoryHarness({ rejects: ["git "] });
    await expect(create(h)).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=frontend");
    expect(steps(h)).toContain(GIT_INIT);
    expect(steps(h)).not.toContain(SUBFOLDER);
  });

  it("--no-git runs no git and no gato subfolder and takes the folder's name", async () => {
    const h = await repositoryHarness();
    await expect(create(h, "--no-git")).resolves.toBe(0);
    expect(steps(h)).toEqual([GATO_CREATE, NPM_INSTALL]);
    expect(createArguments(h)).toContain("--name=frontend");
    expect(await projectEnv(h)).toContain(
      "COMPOSE_PROJECT_NAME=frontend-abc9ad",
    );
    expect(await subjectsOf(h.repo)).toEqual(["existing commit"]);
    expect(nextStepsOf(h).join("\n")).not.toContain("repository");
    expect(output(h)).not.toContain(AGENT_SESSIONS);
  });

  it("--no-git keeps the rule for the folder's name", async () => {
    const h = await repositoryHarness({ target: "Frontend" });
    await expect(create(h, "--no-git")).resolves.toBe(1);
    expect(h.errors).toEqual([
      'Project name "Frontend": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters\nTry: frontend',
    ]);
    expect(h.calls).toEqual([]);
  });
});

describe("run: gato subfolder on an older GatoJS or failing", () => {
  it.each([
    [
      "0.160.1",
      "GatoJS 0.160.1 cannot run its workflows from a subfolder. Update to 0.161.0 or newer, then run npx gato subfolder.",
    ],
    [
      "0.99.9",
      "GatoJS 0.99.9 cannot run its workflows from a subfolder. Update to 0.161.0 or newer, then run npx gato subfolder.",
    ],
  ])(
    "GatoJS %s skips gato subfolder with a warning and exit code 0",
    async (gatoVersion, warning) => {
      const h = await repositoryHarness({ gatoVersion });
      const warnings = recordWarnings(h);
      await expect(create(h)).resolves.toBe(0);
      expect(withoutGit(h)).toEqual([GATO_CREATE, NPM_PREFIX, NPM_INSTALL]);
      expect(gitWrites(h)).toEqual([]);
      expect(warnings).toEqual([warning]);
      expect(nextStepsOf(h)).toContain(
        `The project is in frontend/ of the repository at ${h.repo}. Review and commit it there.`,
      );
      expect(nextStepsOf(h).join("\n")).not.toContain("gato subfolder");
      expect(nextStepsOf(h).join("\n")).not.toContain(AGENT_SESSIONS);
    },
  );

  it.each(["0.161.0", "0.161.1", "0.162.0", "1.0.0"])(
    "GatoJS %s runs gato subfolder without a warning",
    async (gatoVersion) => {
      const h = await repositoryHarness({ gatoVersion });
      const warnings = recordWarnings(h);
      await expect(create(h)).resolves.toBe(0);
      expect(withoutGit(h)).toEqual([
        GATO_CREATE,
        NPM_PREFIX,
        NPM_INSTALL,
        SUBFOLDER,
      ]);
      expect(warnings).toEqual([]);
      expect(nextStepsOf(h).join("\n")).toContain(AGENT_SESSIONS);
    },
  );

  it("a failure warns, adds npx gato subfolder to the next steps and keeps exit code 0", async () => {
    const h = await repositoryHarness({
      results: { [SUBFOLDER]: { code: 1, stderr: "boom" } },
    });
    const warnings = recordWarnings(h);
    await expect(create(h)).resolves.toBe(0);
    expect(warnings).toEqual([
      "gato subfolder failed (boom); run npx gato subfolder in the project.",
    ]);
    expect(h.errors).toEqual([]);
    expect(nextStepsOf(h)).toContain(
      `The project is in frontend/ of the repository at ${h.repo}. Review and commit it there.`,
    );
    expect(nextStepsOf(h)).toContain("npx gato subfolder");
    expect(nextStepsOf(h).join("\n")).not.toContain(AGENT_SESSIONS);
    expect(gitWrites(h)).toEqual([]);
  });

  it("a failure without output names the exit code", async () => {
    const h = await repositoryHarness({
      results: { [SUBFOLDER]: { code: 3 } },
    });
    const warnings = recordWarnings(h);
    await expect(create(h)).resolves.toBe(0);
    expect(warnings).toEqual([
      "gato subfolder failed (exit 3); run npx gato subfolder in the project.",
    ]);
  });

  it("a gato that cannot start warns the same way", async () => {
    const h = await repositoryHarness({ rejects: [SUBFOLDER] });
    const warnings = recordWarnings(h);
    await expect(create(h)).resolves.toBe(0);
    expect(warnings).toEqual([
      "gato subfolder failed (spawn /usr/local/bin/node ENOENT); run npx gato subfolder in the project.",
    ]);
    expect(nextStepsOf(h)).toContain("npx gato subfolder");
  });
});

const HOOKS_RUN = "The git hooks of the project now run for every commit";

describe("run: what gato subfolder reports", () => {
  it("passes on the Skipped and Git hooks lines as warnings, in order, and shows no other line", async () => {
    const h = await repositoryHarness({
      results: {
        [SUBFOLDER]: {
          stdout: [
            'Recorded repositoryPath "frontend" in .gato/state.json.',
            "Skipped .github/workflows/gato-ci.yml: not written by GatoJS",
            "Wrote .github/workflows/gato-e2e.yml",
            "Skipped .github/workflows/gato-mutation.yml: not written by GatoJS",
            '{ "hooks": "PreToolUse" }',
            "Git hooks are not installed in the repository: run npm run prepare in frontend/.",
            "",
          ].join("\n"),
        },
      },
    });
    const warnings = recordWarnings(h);
    await expect(create(h)).resolves.toBe(0);
    expect(warnings).toEqual([
      "Skipped .github/workflows/gato-ci.yml: not written by GatoJS",
      "Skipped .github/workflows/gato-mutation.yml: not written by GatoJS",
      "Git hooks are not installed in the repository: run npm run prepare in frontend/.",
    ]);
    expect(output(h)).not.toContain("Recorded repositoryPath");
    expect(output(h)).not.toContain("Wrote .github");
    expect(output(h)).not.toContain("PreToolUse");
  });

  it("a line that only contains Skipped and Git hooks is not a warning", async () => {
    const h = await repositoryHarness({
      results: {
        [SUBFOLDER]: { stdout: "Note: Skipped and Git hooks in the middle\n" },
      },
    });
    const warnings = recordWarnings(h);
    await expect(create(h)).resolves.toBe(0);
    expect(warnings).toEqual([]);
  });

  it("skipped workflows alone do not hide that the hooks run for the repository", async () => {
    const h = await repositoryHarness({
      results: {
        [SUBFOLDER]: {
          stdout:
            "Skipped .github/workflows/gato-ci.yml: not written by GatoJS\n",
        },
      },
    });
    await expect(create(h)).resolves.toBe(0);
    expect(nextStepsOf(h)).toContain(
      `The git hooks of the project now run for every commit in ${h.repo}. To turn them off: git config --unset core.hooksPath.`,
    );
  });

  it("an installed project says after the agent sessions that its hooks run for the repository", async () => {
    const h = await repositoryHarness({
      results: {
        [SUBFOLDER]: { stdout: "Wrote .github/workflows/gato-ci.yml\n" },
      },
    });
    await expect(create(h)).resolves.toBe(0);
    const next = nextStepsOf(h);
    const hooks = next.indexOf(
      `The git hooks of the project now run for every commit in ${h.repo}. To turn them off: git config --unset core.hooksPath.`,
    );
    const agents = next.findIndex((step) => step.startsWith(AGENT_SESSIONS));
    expect(agents).toBeGreaterThan(-1);
    expect(hooks).toBeGreaterThan(agents);
  });

  it.each<[string, HarnessOptions, string[], number]>([
    ["--skip-install", {}, ["--skip-install"], 0],
    [
      "a failed npm install",
      { results: { [NPM_INSTALL]: { code: 1, stderr: "npm error" } } },
      [],
      1,
    ],
    [
      "hooks of another project",
      {
        results: {
          [SUBFOLDER]: {
            stdout:
              'Git hooks of frontend/ do not run: core.hooksPath of the repository is ".githooks". One repository runs the git hooks of one project.\n',
          },
        },
      },
      [],
      0,
    ],
    [
      "a failed gato subfolder",
      { results: { [SUBFOLDER]: { code: 1, stderr: "boom" } } },
      [],
      0,
    ],
    ["GatoJS 0.160.1", { gatoVersion: "0.160.1" }, [], 0],
  ])(
    "%s says nothing about running hooks",
    async (_name, options, flags, code) => {
      const h = await repositoryHarness(options);
      await expect(create(h, ...flags)).resolves.toBe(code);
      expect(nextStepsOf(h).join("\n")).not.toContain(HOOKS_RUN);
    },
  );
});

describe("run: files of the project ignored by the repository", () => {
  const AUDIT = "src/shared/lib/audit.ts";

  function ruleQueries(h: Harness): SpawnCall[] {
    return h.calls.filter(
      (call) =>
        call.command === "git" &&
        call.args.includes("check-ignore") &&
        call.args.includes("-v"),
    );
  }

  it("names them right before the review and asks git before the install, in the root", async () => {
    const h = await repositoryHarness({
      files: { ".gitignore": "lib/\n" },
      projectFiles: {
        "src/shared/lib/utils.ts": "",
        [AUDIT]: "",
        "src/app/page.tsx": "",
      },
    });
    await expect(create(h)).resolves.toBe(0);
    const next = nextStepsOf(h);
    const review = next.findIndex((step) =>
      step.startsWith("The project is in frontend/"),
    );
    expect(review).toBeGreaterThan(-1);
    expect(next[review - 1]).toBe(
      "2 files of the project are ignored by git, for example frontend/src/shared/lib/audit.ts (.gitignore:1: lib/). Change that rule before you commit, or the project is incomplete for everybody else.",
    );
    const queries = ruleQueries(h);
    expect(queries).toHaveLength(1);
    expect(await realpath(queries[0]?.cwd ?? "")).toBe(h.repo);
    const query = h.calls.indexOf(queries[0] as SpawnCall);
    expect(query).toBeGreaterThan(h.calls.indexOf(callNamed(h, GATO_CREATE)));
    expect(query).toBeLessThan(h.calls.indexOf(callNamed(h, NPM_INSTALL)));
  });

  it("a rule of the project itself gives no line", async () => {
    const h = await repositoryHarness({
      projectFiles: { ".gitignore": ".env\nlib/\n", [AUDIT]: "" },
    });
    await expect(create(h)).resolves.toBe(0);
    expect(ruleQueries(h)).toHaveLength(1);
    expect(nextStepsOf(h).join("\n")).not.toContain("ignored by git");
  });

  it("a failing git gives no line and does not stop the run", async () => {
    const h = await repositoryHarness({
      files: { ".gitignore": "lib/\n" },
      projectFiles: { [AUDIT]: "" },
    });
    const spawn = h.deps.spawn;
    h.deps.spawn = async (command, args, options) => {
      const result = await spawn(command, args, options);
      return args.includes("check-ignore") && args.includes("-v")
        ? { ...result, code: 128 }
        : result;
    };
    await expect(create(h)).resolves.toBe(0);
    expect(ruleQueries(h)).toHaveLength(1);
    expect(nextStepsOf(h).join("\n")).not.toContain("ignored by git");
    expect(steps(h)).toContain(SUBFOLDER);
  });
});

async function hooksPathOf(dir: string): Promise<string> {
  const result = await isolatedGit(
    ["config", "--local", "core.hooksPath"],
    dir,
  );
  return result.stdout.trim();
}

function interruptInstall(h: RepositoryHarness, hooksPath: string): void {
  const task = h.deps.ui.task;
  h.deps.ui = {
    ...h.deps.ui,
    task: async (taskLabel, work) => {
      const result = await task(taskLabel, work);
      if (taskLabel === INSTALL_TASK) {
        await gitOutput(["config", "core.hooksPath", hooksPath], h.repo);
        throw new InterruptedError();
      }
      return result;
    },
  };
}

describe("run: Ctrl+C inside a repository", () => {
  it("removes the project's core.hooksPath together with the folder", async () => {
    const h = await repositoryHarness();
    interruptInstall(h, PROJECT_HOOKS);
    await expect(create(h)).resolves.toBe(130);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(callNamed(h, UNSET_HOOKS).cwd).toBe(h.repo);
    expect(await hooksPathOf(h.repo)).toBe("");
    expect(h.errors).toEqual(["Stopped. Removed the partly created frontend."]);
  });

  it.each([
    ".githooks",
    ".husky/_",
    "backend/.husky/_",
    "frontend/.husky",
    "/x/frontend/.husky/_",
  ])("never unsets core.hooksPath %s", async (hooksPath) => {
    const h = await repositoryHarness();
    interruptInstall(h, hooksPath);
    await expect(create(h)).resolves.toBe(130);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(steps(h).filter((name) => name.includes("unset"))).toEqual([]);
    expect(await hooksPathOf(h.repo)).toBe(hooksPath);
  });

  it("reads core.hooksPath in the root after gato create and before npm install", async () => {
    const h = await repositoryHarness();
    interruptInstall(h, PROJECT_HOOKS);
    await expect(create(h)).resolves.toBe(130);
    const read = steps(h).indexOf(READ_HOOKS);
    expect(read).toBeGreaterThan(steps(h).indexOf(GATO_CREATE));
    expect(read).toBeLessThan(steps(h).indexOf(NPM_INSTALL));
    expect(callNamed(h, READ_HOOKS).cwd).toBe(h.repo);
  });

  it.each([PROJECT_HOOKS, ".githooks"])(
    "keeps the hooks when core.hooksPath was already %s before npm install",
    async (before) => {
      const h = await repositoryHarness();
      await gitOutput(["config", "core.hooksPath", before], h.repo);
      interruptInstall(h, PROJECT_HOOKS);
      await expect(create(h)).resolves.toBe(130);
      expect(existsSync(h.projectDir)).toBe(false);
      expect(steps(h).filter((name) => name.includes("unset"))).toEqual([]);
      expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
      expect(h.errors).toEqual([
        "Stopped. Removed the partly created frontend.",
      ]);
    },
  );

  it.each([2, 128, 127])(
    "a failing read of core.hooksPath before npm install never unsets it (exit code %i)",
    async (code) => {
      const h = await repositoryHarness();
      const spawn = h.deps.spawn;
      let reads = 0;
      h.deps.spawn = async (command, args, options) => {
        const result = await spawn(command, args, options);
        if ([command, ...args].join(" ") !== READ_HOOKS) {
          return result;
        }
        reads += 1;
        return reads === 1 ? { ...result, code, stdout: "" } : result;
      };
      interruptInstall(h, PROJECT_HOOKS);
      await expect(create(h)).resolves.toBe(130);
      expect(steps(h)).toContain(READ_HOOKS);
      expect(existsSync(h.projectDir)).toBe(false);
      expect(steps(h).filter((name) => name.includes("unset"))).toEqual([]);
      expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
    },
  );

  it("keeps a core.hooksPath that another checkout set during the run, before npm install", async () => {
    const h = await repositoryHarness();
    const spawn = h.deps.spawn;
    h.deps.spawn = async (command, args, options) => {
      const result = await spawn(command, args, options);
      if (command === "npm" && args[0] === "prefix") {
        await gitOutput(["config", "core.hooksPath", PROJECT_HOOKS], h.repo);
      }
      return result;
    };
    interruptAt(h, INSTALL_TASK);
    await expect(create(h)).resolves.toBe(130);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(steps(h).filter((name) => name.includes("unset"))).toEqual([]);
    expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
  });

  it.each<[string, string, string[]]>([
    ["the assembly", ASSEMBLE_TASK, []],
    ["the lockfile of --skip-install", LOCKFILE_TASK, ["--skip-install"]],
  ])(
    "during %s, without npm install, never unsets core.hooksPath",
    async (_name, taskLabel, flags) => {
      const h = await repositoryHarness();
      await gitOutput(["config", "core.hooksPath", PROJECT_HOOKS], h.repo);
      interruptAt(h, taskLabel);
      await expect(create(h, ...flags)).resolves.toBe(130);
      expect(existsSync(h.projectDir)).toBe(false);
      expect(steps(h)).not.toContain(NPM_INSTALL);
      expect(steps(h).filter((name) => name.includes("unset"))).toEqual([]);
      expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
    },
  );

  it("a step after npm install removes the hooks that npm install set", async () => {
    const h = await repositoryHarness();
    const spawn = h.deps.spawn;
    h.deps.spawn = async (command, args, options) => {
      const result = await spawn(command, args, options);
      if (command === "npm" && args[0] === "install") {
        await gitOutput(["config", "core.hooksPath", PROJECT_HOOKS], h.repo);
      }
      return result;
    };
    interruptAt(h, MIGRATE_TASK);
    await expect(
      run(
        [
          "frontend",
          "--source",
          h.kitDir,
          "--yes",
          "--database",
          "own",
          "--database-url",
          "postgresql://localhost:5432/app",
        ],
        h.deps,
      ),
    ).resolves.toBe(130);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(await hooksPathOf(h.repo)).toBe("");
  });

  it("a repository that does not count gets no git config call", async () => {
    const h = await repositoryHarness();
    h.deps.homeDir = h.repo;
    interruptInstall(h, PROJECT_HOOKS);
    await expect(create(h)).resolves.toBe(130);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(steps(h).filter((name) => name.startsWith("git config"))).toEqual(
      [],
    );
    expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
  });

  it("a folder that cannot be removed keeps its hooks", async () => {
    const h = await repositoryHarness();
    h.deps.removeDir = async () => {
      throw new Error("EBUSY: resource busy or locked");
    };
    interruptInstall(h, PROJECT_HOOKS);
    await expect(create(h)).resolves.toBe(130);
    expect(h.errors).toEqual([
      "Stopped. The partly created project is in frontend; delete it before running create-gato-app again.",
    ]);
    expect(existsSync(h.projectDir)).toBe(true);
    expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
  });

  it("without core.hooksPath unsets nothing", async () => {
    const h = await repositoryHarness();
    interruptAt(h, INSTALL_TASK);
    await expect(create(h)).resolves.toBe(130);
    expect(steps(h).filter((name) => name.includes("unset"))).toEqual([]);
  });

  it("a folder that existed before the run stays with its hooks", async () => {
    const h = await repositoryHarness();
    await mkdir(h.projectDir);
    interruptInstall(h, PROJECT_HOOKS);
    await expect(create(h)).resolves.toBe(130);
    expect(existsSync(h.projectDir)).toBe(true);
    expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
  });

  it("a folder kept because of Docker stays with its hooks", async () => {
    const h = await repositoryHarness();
    interruptInstall(h, PROJECT_HOOKS);
    await expect(
      run(["frontend", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(130);
    expect(existsSync(h.projectDir)).toBe(true);
    expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
  });

  it("with --no-git runs no git, also when the hooks are installed", async () => {
    const h = await repositoryHarness();
    interruptInstall(h, PROJECT_HOOKS);
    await expect(create(h, "--no-git")).resolves.toBe(130);
    expect(steps(h)).toEqual([GATO_CREATE, NPM_INSTALL]);
    expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
  });

  it.each<[string, string[], string]>([
    [
      "without Docker",
      ["--skip-docker"],
      "Stopped. The project in frontend is complete, but it may not be connected to its repository. Run npx gato subfolder there.",
    ],
    [
      "with Docker",
      [],
      "Stopped. The project in frontend is complete, but it may not be connected to its repository. Run npx gato subfolder there. Its Docker services may be running: stop them with docker compose down -v in that directory.",
    ],
  ])(
    "during gato subfolder %s keeps the finished project and its hooks and says how to connect it",
    async (_name, flags, message) => {
      const h = await repositoryHarness();
      const task = h.deps.ui.task;
      h.deps.ui = {
        ...h.deps.ui,
        task: async (taskLabel, work) => {
          const result = await task(taskLabel, work);
          if (steps(h).includes(SUBFOLDER)) {
            await gitOutput(
              ["config", "core.hooksPath", PROJECT_HOOKS],
              h.repo,
            );
            throw new InterruptedError();
          }
          return result;
        },
      };
      await expect(
        run(["frontend", "--source", h.kitDir, "--yes", ...flags], h.deps),
      ).resolves.toBe(130);
      expect(h.errors).toEqual([message]);
      expect(h.removed).toEqual([]);
      expect(existsSync(join(h.projectDir, ".env"))).toBe(true);
      expect(await hooksPathOf(h.repo)).toBe(PROJECT_HOOKS);
    },
  );
});

function answerNpmPrefix(h: Harness, prefix: string): void {
  const spawn = h.deps.spawn;
  h.deps.spawn = async (command, args, options) => {
    const result = await spawn(command, args, options);
    return command === "npm" && args[0] === "prefix"
      ? { ...result, stdout: `${prefix}\n` }
      : result;
  };
}

describe("run: an npm workspace around the project", () => {
  it("stops before anything runs in the project and leaves the repository as it was", async () => {
    const h = await repositoryHarness({ target: "apps/web" });
    answerNpmPrefix(h, h.repo);
    await expect(
      run(["apps/web", "--source", h.kitDir, "--yes"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      `npm treats apps/web as a workspace of ${h.repo}, and a GatoJS project needs its own package-lock.json. Add "!apps/web" to workspaces in ${h.repo}/package.json, then run create-gato-app again.`,
    ]);
    expect(withoutGit(h)).toEqual([DOCKER_INFO, GATO_CREATE, NPM_PREFIX]);
    expect(callNamed(h, NPM_PREFIX)).toEqual({
      command: "npm",
      args: ["prefix"],
      cwd: h.projectDir,
      stdio: "pipe",
    });
    expect(gitWrites(h)).toEqual([]);
    expect(h.removed).toEqual([h.projectDir]);
    expect(existsSync(h.projectDir)).toBe(false);
    expect(h.notes).toEqual([]);
    expect(await gitOutput(["status", "--porcelain"], h.repo)).toBe("");
    expect(await subjectsOf(h.repo)).toEqual(["existing commit"]);
    expect(await hooksPathOf(h.repo)).toBe("");
  });

  it("--skip-install stops before the lockfile too", async () => {
    const h = await repositoryHarness({ target: "apps/web" });
    answerNpmPrefix(h, h.repo);
    await expect(create(h, "--skip-install")).resolves.toBe(1);
    expect(h.errors).toEqual([
      `npm treats apps/web as a workspace of ${h.repo}, and a GatoJS project needs its own package-lock.json. Add "!apps/web" to workspaces in ${h.repo}/package.json, then run create-gato-app again.`,
    ]);
    expect(withoutGit(h)).toEqual([GATO_CREATE, NPM_PREFIX]);
  });

  it("names the path from the npm folder, not from the repository", async () => {
    const h = await repositoryHarness({ target: "js/apps/web" });
    answerNpmPrefix(h, join(h.repo, "js"));
    await expect(create(h)).resolves.toBe(1);
    expect(h.errors).toEqual([
      `npm treats apps/web as a workspace of ${h.repo}/js, and a GatoJS project needs its own package-lock.json. Add "!apps/web" to workspaces in ${h.repo}/js/package.json, then run create-gato-app again.`,
    ]);
  });

  it("empties a folder that existed before the run and keeps the folder itself", async () => {
    const h = await repositoryHarness({
      target: "apps/web",
      projectFiles: { "src/app/page.tsx": "", ".husky/pre-commit": "" },
    });
    await mkdir(h.projectDir, { recursive: true });
    await chmod(h.projectDir, 0o750);
    answerNpmPrefix(h, h.repo);
    await expect(create(h)).resolves.toBe(1);
    expect(h.errors).toEqual([
      `npm treats apps/web as a workspace of ${h.repo}, and a GatoJS project needs its own package-lock.json. Add "!apps/web" to workspaces in ${h.repo}/package.json, then run create-gato-app again.`,
    ]);
    expect(existsSync(h.projectDir)).toBe(true);
    expect(await readdir(h.projectDir)).toEqual([]);
    expect((await stat(h.projectDir)).mode & 0o777).toBe(0o750);
  });

  it("the next run into the same folder is not refused", async () => {
    const h = await repositoryHarness({ target: "apps/web" });
    await mkdir(h.projectDir, { recursive: true });
    const spawn = h.deps.spawn;
    answerNpmPrefix(h, h.repo);
    await expect(create(h)).resolves.toBe(1);
    h.deps.spawn = spawn;
    h.errors.length = 0;
    await expect(create(h)).resolves.toBe(0);
    expect(h.errors).toEqual([]);
    expect(existsSync(join(h.projectDir, ".env"))).toBe(true);
  });

  it("through a symlink the same folder is not a workspace", async () => {
    const h = await repositoryHarness();
    const link = join(h.root, "link");
    await symlink(h.repo, link);
    h.deps.cwd = link;
    answerNpmPrefix(h, join(h.repo, "frontend"));
    await expect(create(h)).resolves.toBe(0);
    expect(withoutGit(h)).toEqual([
      GATO_CREATE,
      NPM_PREFIX,
      NPM_INSTALL,
      SUBFOLDER,
    ]);
  });

  it("npm naming the same folder through a symlink is not a workspace", async () => {
    const h = await repositoryHarness();
    const link = join(h.root, "link");
    await symlink(h.repo, link);
    answerNpmPrefix(h, join(link, "frontend"));
    await expect(create(h)).resolves.toBe(0);
    expect(h.errors).toEqual([]);
    expect(steps(h)).toContain(SUBFOLDER);
  });

  it("through a symlink a workspace is named by its path from the npm folder", async () => {
    const h = await repositoryHarness({ target: "apps/web" });
    const link = join(h.root, "link");
    await symlink(h.repo, link);
    h.deps.cwd = link;
    answerNpmPrefix(h, h.repo);
    await expect(create(h)).resolves.toBe(1);
    expect(h.errors).toEqual([
      `npm treats apps/web as a workspace of ${h.repo}, and a GatoJS project needs its own package-lock.json. Add "!apps/web" to workspaces in ${h.repo}/package.json, then run create-gato-app again.`,
    ]);
  });

  it.each<[string, HarnessOptions]>([
    [
      "failing",
      { results: { [NPM_PREFIX]: { code: 1, stderr: "npm error" } } },
    ],
    [
      "failing with a printed folder",
      { results: { [NPM_PREFIX]: { code: 1, stdout: "/somewhere\n" } } },
    ],
    [
      "printing an empty line",
      { results: { [NPM_PREFIX]: { code: 0, stdout: "\n" } } },
    ],
    ["that cannot start", { rejects: [NPM_PREFIX] }],
  ])("npm prefix %s lets the run go on", async (_name, options) => {
    const h = await repositoryHarness(options);
    await expect(create(h)).resolves.toBe(0);
    expect(withoutGit(h)).toEqual([
      GATO_CREATE,
      NPM_PREFIX,
      NPM_INSTALL,
      SUBFOLDER,
    ]);
    expect(h.errors).toEqual([]);
    expect(h.removed).toEqual([]);
    expect(existsSync(join(h.projectDir, ".env"))).toBe(true);
  });
});

describe("run: inside a linked worktree", () => {
  it("takes the name of the main checkout", async () => {
    const h = await harness({ realGit: true, gatoVersion: SUPPORTED_VERSION });
    const worktree = join(h.root, "acme-feature");
    await createRepository(join(h.root, "acme"));
    await gitOutput(["worktree", "add", "-q", worktree], join(h.root, "acme"));
    h.projectDir = join(worktree, "frontend");
    await expect(
      run(
        [h.projectDir, "--source", h.kitDir, "--yes", "--skip-docker"],
        h.deps,
      ),
    ).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=acme");
    expect(nextStepsOf(h)).toContain(
      `The project is in frontend/ of the repository at ${await realpath(worktree)}. Review and commit it there.`,
    );
  });
});

const ORIGIN = "https://example.com/acme/my-app.git";
const GITHUB_FILES = {
  "README.md": "# the user's readme\n",
  LICENSE: "the user's license\n",
  ".gitignore": "private/\n",
};
const ASSEMBLED_FILES = {
  "README.md": "# the project's readme\n",
  ".gitignore": ".env\nnode_modules/\n",
  "node_modules/left-pad/index.js": "module.exports = 1;\n",
  "src/app/page.tsx": "export default null;\n",
};

function notEmpty(dir: string, names: string): string {
  return `Directory ${dir} exists and is not empty (${names}); choose another name or empty it.`;
}

function unreadableGit(dir: string): string {
  return `Git cannot read ${join(dir, ".git")} (git status there says why); repair it or choose another name.`;
}

async function clonedHarness(
  files: Record<string, string>,
  options: HarnessOptions = {},
): Promise<Harness> {
  const h = await harness({
    realGit: true,
    projectFiles: ASSEMBLED_FILES,
    ...options,
  });
  if (options.cwdName !== undefined) {
    h.projectDir = h.cwd;
  }
  await createClone(h.projectDir, ORIGIN, files);
  return h;
}

function createInClone(h: Harness, ...flags: string[]): Promise<number> {
  return run(
    ["my-app", "--source", h.kitDir, "--yes", "--skip-docker", ...flags],
    h.deps,
  );
}

async function namesIn(dir: string): Promise<string[]> {
  return (await readdir(dir)).sort();
}

async function expectSameRemoteAndBranch(dir: string): Promise<void> {
  expect(await gitOutput(["remote", "get-url", "origin"], dir)).toBe(ORIGIN);
  expect(await gitOutput(["symbolic-ref", "--short", "HEAD"], dir)).toBe(
    "trunk",
  );
}

async function expectUntouchedClone(h: Harness): Promise<void> {
  expect(await namesIn(h.projectDir)).toEqual([
    ".git",
    ".gitignore",
    "LICENSE",
    "README.md",
  ]);
  expect(await readFile(join(h.projectDir, "README.md"), "utf8")).toBe(
    "# the user's readme\n",
  );
  expect(await readFile(join(h.projectDir, "LICENSE"), "utf8")).toBe(
    "the user's license\n",
  );
  expect(await readFile(join(h.projectDir, ".gitignore"), "utf8")).toBe(
    "private/\n",
  );
  expect(
    await gitOutput(["status", "--porcelain", "--ignored"], h.projectDir),
  ).toBe("");
  expect(await subjectsOf(h.projectDir)).toEqual(["Initial commit"]);
  await expectSameRemoteAndBranch(h.projectDir);
}

function isolateGitOfThisProcess(): void {
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("GIT_CONFIG_SYSTEM", "/dev/null");
  vi.stubEnv("GIT_DIR", undefined);
  vi.stubEnv("GIT_WORK_TREE", undefined);
  vi.stubEnv("GIT_INDEX_FILE", undefined);
}

describe("run: in a freshly cloned repository", () => {
  beforeEach(isolateGitOfThisProcess);
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("without commits gets one commit and keeps its remote and branch", async () => {
    const h = await clonedHarness({});
    await expect(createInClone(h)).resolves.toBe(0);
    expect(await subjectsOf(h.projectDir)).toEqual([
      "chore: initial commit from GatoJS v0.9.0",
    ]);
    await expectSameRemoteAndBranch(h.projectDir);
    expect(gitWrites(h)).toEqual([GIT_ADD, COMMIT]);
    expect(steps(h).filter((name) => name.includes("push"))).toEqual([]);
    expect(withoutGit(h)).toEqual([GATO_CREATE, NPM_INSTALL]);
    expect(output(h)).not.toContain("README.md");
    expect(output(h)).not.toContain("Replaced with");
  });

  it("with the three files of GitHub gets a second commit, keeps LICENSE and names what it replaced", async () => {
    const h = await clonedHarness(GITHUB_FILES);
    await expect(createInClone(h)).resolves.toBe(0);
    expect(await subjectsOf(h.projectDir)).toEqual([
      "chore: initial commit from GatoJS v0.9.0",
      "Initial commit",
    ]);
    await expectSameRemoteAndBranch(h.projectDir);
    expect(gitWrites(h)).toEqual([GIT_ADD, COMMIT]);
    expect(await gitOutput(["show", "HEAD:README.md"], h.projectDir)).toBe(
      "# the project's readme",
    );
    expect(await gitOutput(["show", "HEAD:.gitignore"], h.projectDir)).toBe(
      ".env\nnode_modules/",
    );
    expect(await gitOutput(["show", "HEAD:LICENSE"], h.projectDir)).toBe(
      "the user's license",
    );
    expect(await gitOutput(["show", "HEAD~1:README.md"], h.projectDir)).toBe(
      "# the user's readme",
    );
    expect(output(h)).toContain("README.md, .gitignore");
    expect(output(h)).not.toContain("LICENSE");
  });

  it("names only README.md when the repository had no .gitignore", async () => {
    const h = await clonedHarness({ "README.md": "# the user's readme\n" });
    await expect(createInClone(h)).resolves.toBe(0);
    expect(output(h)).toContain("README.md");
    expect(output(h)).not.toContain(".gitignore");
  });

  it("with only LICENSE names no replaced file", async () => {
    const h = await clonedHarness({ LICENSE: "the user's license\n" });
    await expect(createInClone(h)).resolves.toBe(0);
    expect(output(h)).not.toContain("LICENSE");
    expect(output(h)).not.toContain("README.md");
    expect(await gitOutput(["show", "HEAD:LICENSE"], h.projectDir)).toBe(
      "the user's license",
    );
  });

  it("the target . takes the name of the folder", async () => {
    const h = await clonedHarness(GITHUB_FILES, { cwdName: "acme-portal" });
    await expect(
      run([".", "--source", h.kitDir, "--yes", "--skip-docker"], h.deps),
    ).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=acme-portal");
    expect(await subjectsOf(h.projectDir)).toEqual([
      "chore: initial commit from GatoJS v0.9.0",
      "Initial commit",
    ]);
    await expectSameRemoteAndBranch(h.projectDir);
  });

  it.each([
    ["without commits", {}, [".env", ".git"]],
    ["with the files of GitHub", GITHUB_FILES, [".env", ".git", "LICENSE"]],
  ])(
    "--no-git accepts it %s and changes nothing in git",
    async (_name, files, present) => {
      const h = await clonedHarness(files);
      await expect(createInClone(h, "--no-git")).resolves.toBe(0);
      expect(gitWrites(h)).toEqual([]);
      expect(await namesIn(h.projectDir)).toEqual(
        expect.arrayContaining(present),
      );
      const log = await isolatedGit(["log", "--format=%s"], h.projectDir);
      expect(log.stdout).toBe(files === GITHUB_FILES ? "Initial commit\n" : "");
      expect(
        await gitOutput(["diff", "--cached", "--name-only"], h.projectDir),
      ).toBe("");
      await expectSameRemoteAndBranch(h.projectDir);
    },
  );

  it("a linked worktree is accepted, keeps its .git file and commits only on its own branch", async () => {
    const h = await harness({ realGit: true, projectFiles: ASSEMBLED_FILES });
    const main = join(h.root, "main-checkout");
    await createRepository(main);
    await gitOutput(
      ["worktree", "add", "-q", "-b", "feature", h.projectDir],
      main,
    );
    const gitFile = await readFile(join(h.projectDir, ".git"), "utf8");
    await expect(createInClone(h)).resolves.toBe(0);
    expect(await readFile(join(h.projectDir, ".git"), "utf8")).toBe(gitFile);
    expect(await subjectsOf(h.projectDir)).toEqual([
      "chore: initial commit from GatoJS v0.9.0",
      "existing commit",
    ]);
    expect(await subjectsOf(main)).toEqual(["existing commit"]);
    expect(gitWrites(h)).toEqual([GIT_ADD, COMMIT]);
  });

  it("a folder with its own .git inside another repository is its own repository", async () => {
    const h = await harness({
      realGit: true,
      projectFiles: ASSEMBLED_FILES,
      gatoVersion: SUPPORTED_VERSION,
      cwdName: "outer",
    });
    await createRepository(h.cwd);
    await createClone(h.projectDir, ORIGIN, GITHUB_FILES);
    await expect(createInClone(h)).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=my-app");
    expect(steps(h)).not.toContain(SUBFOLDER);
    expect(await subjectsOf(h.projectDir)).toEqual([
      "chore: initial commit from GatoJS v0.161.0",
      "Initial commit",
    ]);
    expect(await subjectsOf(h.cwd)).toEqual(["existing commit"]);
    expect(await gitOutput(["diff", "--cached", "--name-only"], h.cwd)).toBe(
      "",
    );
    await expectSameRemoteAndBranch(h.projectDir);
  });

  it("an existing empty folder without its own .git becomes a subfolder of the repository around it", async () => {
    const h = await harness({
      realGit: true,
      projectFiles: ASSEMBLED_FILES,
      gatoVersion: SUPPORTED_VERSION,
      cwdName: "outer",
    });
    await createRepository(h.cwd);
    await mkdir(h.projectDir);
    await expect(createInClone(h)).resolves.toBe(0);
    expect(createArguments(h)).toContain("--name=outer");
    expect(steps(h)).toContain(SUBFOLDER);
    expect(gitWrites(h)).toEqual([]);
    expect(await namesIn(h.projectDir)).toContain("README.md");
    expect(await namesIn(h.projectDir)).not.toContain(".git");
    expect(await subjectsOf(h.cwd)).toEqual(["existing commit"]);
  });
});

type Refusal = [
  name: string,
  committed: Record<string, string>,
  change: (dir: string) => Promise<unknown>,
  names: string,
];

const REFUSALS: Refusal[] = [
  [
    "a README.md with a change",
    GITHUB_FILES,
    (dir) => writeFile(join(dir, "README.md"), "my draft\n"),
    "README.md",
  ],
  [
    "a README.md with a staged change",
    GITHUB_FILES,
    async (dir) => {
      await writeFile(join(dir, "README.md"), "my draft\n");
      await gitOutput(["add", "README.md"], dir);
    },
    "README.md",
  ],
  [
    "a LICENSE with a change",
    GITHUB_FILES,
    (dir) => writeFile(join(dir, "LICENSE"), "my draft\n"),
    "LICENSE",
  ],
  [
    "a README.md with a change and a new LICENSE",
    { "README.md": "# the user's readme\n" },
    async (dir) => {
      await writeFile(join(dir, "README.md"), "my draft\n");
      await writeFile(join(dir, "LICENSE"), "my license\n");
    },
    "LICENSE, README.md",
  ],
  [
    "a README.md that was never committed",
    {},
    (dir) => writeFile(join(dir, "README.md"), "my draft\n"),
    "README.md",
  ],
  [
    "a README.md that git ignores",
    { ".gitignore": "README.md\n" },
    (dir) => writeFile(join(dir, "README.md"), "my draft\n"),
    "README.md",
  ],
  [
    "a new README.md in a repository that hides untracked files",
    { LICENSE: "the user's license\n" },
    async (dir) => {
      await writeFile(join(dir, "README.md"), "my draft\n");
      await gitOutput(["config", "status.showUntrackedFiles", "no"], dir);
    },
    "README.md",
  ],
  [
    "a committed index.html",
    { ...GITHUB_FILES, "index.html": "my draft\n" },
    async () => undefined,
    "index.html",
  ],
  [
    "an ignored folder of the user",
    GITHUB_FILES,
    async (dir) => {
      await mkdir(join(dir, "private"));
      await writeFile(join(dir, "private", "notes.txt"), "my draft\n");
    },
    "private",
  ],
  [
    "a clone whose three files are deleted",
    GITHUB_FILES,
    async (dir) => {
      await rm(join(dir, "README.md"));
      await rm(join(dir, "LICENSE"));
      await rm(join(dir, ".gitignore"));
    },
    ".gitignore, LICENSE, README.md",
  ],
  [
    "a clone whose README.md is deleted",
    GITHUB_FILES,
    (dir) => rm(join(dir, "README.md")),
    "README.md",
  ],
  [
    "a clone made with --no-checkout",
    GITHUB_FILES,
    async (dir) => {
      const upstream = `${dir}-upstream`;
      await rename(dir, upstream);
      await gitOutput(
        ["clone", "-q", "--no-checkout", upstream, dir],
        dirname(dir),
      );
      await gitOutput(["remote", "set-url", "origin", ORIGIN], dir);
    },
    ".gitignore, LICENSE, README.md",
  ],
  [
    "three other files",
    { "c.txt": "c", "a.txt": "a", "b.txt": "b" },
    async () => undefined,
    "a.txt, b.txt, c.txt",
  ],
  [
    "four other files",
    { "d.txt": "d", "c.txt": "c", "a.txt": "a", "b.txt": "b" },
    async () => undefined,
    "a.txt, b.txt, c.txt and 1 more",
  ],
  [
    "five other files",
    { "e.txt": "e", "d.txt": "d", "c.txt": "c", "a.txt": "a", "b.txt": "b" },
    async () => undefined,
    "a.txt, b.txt, c.txt and 2 more",
  ],
];

async function filesOutsideGit(dir: string): Promise<Record<string, string>> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !path.startsWith(join(dir, ".git", "/")));
  const contents = await Promise.all(
    paths.sort().map(async (path) => [path, await readFile(path, "utf8")]),
  );
  return Object.fromEntries(contents) as Record<string, string>;
}

describe("run: a repository with more than the files of GitHub", () => {
  beforeEach(isolateGitOfThisProcess);
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(REFUSALS)(
    "refuses %s, names it and writes nothing",
    async (_name, committed, change, names) => {
      const h = await clonedHarness(committed);
      await change(h.projectDir);
      const before = await filesOutsideGit(h.projectDir);
      await expect(createInClone(h)).resolves.toBe(1);
      expect(h.errors).toEqual([notEmpty(h.projectDir, names)]);
      expect(withoutGit(h)).toEqual([]);
      expect(gitWrites(h)).toEqual([]);
      expect(await filesOutsideGit(h.projectDir)).toEqual(before);
      await expectSameRemoteAndBranch(h.projectDir);
    },
  );

  it.each(REFUSALS)(
    "the question about the folder follows the same rule for %s",
    async (_name, committed, change, names) => {
      const h = await clonedHarness(committed);
      await change(h.projectDir);
      const before = await filesOutsideGit(h.projectDir);
      const problems: string[] = [];
      const answer = (input: PromptInput) => {
        const problem = input.validate?.("my-app");
        if (problem === undefined) {
          return "my-app";
        }
        problems.push(problem);
        throw new CancelledError();
      };
      usePrompter(
        h,
        wizardRules(h, [
          { method: "text", message: PROJECT_DIRECTORY, answer },
        ]),
      );
      await expect(
        run(["--source", h.kitDir, "--skip-install"], h.deps),
      ).resolves.toBe(1);
      expect([...problems, ...h.errors]).toEqual([
        notEmpty(h.projectDir, names),
      ]);
      expect(withoutGit(h)).toEqual([]);
      expect(await filesOutsideGit(h.projectDir)).toEqual(before);
    },
  );

  it.each([
    ["without commits", {}],
    ["with the files of GitHub", GITHUB_FILES],
  ])(
    "the question about the folder accepts a cloned repository %s",
    async (_name, files) => {
      const h = await clonedHarness(files);
      const calls = usePrompter(
        h,
        wizardRules(h, [
          { method: "text", message: PROJECT_DIRECTORY, answer: "my-app" },
        ]),
      );
      await expect(
        run(["--source", h.kitDir, "--skip-docker"], h.deps),
      ).resolves.toBe(0);
      const other = join(h.cwd, "other-app");
      await createClone(other, ORIGIN, files);
      expect(directoryValidator(calls)("other-app")).toBeUndefined();
      await expectSameRemoteAndBranch(h.projectDir);
    },
  );

  it("--no-git also refuses a README.md with a change", async () => {
    const h = await clonedHarness(GITHUB_FILES);
    await writeFile(join(h.projectDir, "README.md"), "my draft\n");
    await expect(createInClone(h, "--no-git")).resolves.toBe(1);
    expect(h.errors).toEqual([notEmpty(h.projectDir, "README.md")]);
    expect(await readFile(join(h.projectDir, "README.md"), "utf8")).toBe(
      "my draft\n",
    );
    expect(withoutGit(h)).toEqual([]);
  });

  it("refuses before it asks GitHub for anything", async () => {
    const h = await clonedHarness({ "index.html": "my draft\n" });
    await expect(run(["my-app", "--yes"], h.deps)).resolves.toBe(1);
    expect(h.errors).toEqual([notEmpty(h.projectDir, "index.html")]);
    expect(h.fetchCalls).toEqual([]);
    expect(h.tempDirs).toEqual([]);
  });

  it("a committed README.md in a folder without its own .git is refused, also inside a repository", async () => {
    const h = await harness({ realGit: true, gatoVersion: SUPPORTED_VERSION });
    await createRepository(h.cwd);
    await mkdir(h.projectDir);
    await writeFile(join(h.projectDir, "README.md"), "my draft\n");
    await gitOutput(["add", "-A"], h.cwd);
    await gitOutput(["commit", "-q", "-m", "second commit"], h.cwd);
    await expect(createInClone(h)).resolves.toBe(1);
    expect(h.errors).toEqual([notEmpty(h.projectDir, "README.md")]);
    expect(await namesIn(h.projectDir)).toEqual(["README.md"]);
    expect(withoutGit(h)).toEqual([]);
  });

  it.each([
    ["an empty .git folder", "folder", false],
    ["a .git file that points nowhere", "file", false],
    ["an empty .git folder inside another repository", "folder", true],
  ])("%s stops the run before it writes", async (_name, kind, inside) => {
    const h = await harness({ realGit: true, gatoVersion: SUPPORTED_VERSION });
    if (inside) {
      await createRepository(h.cwd);
    }
    await mkdir(h.projectDir);
    const gitPath = join(h.projectDir, ".git");
    if (kind === "folder") {
      await mkdir(gitPath);
    } else {
      await writeFile(gitPath, "gitdir: /nowhere/at/all\n");
    }
    await expect(createInClone(h)).resolves.toBe(1);
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]).toContain(".git");
    expect(withoutGit(h)).toEqual([]);
    expect(gitWrites(h)).toEqual([]);
    expect(await namesIn(h.projectDir)).toEqual([".git"]);
  });

  it.each([
    ["a run that would finish", 0, false],
    ["a run whose assembly would fail", 1, false],
    ["a run inside another repository", 0, true],
  ])(
    "a .git link to a missing path stops %s and keeps every file",
    async (_name, code, inside) => {
      const h = await harness({
        realGit: true,
        projectFiles: ASSEMBLED_FILES,
        gatoVersion: SUPPORTED_VERSION,
        results: { [GATO_CREATE]: { code, stderr: "broken region" } },
      });
      if (inside) {
        await createRepository(h.cwd);
      }
      await mkdir(h.projectDir);
      await symlink("../missing/.git", join(h.projectDir, ".git"));
      await writeFile(join(h.projectDir, "README.md"), "my draft\n");
      await writeFile(join(h.projectDir, "LICENSE"), "my license\n");
      const exitCode = await createInClone(h);
      expect(await readFile(join(h.projectDir, "README.md"), "utf8")).toBe(
        "my draft\n",
      );
      expect(await readFile(join(h.projectDir, "LICENSE"), "utf8")).toBe(
        "my license\n",
      );
      expect(await namesIn(h.projectDir)).toEqual([
        ".git",
        "LICENSE",
        "README.md",
      ]);
      expect(await readlink(join(h.projectDir, ".git"))).toBe(
        "../missing/.git",
      );
      expect(h.errors).toEqual([unreadableGit(h.projectDir)]);
      expect(exitCode).toBe(1);
      expect(withoutGit(h)).toEqual([]);
      expect(gitWrites(h)).toEqual([]);
    },
  );

  it("a repository whose index git cannot read is refused and keeps the changed README.md", async () => {
    const h = await clonedHarness(GITHUB_FILES);
    await writeFile(join(h.projectDir, "README.md"), "my draft\n");
    await writeFile(join(h.projectDir, ".git", "index"), "garbage");
    await expect(createInClone(h)).resolves.toBe(1);
    expect(h.errors).toEqual([unreadableGit(h.projectDir)]);
    expect(withoutGit(h)).toEqual([]);
    expect(await filesOutsideGit(h.projectDir)).toEqual({
      [join(h.projectDir, ".gitignore")]: "private/\n",
      [join(h.projectDir, "LICENSE")]: "the user's license\n",
      [join(h.projectDir, "README.md")]: "my draft\n",
    });
  });

  it("a repository cloned into the folder during the questions stops the run and stays as it was", async () => {
    const h = await harness({ realGit: true, projectFiles: ASSEMBLED_FILES });
    usePrompter(
      h,
      wizardRules(h, [
        {
          method: "text",
          message: "Display name",
          answer: async () => {
            await createClone(h.projectDir, ORIGIN, GITHUB_FILES);
            return "My App";
          },
        },
      ]),
    );
    await expect(
      run(["my-app", "--source", h.kitDir, "--skip-docker"], h.deps),
    ).resolves.toBe(1);
    expect(h.errors).toEqual([
      `Directory ${h.projectDir} changed during the questions; run create-gato-app again.`,
    ]);
    expect(withoutGit(h)).toEqual([]);
    expect(gitWrites(h)).toEqual([]);
    await expectUntouchedClone(h);
  });
});

function failSecondRemoval(h: Harness): void {
  const removeDir = h.deps.removeDir;
  let removals = 0;
  h.deps.removeDir = async (path) => {
    removals += 1;
    if (removals === 2) {
      throw new Error("EACCES: permission denied");
    }
    await removeDir(path);
  };
}

async function expectRestoredFilesBesideLeftovers(h: Harness): Promise<void> {
  const left = await namesIn(h.projectDir);
  expect(left).toEqual(
    expect.arrayContaining([".git", ".gitignore", "LICENSE", "README.md"]),
  );
  expect(left.length).toBeGreaterThan(4);
  expect(await readFile(join(h.projectDir, "README.md"), "utf8")).toBe(
    "# the user's readme\n",
  );
  expect(await readFile(join(h.projectDir, ".gitignore"), "utf8")).toBe(
    "private/\n",
  );
  expect(await subjectsOf(h.projectDir)).toEqual(["Initial commit"]);
  await expectSameRemoteAndBranch(h.projectDir);
}

describe("run: a cancelled or failed run in a cloned repository", () => {
  beforeEach(isolateGitOfThisProcess);
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["the assembly", ASSEMBLE_TASK, []],
    ["the installation", INSTALL_TASK, []],
    ["the installation with --no-git", INSTALL_TASK, ["--no-git"]],
    ["the lockfile step", LOCKFILE_TASK, ["--skip-install"]],
  ])(
    "Ctrl+C during %s removes the files of the run and brings the three files back",
    async (_name, task, flags) => {
      const h = await clonedHarness(GITHUB_FILES);
      interruptAt(h, task);
      await expect(createInClone(h, ...flags)).resolves.toBe(130);
      expect(steps(h)).toContain(GATO_CREATE);
      await expectUntouchedClone(h);
      expect(h.removed).not.toContain(h.projectDir);
      expect(h.removed).not.toContain(join(h.projectDir, ".git"));
      expect(h.errors).toEqual([
        "Stopped. Removed the partly created project from my-app; your repository and its files are as before.",
      ]);
    },
  );

  it("Ctrl+C in a repository without commits leaves only its .git", async () => {
    const h = await clonedHarness({});
    interruptAt(h, INSTALL_TASK);
    await expect(createInClone(h)).resolves.toBe(130);
    expect(await namesIn(h.projectDir)).toEqual([".git"]);
    await expectSameRemoteAndBranch(h.projectDir);
  });

  it("Ctrl+C in a linked worktree keeps its .git file and its README.md", async () => {
    const h = await harness({ realGit: true, projectFiles: ASSEMBLED_FILES });
    const main = join(h.root, "main-checkout");
    await createRepository(main);
    await gitOutput(
      ["worktree", "add", "-q", "-b", "feature", h.projectDir],
      main,
    );
    interruptAt(h, INSTALL_TASK);
    await expect(createInClone(h)).resolves.toBe(130);
    expect(await namesIn(h.projectDir)).toEqual([".git", "README.md"]);
    expect(await readFile(join(h.projectDir, "README.md"), "utf8")).toBe(
      "existing repository\n",
    );
    expect(await subjectsOf(h.projectDir)).toEqual(["existing commit"]);
  });

  it.each([
    ["installation", INSTALL_TASK],
    ["start of Docker", DOCKER_TASK],
  ])(
    "Ctrl+C during the %s with Docker keeps .git and never says to delete the folder",
    async (_name, task) => {
      const h = await clonedHarness(GITHUB_FILES);
      interruptAt(h, task);
      await expect(
        run(["my-app", "--source", h.kitDir, "--yes"], h.deps),
      ).resolves.toBe(130);
      expect(steps(h)).toContain(COMPOSE_UP);
      expect(h.errors).toEqual([
        "Stopped. The partly created project is in my-app; remove everything there except .git, then run git reset --hard there before running create-gato-app again. Its Docker services may be running: stop them with docker compose down -v in that directory.",
      ]);
      expect(await subjectsOf(h.projectDir)).toEqual(["Initial commit"]);
      await expectSameRemoteAndBranch(h.projectDir);
    },
  );

  it("a failed gato create leaves the repository as it was", async () => {
    const h = await clonedHarness(GITHUB_FILES, {
      results: { [GATO_CREATE]: { code: 1, stderr: "broken region" } },
    });
    await expect(createInClone(h)).resolves.toBe(1);
    expect(steps(h)).toContain(GATO_CREATE);
    await expectUntouchedClone(h);
  });

  it("Ctrl+C gives README.md its content and its mode 755 back", async () => {
    const h = await clonedHarness({});
    const readme = join(h.projectDir, "README.md");
    await writeFile(readme, "# the user's readme\n");
    await chmod(readme, 0o755);
    await gitOutput(["add", "-A"], h.projectDir);
    await gitOutput(["commit", "-q", "-m", "Initial commit"], h.projectDir);
    const spawn = h.deps.spawn;
    h.deps.spawn = async (command, args, options) => {
      const result = await spawn(command, args, options);
      if (label({ command, args }) === GATO_CREATE) {
        await chmod(readme, 0o644);
      }
      return result;
    };
    interruptAt(h, INSTALL_TASK);
    await expect(createInClone(h)).resolves.toBe(130);
    expect(steps(h)).toContain(GATO_CREATE);
    expect((await stat(readme)).mode & 0o777).toBe(0o755);
    expect(await readFile(readme, "utf8")).toBe("# the user's readme\n");
    expect(
      await gitOutput(["status", "--porcelain", "--ignored"], h.projectDir),
    ).toBe("");
  });

  it("Ctrl+C with a clean-up that fails half way has the old files back and says what to do", async () => {
    const h = await clonedHarness(GITHUB_FILES);
    interruptAt(h, INSTALL_TASK);
    failSecondRemoval(h);
    await expect(createInClone(h)).resolves.toBe(130);
    expect(h.errors).toEqual([
      "Stopped. The partly created project is in my-app; remove everything there except .git, then run git reset --hard there before running create-gato-app again.",
    ]);
    await expectRestoredFilesBesideLeftovers(h);
  });

  it("a refused npm workspace with a clean-up that fails half way has the old files back and reports the failure", async () => {
    const h = await harness({
      realGit: true,
      projectFiles: ASSEMBLED_FILES,
      gatoVersion: SUPPORTED_VERSION,
      cwdName: "outer",
    });
    await createRepository(h.cwd);
    await createClone(h.projectDir, ORIGIN, GITHUB_FILES);
    answerNpmPrefix(h, await realpath(h.cwd));
    failSecondRemoval(h);
    await expect(createInClone(h)).resolves.toBe(1);
    expect(h.errors).toEqual(["EACCES: permission denied"]);
    await expectRestoredFilesBesideLeftovers(h);
  });

  it("a failed npm install makes no commit and keeps the remote and the history", async () => {
    const h = await clonedHarness(GITHUB_FILES, {
      results: { [NPM_INSTALL]: { code: 1, stderr: "ERESOLVE" } },
    });
    await expect(createInClone(h)).resolves.toBe(1);
    expect(steps(h)).toContain(NPM_INSTALL);
    expect(gitWrites(h)).toEqual([]);
    expect(await subjectsOf(h.projectDir)).toEqual(["Initial commit"]);
    expect(await gitOutput(["show", "HEAD:README.md"], h.projectDir)).toBe(
      "# the user's readme",
    );
    await expectSameRemoteAndBranch(h.projectDir);
  });

  it("an npm workspace around the repository never costs it its .git or its README.md", async () => {
    const h = await harness({
      realGit: true,
      projectFiles: ASSEMBLED_FILES,
      gatoVersion: SUPPORTED_VERSION,
      cwdName: "outer",
    });
    await createRepository(h.cwd, {
      "package.json": '{ "workspaces": ["my-app"] }\n',
    });
    await createClone(h.projectDir, ORIGIN, GITHUB_FILES);
    answerNpmPrefix(h, await realpath(h.cwd));
    await createInClone(h);
    expect(steps(h)).toContain(GATO_CREATE);
    const firstCommit = await gitOutput(
      ["rev-list", "--max-parents=0", "HEAD"],
      h.projectDir,
    );
    expect(
      await gitOutput(["show", `${firstCommit}:README.md`], h.projectDir),
    ).toBe("# the user's readme");
    expect(h.removed).not.toContain(h.projectDir);
    expect(h.removed).not.toContain(join(h.projectDir, ".git"));
    await expectSameRemoteAndBranch(h.projectDir);
    expect(await subjectsOf(h.cwd)).toEqual(["existing commit"]);
  });

  it("an npm workspace around the repository refuses the run and leaves the clone as it was", async () => {
    const h = await harness({
      realGit: true,
      projectFiles: ASSEMBLED_FILES,
      gatoVersion: SUPPORTED_VERSION,
      cwdName: "outer",
    });
    await createRepository(h.cwd, {
      "package.json": '{ "workspaces": ["my-app"] }\n',
    });
    await createClone(h.projectDir, ORIGIN, GITHUB_FILES);
    const outer = await realpath(h.cwd);
    answerNpmPrefix(h, outer);
    const gitConfig = join(h.projectDir, ".git", "config");
    const configBefore = await readFile(gitConfig, "utf8");
    const headBefore = await gitOutput(["rev-parse", "HEAD"], h.projectDir);
    await expect(createInClone(h)).resolves.toBe(1);
    expect(h.errors).toEqual([
      `npm treats my-app as a workspace of ${outer}, and a GatoJS project needs its own package-lock.json. Add "!my-app" to workspaces in ${outer}/package.json, then run create-gato-app again.`,
    ]);
    expect(withoutGit(h)).toEqual([GATO_CREATE, NPM_PREFIX]);
    expect(gitWrites(h)).toEqual([]);
    await expectUntouchedClone(h);
    expect(await readFile(gitConfig, "utf8")).toBe(configBefore);
    expect(await gitOutput(["rev-parse", "HEAD"], h.projectDir)).toBe(
      headBefore,
    );
    expect(await subjectsOf(h.cwd)).toEqual(["existing commit"]);
  });
});
