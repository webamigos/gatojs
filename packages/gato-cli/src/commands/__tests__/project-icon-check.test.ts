import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProject,
  makeKitRepo,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import {
  addProjectModule,
  generatedNavIcons,
  installLucide,
  markEjected,
  moduleSource,
  treeWithTimes,
  writeModule,
} from "../../__tests__/nav-icons-kit.js";
import type { Runner } from "../../process/runner.js";
import { add } from "../add.js";
import { locales } from "../locales.js";
import { remove } from "../remove.js";

// WHY: tests build projects with git subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const UNKNOWN_RECIPT = 'unknown icon "recipt" in module invoices.';
const INVOICES_DE = "src/features/invoices/i18n/de.json";

let runner: ReturnType<typeof vi.fn<Runner>>;

beforeEach(() => {
  runner = vi.fn<Runner>(async () => {});
});

afterEach(async () => {
  await removeTempDirs();
});

async function projectWithInvoices(
  modules: string[],
  source: string,
): Promise<string> {
  const dir = await createProject("app", modules);
  await installLucide(dir, ["box", "receipt", "users"]);
  await addProjectModule(dir, "invoices", source);
  await mkdir(join(dir, "src/features/invoices/i18n"), { recursive: true });
  await writeFile(
    join(dir, "src/features/invoices/i18n/en.json"),
    '{ "nav": "Invoices" }\n',
  );
  return dir;
}

async function addDemo(dir: string, demoSource?: string) {
  const kitDir = await makeKitRepo("source");
  if (demoSource !== undefined) {
    await writeModule(kitDir, "demo", demoSource);
  }
  return add({
    projectDir: dir,
    modules: ["demo"],
    kitDir,
    install: true,
    runner,
    log: () => {},
  });
}

function removeDemo(dir: string, force = false) {
  return remove({
    projectDir: dir,
    module: "demo",
    force,
    install: true,
    runner,
    log: () => {},
  });
}

function setLocales(
  dir: string,
  codes: string[] | null,
  defaultLocale: string | null = null,
) {
  return locales({ projectDir: dir, codes, defaultLocale, fill: null });
}

function fillGerman(dir: string) {
  return locales({
    projectDir: dir,
    codes: null,
    defaultLocale: null,
    fill: "de",
  });
}

async function expectRefusedWithoutWrites(
  dir: string,
  run: () => Promise<unknown>,
  message: string = UNKNOWN_RECIPT,
): Promise<void> {
  const before = await treeWithTimes(dir);
  await expect(run()).rejects.toThrow(message);
  expect(await treeWithTimes(dir)).toEqual(before);
  expect(runner).not.toHaveBeenCalled();
}

async function installedModules(dir: string): Promise<string[]> {
  const state = JSON.parse(
    await readFile(join(dir, ".gato/state.json"), "utf8"),
  ) as { modules: Record<string, unknown> };
  return Object.keys(state.modules);
}

describe("a project module with an unknown icon stops a command before the first write", () => {
  it("gato add", async () => {
    const dir = await projectWithInvoices([], moduleSource("recipt"));
    await expectRefusedWithoutWrites(dir, () => addDemo(dir));
  });

  it("gato add of a module whose own icon lucide-react does not have", async () => {
    const dir = await projectWithInvoices([], moduleSource("recipt"));
    await expectRefusedWithoutWrites(dir, () =>
      addDemo(dir, moduleSource("webhook")),
    );
  });

  it.each([
    ["gato remove", false],
    ["gato remove --force", true],
  ])("%s", async (_command, force) => {
    const dir = await projectWithInvoices(["demo"], moduleSource("recipt"));
    await expectRefusedWithoutWrites(dir, () => removeDemo(dir, force));
  });

  it("gato locales en de", async () => {
    const dir = await projectWithInvoices([], moduleSource("recipt"));
    await expectRefusedWithoutWrites(dir, () => setLocales(dir, ["en", "de"]));
  });

  it("gato locales --default de", async () => {
    const dir = await projectWithInvoices([], moduleSource("receipt"));
    await setLocales(dir, ["en", "de"]);
    await writeModule(dir, "invoices", moduleSource("recipt"));
    await expectRefusedWithoutWrites(dir, () => setLocales(dir, null, "de"));
  });

  it("gato locales fill de", async () => {
    const dir = await projectWithInvoices([], moduleSource("receipt"));
    await setLocales(dir, ["en", "de"]);
    await rm(join(dir, INVOICES_DE));
    await writeModule(dir, "invoices", moduleSource("recipt"));
    await expectRefusedWithoutWrites(dir, () => fillGerman(dir));
  });
});

