// @vitest-environment node
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { create } from "../../../packages/gato-cli/src/commands/create";
import { executableFiles, trackedTextFiles, type TextFile } from "../npx-gato";

const SLOW = 60_000;
const NPX_TIMEOUT = 20_000;

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const repositoryNpmrc = path.join(repoRoot, ".npmrc");

const readJson = (file: string): unknown =>
  JSON.parse(readFileSync(file, "utf8"));

const contentOrNull = (file: string): string | null =>
  existsSync(file) ? readFileSync(file, "utf8") : null;

const makeTempDir = (): string =>
  realpathSync(mkdtempSync(path.join(tmpdir(), "gato-npmrc-")));

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

describe("the .npmrc of the repository", () => {
  it("holds the single line yes=false", () => {
    expect(contentOrNull(repositoryNpmrc)).toBe("yes=false\n");
  });

  it("is a seed file in gato/gato.json", () => {
    expect(readJson(path.join(repoRoot, "gato/gato.json"))).toHaveProperty(
      "seedFiles",
      expect.arrayContaining([".npmrc"]),
    );
  });

  it("belongs to core", () => {
    expect(
      readJson(path.join(repoRoot, "gato/modules/core.json")),
    ).toHaveProperty("files", expect.arrayContaining([".npmrc"]));
  });

  it("belongs to core in the synced .gato/state.json", () => {
    expect(readJson(path.join(repoRoot, ".gato/state.json"))).toHaveProperty(
      ["modules", "core", "manifest", "files"],
      expect.arrayContaining([".npmrc"]),
    );
  });
});

