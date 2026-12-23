import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProject,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  generatedNavIcons,
  installLucide,
  installLucidePackage,
  NAV_ICONS_FILE,
} from "../../__tests__/nav-icons-kit.js";
import { generate } from "../../generate/index.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";

vi.setConfig({ testTimeout: 60_000 });

const MODULE_FILE = "src/features/invoices/module.ts";

afterEach(async () => {
  await removeTempDirs();
});

function newInvoices(projectDir: string, options: string[]) {
  return runNew({
    argv: ["feature", "invoices", ...options],
    projectDir,
    distribution: "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate: (dir) => generate(dir).then(() => undefined),
  });
}

async function projectWithLucide(names: string[]): Promise<string> {
  const dir = await createProject("app", []);
  await installLucide(dir, names);
  return dir;
}

describe("gato new feature --icon with lucide-react installed", () => {
  it("refuses an unknown name with the closest one and writes nothing", async () => {
    const dir = await projectWithLucide(["box", "receipt"]);
    const before = await snapshotDir(dir, []);
    const outcome = await newInvoices(dir, ["--icon", "recipt"]);
    expect(outcome).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        'Nothing was written:\n- Icon "recipt": unknown lucide icon. Did you mean "receipt"?\n',
    });
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it("refuses an unknown name with the icon list of lucide-react 1.9 and newer", async () => {
    const dir = await createProject("app", []);
    await installLucidePackage(dir, {
      "dist/esm/dynamicIconImports.mjs":
        "const dynamicIconImports = {\n  \"receipt\": () => import('./icons/receipt.mjs')\n};\n",
    });
    const outcome = await newInvoices(dir, ["--icon", "recipt"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Icon "recipt": unknown lucide icon. Did you mean "receipt"?\n',
    );
    expect(existsSync(join(dir, MODULE_FILE))).toBe(false);
  });

  it("leaves out the suggestion when no name is close", async () => {
    const dir = await projectWithLucide(["box", "receipt"]);
    const outcome = await newInvoices(dir, ["--icon", "zzzzzz"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Icon "zzzzzz": unknown lucide icon.\n',
    );
  });

  it("refuses constructor, which every object has", async () => {
    const dir = await projectWithLucide(["box", "receipt"]);
    const outcome = await newInvoices(dir, ["--icon", "constructor"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toContain(
      'Icon "constructor": unknown lucide icon.',
    );
    expect(existsSync(join(dir, MODULE_FILE))).toBe(false);
  });

  it("refuses a name of the wrong shape only with the message about the shape", async () => {
    const dir = await projectWithLucide(["box", "receipt"]);
    const outcome = await newInvoices(dir, ["--icon", "Box!"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Icon "Box!": use a lucide icon name such as box or notebook-pen\n',
    );
  });

  it("accepts a name of the library and generates its import", async () => {
    const dir = await projectWithLucide(["box", "receipt"]);
    const outcome = await newInvoices(dir, ["--icon", "receipt"]);
    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
    expect(await generatedNavIcons(dir)).toEqual({ receipt: "ReceiptIcon" });
  });

  it("without --icon uses box and generate succeeds", async () => {
    const dir = await projectWithLucide(["box", "receipt"]);
    const outcome = await newInvoices(dir, []);
    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
    expect(await readFile(join(dir, MODULE_FILE), "utf8")).toContain(
      'icon: "box"',
    );
    expect(await generatedNavIcons(dir)).toEqual({ box: "BoxIcon" });
  });
});

describe("gato new feature --icon without lucide-react", () => {
  it("accepts any name of the right shape", async () => {
    const dir = await createProject("app", []);
    const outcome = await newInvoices(dir, ["--icon", "recipt"]);
    expect(outcome.exitCode).toBe(0);
    expect(existsSync(join(dir, NAV_ICONS_FILE))).toBe(true);
    expect(await generatedNavIcons(dir)).toEqual({ recipt: "ReciptIcon" });
  });

  it("still refuses a name of the wrong shape", async () => {
    const dir = await createProject("app", []);
    const outcome = await newInvoices(dir, ["--icon", "Box!"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Icon "Box!": use a lucide icon name such as box or notebook-pen\n',
    );
  });
});