describe("a project module without a problem does not stop a command", () => {
  it("gato add, remove and locales succeed with a known icon", async () => {
    const dir = await projectWithInvoices([], moduleSource("receipt"));
    await addDemo(dir);
    expect(await installedModules(dir)).toEqual(["core", "demo"]);
    await removeDemo(dir);
    expect(await installedModules(dir)).toEqual(["core"]);
    await setLocales(dir, ["en", "de"]);
    expect(existsSync(join(dir, INVOICES_DE))).toBe(true);
    await rm(join(dir, INVOICES_DE));
    await fillGerman(dir);
    expect(existsSync(join(dir, INVOICES_DE))).toBe(true);
    expect(await generatedNavIcons(dir)).toEqual({ receipt: "ReceiptIcon" });
  });

  it("gato add succeeds without lucide-react, when no name can be checked", async () => {
    const dir = await createProject("app", []);
    await addProjectModule(dir, "invoices", moduleSource("recipt"));
    await addDemo(dir);
    expect(await installedModules(dir)).toEqual(["core", "demo"]);
  });

  it("gato locales without codes still lists them next to an unknown icon", async () => {
    const dir = await projectWithInvoices([], moduleSource("recipt"));
    expect((await setLocales(dir, null))[0]).toBe("locales: en (default en)");
  });
});

describe("a GatoJS module with an icon the installed lucide-react does not have does not stop a command", () => {
  it("gato add writes the import of the new module", async () => {
    const dir = await projectWithInvoices([], moduleSource("receipt"));
    await addDemo(dir, moduleSource("webhook"));
    expect(await installedModules(dir)).toEqual(["core", "demo"]);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      webhook: "WebhookIcon",
    });
    expect(runner).toHaveBeenCalledWith("npm", ["install"], dir);
  });

  it("gato remove", async () => {
    const dir = await projectWithInvoices(["demo"], moduleSource("receipt"));
    await writeModule(dir, "auth", moduleSource("webhook"));
    await removeDemo(dir);
    expect(await installedModules(dir)).toEqual(["core"]);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      webhook: "WebhookIcon",
    });
  });

  it("gato locales", async () => {
    const dir = await projectWithInvoices([], moduleSource("receipt"));
    await writeModule(dir, "auth", moduleSource("webhook"));
    await setLocales(dir, ["en", "de"]);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      webhook: "WebhookIcon",
    });
  });
});

const AUTH_MODULE = "src/features/auth/module.ts";
const UNKNOWN_AUTH =
  'src/features/auth/module.ts: unknown icon "recipt" in module auth. Did you mean "receipt"? All names: https://lucide.dev/icons';

async function projectWithAuthIcon(
  modules: string[],
  icon: string,
  ejectedFile: string,
): Promise<string> {
  const dir = await projectWithInvoices(modules, moduleSource("receipt"));
  await writeModule(dir, "auth", moduleSource(icon));
  await markEjected(dir, ejectedFile);
  return dir;
}

describe("an ejected module.ts with an unknown icon stops a command before the first write", () => {
  it("gato add", async () => {
    const dir = await projectWithAuthIcon([], "recipt", AUTH_MODULE);
    await expectRefusedWithoutWrites(dir, () => addDemo(dir), UNKNOWN_AUTH);
  });

  it.each([
    ["gato remove", false],
    ["gato remove --force", true],
  ])("%s", async (_command, force) => {
    const dir = await projectWithAuthIcon(["demo"], "recipt", AUTH_MODULE);
    await expectRefusedWithoutWrites(
      dir,
      () => removeDemo(dir, force),
      UNKNOWN_AUTH,
    );
  });

  it("gato locales en de", async () => {
    const dir = await projectWithAuthIcon([], "recipt", AUTH_MODULE);
    await expectRefusedWithoutWrites(
      dir,
      () => setLocales(dir, ["en", "de"]),
      UNKNOWN_AUTH,
    );
  });

  it("gato locales --default de", async () => {
    const dir = await projectWithAuthIcon([], "users", AUTH_MODULE);
    await setLocales(dir, ["en", "de"]);
    await writeModule(dir, "auth", moduleSource("recipt"));
    await expectRefusedWithoutWrites(
      dir,
      () => setLocales(dir, null, "de"),
      UNKNOWN_AUTH,
    );
  });

  it("gato locales fill de", async () => {
    const dir = await projectWithAuthIcon([], "users", AUTH_MODULE);
    await setLocales(dir, ["en", "de"]);
    await rm(join(dir, INVOICES_DE));
    await writeModule(dir, "auth", moduleSource("recipt"));
    await expectRefusedWithoutWrites(dir, () => fillGerman(dir), UNKNOWN_AUTH);
  });
});

describe("a GatoJS module with another file ejected does not stop a command", () => {
  it("gato add, remove and locales succeed with an unknown icon", async () => {
    const dir = await projectWithAuthIcon(
      [],
      "recipt",
      "src/features/auth/components/card.tsx",
    );
    await addDemo(dir);
    expect(await installedModules(dir)).toEqual(["core", "demo"]);
    await removeDemo(dir);
    expect(await installedModules(dir)).toEqual(["core"]);
    await setLocales(dir, ["en", "de"]);
    expect(existsSync(join(dir, INVOICES_DE))).toBe(true);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      recipt: "ReciptIcon",
    });
  });
});

describe("an unknown icon in the ejected module.ts of the module that is removed", () => {
  it("does not stop gato remove --force", async () => {
    const dir = await projectWithInvoices(["demo"], moduleSource("receipt"));
    await writeModule(dir, "demo", moduleSource("recipt"));
    await markEjected(dir, "src/features/demo/module.ts");
    await removeDemo(dir, true);
    expect(await installedModules(dir)).toEqual(["core"]);
    expect(await generatedNavIcons(dir)).toEqual({ receipt: "ReceiptIcon" });
  });
});