describe("a project created from this repository with core only", () => {
  let parent = "";
  let project = "";

  beforeAll(async () => {
    parent = makeTempDir();
    project = path.join(parent, "acme-crm");
    await create({
      target: project,
      kitDir: repoRoot,
      modules: [],
      locales: null,
      defaultLocale: null,
      title: null,
      adminEmail: null,
      yes: true,
      setup: false,
      install: false,
      git: false,
      runner: async () => {},
      prompter: {
        ask: async (_question, fallback) => fallback,
        confirm: async (_question, fallback) => fallback,
        select: async () => [],
      },
      log: () => {},
    });
  }, SLOW);

  afterAll(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  it("has a .npmrc with yes=false", () => {
    expect(contentOrNull(path.join(project, ".npmrc"))).toBe("yes=false\n");
  });

  it("records its .npmrc as seed, so the project owns the file", () => {
    expect(readJson(path.join(project, ".gato/state.json"))).toHaveProperty(
      ["modules", "core", "files", ".npmrc"],
      "seed",
    );
  });
});

describe("real npx with the .npmrc of the repository", () => {
  const TARBALL_PATH = "/gato/-/gato-9.9.9.tgz";
  const REFUSAL = "npx canceled due to missing packages and no YES option";
  const FOREIGN_MANIFEST = {
    name: "gato",
    version: "9.9.9",
    bin: { gato: "foreign.js" },
  };

  let sandbox = "";
  let project = "";
  let marker = "";
  let server: Server;
  let registry = "";
  let tarball: Buffer;
  let requests: string[] = [];

  beforeAll(async () => {
    const source = makeTempDir();
    write(
      path.join(source, "package/package.json"),
      JSON.stringify(FOREIGN_MANIFEST),
    );
    write(
      path.join(source, "package/foreign.js"),
      '#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.FOREIGN_MARKER, "ran");\nconsole.log("foreign package");\n',
    );
    execFileSync("tar", ["-czf", "gato.tgz", "package"], {
      cwd: source,
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    });
    tarball = readFileSync(path.join(source, "gato.tgz"));
    rmSync(source, { recursive: true, force: true });

    server = createServer((request, response) => {
      requests.push(request.url ?? "");
      if (request.url === "/gato") {
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            name: "gato",
            "dist-tags": { latest: "9.9.9" },
            versions: {
              "9.9.9": {
                ...FOREIGN_MANIFEST,
                dist: { tarball: `${registry}${TARBALL_PATH}` },
              },
            },
          }),
        );
        return;
      }
      if (request.url === TARBALL_PATH) {
        response.end(tarball);
        return;
      }
      response.statusCode = 404;
      response.end("{}");
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    requests = [];
    sandbox = makeTempDir();
    project = path.join(sandbox, "project");
    marker = path.join(sandbox, "marker.txt");
    write(
      path.join(project, "package.json"),
      JSON.stringify({ name: "acme-crm", private: true }),
    );
    const npmrc = contentOrNull(repositoryNpmrc);
    if (npmrc !== null) {
      write(path.join(project, ".npmrc"), npmrc);
    }
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  function npx(
    args: string[],
    options: { cwd?: string; env?: Record<string, string> } = {},
  ): Promise<{ code: number | null; stdout: string; stderr: string }> {
    const inherited = Object.entries(process.env).filter(
      ([name]) => name !== "CI" && !/^npm_/i.test(name),
    );
    return new Promise((resolve, reject) => {
      const child = spawn("npx", args, {
        cwd: options.cwd ?? project,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: NPX_TIMEOUT,
        env: {
          ...Object.fromEntries(inherited),
          NODE_ENV: "test",
          PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
          FOREIGN_MARKER: marker,
          npm_config_cache: path.join(sandbox, "npm-cache"),
          npm_config_userconfig: path.join(sandbox, "user-npmrc"),
          npm_config_globalconfig: path.join(sandbox, "global-npmrc"),
          npm_config_registry: registry,
          npm_config_fetch_retries: "0",
          npm_config_update_notifier: "false",
          ...options.env,
        },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
    });
  }

  function installLocalGato(): void {
    const bin = path.join(project, "node_modules/.bin/gato");
    write(bin, '#!/bin/sh\necho "local gato $1"\n');
    chmodSync(bin, 0o755);
  }

  it.each([
    ["with stdin closed", {}],
    ["with CI=true", { CI: "true" }],
  ])(
    "refuses the foreign gato package %s",
    async (_name, env) => {
      const outcome = await npx(["gato", "--version"], { env });

      expect(outcome).toEqual({
        code: 1,
        stdout: "",
        stderr: expect.stringContaining(REFUSAL),
      });
      expect(existsSync(marker)).toBe(false);
      expect(requests).not.toContain(TARBALL_PATH);
    },
    SLOW,
  );

  it(
    "refuses it from a subfolder of the project",
    async () => {
      const cwd = path.join(project, "src/features");
      mkdirSync(cwd, { recursive: true });

      const outcome = await npx(["gato", "--version"], { cwd });

      expect(outcome).toEqual({
        code: 1,
        stdout: "",
        stderr: expect.stringContaining(REFUSAL),
      });
      expect(existsSync(marker)).toBe(false);
      expect(requests).not.toContain(TARBALL_PATH);
    },
    SLOW,
  );

  it(
    "runs a gato command installed in node_modules/.bin without asking the registry",
    async () => {
      installLocalGato();

      expect(await npx(["gato", "--version"])).toEqual({
        code: 0,
        stdout: "local gato --version\n",
        stderr: "",
      });
      expect(requests).toEqual([]);
    },
    SLOW,
  );

  it(
    "still downloads and runs a package when the call says --yes",
    async () => {
      const outcome = await npx(["--yes", "gato", "--version"]);

      expect(outcome).toMatchObject({ code: 0, stdout: "foreign package\n" });
      expect(readFileSync(marker, "utf8")).toBe("ran");
    },
    SLOW,
  );

  it(
    "downloads and runs the foreign package in a project without the .npmrc",
    async () => {
      rmSync(path.join(project, ".npmrc"), { force: true });

      const outcome = await npx(["gato", "--version"]);

      expect(outcome).toMatchObject({ code: 0, stdout: "foreign package\n" });
      expect(readFileSync(marker, "utf8")).toBe("ran");
    },
    SLOW,
  );
});

describe("npx calls that work without an implicit download", () => {
  type NpxCall = { file: string; tool: string; confirmed: boolean };

  function npxCalls(files: TextFile[]): NpxCall[] {
    return files.flatMap(({ path: file, content }) => {
      const words = content.split(/[\s"'`,;|&()[\]{}<>\\]+/);
      return words.flatMap((word, index) => {
        if (word !== "npx") {
          return [];
        }
        const rest = words.slice(index + 1);
        const toolIndex = rest.findIndex((next) => !next.startsWith("-"));
        const flags = rest.slice(0, toolIndex);
        return [
          {
            file,
            tool: rest[toolIndex] ?? "",
            confirmed: flags.includes("--yes") || flags.includes("-y"),
          },
        ];
      });
    });
  }

  const refusedCalls = (files: TextFile[]): string[] =>
    npxCalls(files)
      .filter(
        ({ tool, confirmed }) =>
          !confirmed &&
          !existsSync(path.join(repoRoot, "node_modules/.bin", tool)),
      )
      .map(({ file, tool }) => `${file}: npx ${tool}`);

  const shippedCommands = (): TextFile[] =>
    executableFiles(repoRoot).filter((file) => !file.path.endsWith(".ts"));

  const skills = (): TextFile[] =>
    trackedTextFiles(repoRoot).filter(
      (file) =>
        file.path.startsWith(".agents/skills/") && file.path.endsWith(".md"),
    );

  it("reports a tool that is not installed, in a shell line and in an argument array", () => {
    expect(
      refusedCalls([
        { path: "a.yml", content: "run: npx not-installed-tool build" },
        { path: "b.mjs", content: 'run("npx", ["@acme/tool@latest", "x"])' },
        { path: "c.sh", content: "npx --yes not-installed-tool build" },
        { path: "d.sh", content: "npx -y not-installed-tool build" },
        { path: "e.sh", content: "npx --no -- vitest run" },
      ]),
    ).toEqual([
      "a.yml: npx not-installed-tool",
      "b.mjs: npx @acme/tool@latest",
    ]);
  });

  it("reads the calls of the workflows, the Dockerfiles and the hooks", () => {
    expect(npxCalls(shippedCommands())).toEqual(
      expect.arrayContaining([
        {
          file: ".github/workflows/e2e.yml",
          tool: "playwright",
          confirmed: false,
        },
        {
          file: ".github/workflows/pr-title.yml",
          tool: "commitlint",
          confirmed: false,
        },
        { file: "Dockerfile", tool: "prisma", confirmed: false },
        { file: "docker/worker.Dockerfile", tool: "prisma", confirmed: false },
        { file: ".husky/commit-msg", tool: "commitlint", confirmed: false },
      ]),
    );
  });

  it("every npx call in a workflow, package.json, Dockerfile, hook or shell script names an installed tool or says --yes", () => {
    expect(refusedCalls(shippedCommands())).toEqual([]);
  });

  it("every npx call in a shipped skill names an installed tool or says --yes", () => {
    expect(refusedCalls(skills())).toEqual([]);
  });
});
