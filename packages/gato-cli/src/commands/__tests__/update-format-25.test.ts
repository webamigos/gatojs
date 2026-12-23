import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  addProjectModule,
  generatedNavIcons,
  installLucide,
  moduleSource,
  NAV_ICONS_FILE,
  writeModule,
} from "../../__tests__/nav-icons-kit.js";
import { generate } from "../../generate/index.js";
import { spawnRunner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { doctorFiles } from "../doctor.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

const git = promisify(execFile);
const SIDEBAR = "src/shared/components/app-sidebar.tsx";
const DYNAMIC_SIDEBAR =
  'import { DynamicIcon } from "lucide-react/dynamic";\n\nexport const AppSidebar = () => <DynamicIcon name="box" />;\n';
const STATIC_SIDEBAR =
  'import { Box } from "lucide-react";\nimport { navIcons } from "@/nav-icons.generated";\n\nexport const AppSidebar = () => navIcons.box ?? Box;\n';

afterEach(async () => {
  await removeTempDirs();
});

async function editJson(
  dir: string,
  path: string,
  edit: (json: Record<string, unknown>) => void,
): Promise<void> {
  const json = JSON.parse(await readFile(join(dir, path), "utf8")) as Record<
    string,
    unknown
  >;
  edit(json);
  await writeFile(join(dir, path), `${JSON.stringify(json, null, 2)}\n`);
}

async function writeSidebar(kitDir: string, content: string): Promise<void> {
  await mkdir(dirname(join(kitDir, SIDEBAR)), { recursive: true });
  await writeFile(join(kitDir, SIDEBAR), content);
}

async function makeKit(
  targetFormat: number,
  targetChange: (kitDir: string) => Promise<void> = async () => {},
): Promise<string> {
  return makeTaggedKit(
    async (kitDir) => {
      await editJson(kitDir, "gato/gato.json", (json) => {
        json.gatoFormat = targetFormat;
        (json.generatedFiles as string[]).push(NAV_ICONS_FILE);
      });
      await writeSidebar(kitDir, STATIC_SIDEBAR);
      await targetChange(kitDir);
    },
    async (kitDir) => {
      await editJson(kitDir, "gato/gato.json", (json) => {
        json.gatoFormat = 24;
      });
      await writeModule(kitDir, "auth", moduleSource("users"));
      await writeSidebar(kitDir, DYNAMIC_SIDEBAR);
    },
  );
}

async function format24Project(
  kitDir: string,
  change: (dir: string) => Promise<void> = async () => {},
): Promise<string> {
  const dir = await createProjectFromTag(kitDir, "app", []);
  await rm(join(dir, NAV_ICONS_FILE), { force: true });
  await writeFile(join(dir, ".gitignore"), "node_modules\n");
  await change(dir);
  await git("git", ["-C", dir, "add", "-A"]);
  await git("git", ["-C", dir, "commit", "-q", "--no-verify", "-m", "project"]);
  return dir;
}

async function cloneTag(kitDir: string, version: string): Promise<string> {
  return cloneSourceVersion({
    source: kitDir,
    version,
    runner: spawnRunner,
    tmpDir: await makeTempDir("gato-tag-"),
    name: "kit",
  });
}

async function updateTo020(kitDir: string, dir: string) {
  return update({
    projectDir: dir,
    version: "0.2.0",
    baseKitDir: await cloneTag(kitDir, "0.1.0"),
    targetKitDir: await cloneTag(kitDir, "0.2.0"),
    dryRun: false,
    install: false,
    runner: async () => {},
    log: () => {},
  });
}

async function doctorLines(dir: string) {
  const lines: string[] = [];
  const { exitCode } = await doctorFiles({
    projectDir: dir,
    cli: "npm run gato --",
    log: (line) => lines.push(line),
    env: { NODE_ENV: "test" },
  });
  return { exitCode, lines };
}

async function readState(dir: string) {
  return JSON.parse(await readFile(join(dir, ".gato/state.json"), "utf8")) as {
    gatoFormat: number;
    gatoVersion: string;
  };
}

describe("update across the gatoFormat 25 bump", () => {
  it.each([
    ["with", true],
    ["without", false],
  ])(
    "a format 24 project %s lucide-react installed ends on 25 with the icons file and a clean doctor",
    async (_case, installed) => {
      const kitDir = await makeKit(25);
      const dir = await format24Project(kitDir, async (projectDir) => {
        if (installed) {
          await installLucide(projectDir, ["box", "users"]);
        }
      });
      expect((await readState(dir)).gatoFormat).toBe(24);
      expect(existsSync(join(dir, NAV_ICONS_FILE))).toBe(false);

      expect(await updateTo020(kitDir, dir)).toEqual({ exitCode: 0 });

      expect((await readState(dir)).gatoFormat).toBe(25);
      expect(await generatedNavIcons(dir)).toEqual({ users: "UsersIcon" });
      expect(await readFile(join(dir, SIDEBAR), "utf8")).toBe(STATIC_SIDEBAR);
      const doctor = await doctorLines(dir);
      expect(doctor.lines).toContain("GatoJS files: no changes");
      expect(doctor.exitCode).toBe(0);
    },
  );

  it("a project module with an unknown icon keeps the update, and generate names the icon until it is fixed", async () => {
    const kitDir = await makeKit(25);
    const dir = await format24Project(kitDir, async (projectDir) => {
      await installLucide(projectDir, ["receipt", "users"]);
      await addProjectModule(projectDir, "invoices", moduleSource("recipt"));
    });

    await expect(updateTo020(kitDir, dir)).rejects.toThrow(
      "Updated to GatoJS 0.2.0, but generate failed. Run: npm install, then npm run gato -- generate",
    );

    expect((await readState(dir)).gatoVersion).toBe("0.2.0");
    expect((await readState(dir)).gatoFormat).toBe(25);
    expect(await readFile(join(dir, SIDEBAR), "utf8")).toBe(STATIC_SIDEBAR);
    await expect(generate(dir)).rejects.toThrow(
      new Error(
        'src/features/invoices/module.ts: unknown icon "recipt" in module invoices. Did you mean "receipt"? All names: https://lucide.dev/icons',
      ),
    );

    await writeModule(dir, "invoices", moduleSource("receipt"));
    await generate(dir);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      users: "UsersIcon",
    });
  });

  it("a GatoJS module whose new icon the installed lucide-react does not have yet does not stop the update", async () => {
    const kitDir = await makeKit(25, (targetDir) =>
      writeModule(targetDir, "auth", moduleSource("webhook")),
    );
    const dir = await format24Project(kitDir, (projectDir) =>
      installLucide(projectDir, ["box", "users"]),
    );

    expect(await updateTo020(kitDir, dir)).toEqual({ exitCode: 0 });

    expect((await readState(dir)).gatoVersion).toBe("0.2.0");
    expect(await generatedNavIcons(dir)).toEqual({ webhook: "WebhookIcon" });
  });

  it("a target on gatoFormat 26 is refused with the update gato-cli message and changes nothing", async () => {
    const kitDir = await makeKit(26);
    const dir = await format24Project(kitDir);
    const before = await snapshotDir(dir, IGNORE);

    await expect(updateTo020(kitDir, dir)).rejects.toThrow(
      new Error(
        "This project uses GatoJS format 26; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>",
      ),
    );

    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});
