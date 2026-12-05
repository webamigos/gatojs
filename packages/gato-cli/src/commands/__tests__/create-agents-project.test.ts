import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeKitRepo,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { create } from "../create.js";
import { doctorFiles } from "../doctor.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const exec = promisify(execFile);
const AGENTS_PROJECT = "AGENTS.project.md";
const CUSTOM_CONTENT = "# Custom rules\r\n\r\nKeep  this\ttext exactly.\n\n\n";

afterEach(async () => {
  await removeTempDirs();
});

type StateFile = {
  modules: Record<string, { files: Record<string, string> }>;
  projectModules: Record<string, { files?: unknown }>;
};

async function readStateFile(dir: string): Promise<StateFile> {
  return JSON.parse(
    await readFile(join(dir, ".gato/state.json"), "utf8"),
  ) as StateFile;
}

async function commitKit(kitDir: string): Promise<void> {
  await exec("git", ["-C", kitDir, "add", "-A"]);
}

async function createFromKit(
  kitDir: string,
  target: string,
  title: string | null = null,
): Promise<void> {
  await create({
    target,
    kitDir,
    modules: [],
    locales: null,
    title,
    adminEmail: null,
    yes: true,
    setup: false,
    install: false,
    git: false,
    runner: vi.fn<Runner>(async () => {}),
    prompter: {
      ask: async (_question, fallback) => fallback,
      confirm: async (_question, fallback) => fallback,
      select: async (_question, choices) =>
        choices
          .filter((choice) => choice.checked)
          .map((choice) => choice.value),
    },
    log: () => {},
  });
}

describe("gato create AGENTS.project.md", () => {
  let kit: string;
  let tmp: string;

  beforeEach(async () => {
    kit = await makeKitRepo("source");
    tmp = await makeTempDir();
  });

  it("writes AGENTS.project.md into a fresh project with Task mode: light", async () => {
    const target = join(tmp, "acme-shop");
    await createFromKit(kit, target);
    const content = await readFile(join(target, AGENTS_PROJECT), "utf8");
    expect(content.split("\n")[0]).toBe("# AGENTS.project.md");
    expect(
      content.split("\n").filter((line) => line === "Task mode: light"),
    ).toHaveLength(1);
    expect(content).not.toMatch(/^task mode: strict/im);
  });

  it("puts the project title into AGENTS.project.md", async () => {
    const target = join(tmp, "acme-shop");
    await createFromKit(kit, target, "Acme CRM");
    expect(await readFile(join(target, AGENTS_PROJECT), "utf8")).toContain(
      "Acme CRM",
    );
  });

  it("does not record AGENTS.project.md in any module's files", async () => {
    const target = join(tmp, "acme-shop");
    await createFromKit(kit, target);
    const state = await readStateFile(target);
    expect(Object.keys(state.modules)).toContain("core");
    for (const module of Object.values(state.modules)) {
      expect(Object.keys(module.files)).not.toContain(AGENTS_PROJECT);
    }
    expect(JSON.stringify(state)).not.toContain(AGENTS_PROJECT);
  });

  it("keeps an AGENTS.project.md that came from the source byte for byte", async () => {
    await writeFile(join(kit, AGENTS_PROJECT), CUSTOM_CONTENT);
    const coreManifest = join(kit, "gato/modules/core.json");
    await writeFile(
      coreManifest,
      (await readFile(coreManifest, "utf8")).replace(
        '"docs/**",',
        `"docs/**",\n    "${AGENTS_PROJECT}",`,
      ),
    );
    await commitKit(kit);
    const target = join(tmp, "acme-shop");
    await createFromKit(kit, target);
    expect(await readFile(join(target, AGENTS_PROJECT), "utf8")).toBe(
      CUSTOM_CONTENT,
    );
  });

  it("reports no changes from doctor --files on a fresh project", async () => {
    const target = join(tmp, "acme-shop");
    await createFromKit(kit, target);
    const lines: string[] = [];
    const result = await doctorFiles({
      projectDir: target,
      mode: "block",
      cli: "gato",
      log: (line) => lines.push(line),
      env: {},
    });
    expect(result.exitCode).toBe(0);
    expect(lines).toContain("GatoJS files: no changes");
  });

  it("reports no changes from doctor --files after the project edits AGENTS.project.md", async () => {
    const target = join(tmp, "acme-shop");
    await createFromKit(kit, target);
    await writeFile(join(target, AGENTS_PROJECT), "# edited by the project\n");
    const lines: string[] = [];
    const result = await doctorFiles({
      projectDir: target,
      mode: "block",
      cli: "gato",
      log: (line) => lines.push(line),
      env: {},
    });
    expect(result.exitCode).toBe(0);
    expect(lines).toContain("GatoJS files: no changes");
  });

  it("leaves AGENTS.project.md out of the update plan", async () => {
    const kitDir = await makeTaggedKit(async (source) => {
      const envPath = join(source, ".env.example");
      await writeFile(
        envPath,
        (await readFile(envPath, "utf8")).replace(
          "ADMIN_EMAIL=\n",
          "ADMIN_EMAIL=\nLOG_LEVEL=info\n",
        ),
      );
    });
    const projectDir = await createProjectFromTag(kitDir, "app", []);
    expect(existsSync(join(projectDir, AGENTS_PROJECT))).toBe(true);
    const clone = async (version: string) =>
      cloneSourceVersion({
        source: kitDir,
        version,
        runner: spawnRunner,
        tmpDir: await makeTempDir("wa-kit-tag-"),
        name: "kit",
      });
    const lines: string[] = [];
    const result = await update({
      projectDir,
      version: "0.2.0",
      baseKitDir: await clone("0.1.0"),
      targetKitDir: await clone("0.2.0"),
      dryRun: true,
      install: false,
      runner: vi.fn<Runner>(async () => {}),
      log: (line) => lines.push(line),
    });
    expect(result).toEqual({ exitCode: 0 });
    expect(lines.join("\n")).toContain(".env.example");
    expect(lines.join("\n")).not.toContain(AGENTS_PROJECT);
  });

  it("keeps AGENTS.project.md untouched by a real update", async () => {
    const kitDir = await makeTaggedKit(async (source) => {
      await mkdir(dirname(join(source, "docs/readme.md")), { recursive: true });
      await writeFile(join(source, "docs/readme.md"), "changed\n");
      const envPath = join(source, ".env.example");
      await writeFile(
        envPath,
        (await readFile(envPath, "utf8")).replace(
          "ADMIN_EMAIL=\n",
          "ADMIN_EMAIL=\nLOG_LEVEL=info\n",
        ),
      );
    });
    const projectDir = await createProjectFromTag(kitDir, "app", []);
    const before = await readFile(join(projectDir, AGENTS_PROJECT), "utf8");
    const clone = async (version: string) =>
      cloneSourceVersion({
        source: kitDir,
        version,
        runner: spawnRunner,
        tmpDir: await makeTempDir("wa-kit-tag-"),
        name: "kit",
      });
    const result = await update({
      projectDir,
      version: "0.2.0",
      baseKitDir: await clone("0.1.0"),
      targetKitDir: await clone("0.2.0"),
      dryRun: false,
      install: false,
      runner: vi.fn<Runner>(async () => {}),
      log: () => {},
    });
    expect(result).toEqual({ exitCode: 0 });
    expect(await readFile(join(projectDir, AGENTS_PROJECT), "utf8")).toBe(
      before,
    );
  });
});
