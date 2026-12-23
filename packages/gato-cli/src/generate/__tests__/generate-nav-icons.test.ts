import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  addGatoModule,
  addProjectModule,
  generatedNavIcons,
  installLucide,
  installLucidePackage,
  lucideImports,
  markEjected,
  moduleSource,
  NAV_ICONS_FILE,
  NO_LIST_NOTE,
  NOT_CHECKED_NOTE,
  writeModule,
} from "../../__tests__/nav-icons-kit.js";
import { generate } from "../index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

const UNKNOWN_RECIPT =
  'src/features/invoices/module.ts: unknown icon "recipt" in module invoices. Did you mean "receipt"? All names: https://lucide.dev/icons';
const CONSTANT_ICON =
  'src/features/invoices/module.ts: write the nav icon as a string, for example icon: "receipt" (gato generate reads it as text)';
const NOT_A_LIST =
  "src/features/invoices/module.ts: write nav as a list of objects in this file (gato generate reads the icons as text)";

afterEach(async () => {
  await removeTempDirs();
});

async function copyMinimal(): Promise<string> {
  const dir = join(await makeTempDir("gato-nav-icons-"), "minimal");
  await cp(join(fixturesDir, "minimal"), dir, { recursive: true });
  return dir;
}

async function projectWithInvoices(source: string): Promise<string> {
  const dir = await copyMinimal();
  await installLucide(dir, ["box", "home", "receipt", "receipt-text", "users"]);
  await addProjectModule(dir, "invoices", source);
  return dir;
}

async function failureOf(dir: string): Promise<string> {
  return generate(dir).then(
    () => "generate succeeded",
    (error: Error) => error.message,
  );
}

describe("generate: src/nav-icons.generated.ts", () => {
  it("collects the icons of GatoJS modules and project modules", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await writeModule(dir, "auth", moduleSource("users"));
    await writeModule(dir, "demo", moduleSource("home"));

    const result = await generate(dir);

    expect(result.changed).toContain(NAV_ICONS_FILE);
    expect(result.notes).toEqual([]);
    expect(await generatedNavIcons(dir)).toEqual({
      home: "HomeIcon",
      receipt: "ReceiptIcon",
      users: "UsersIcon",
    });
  });

  it("imports an icon used by two modules once", async () => {
    const dir = await projectWithInvoices(moduleSource("users"));
    await writeModule(dir, "auth", moduleSource("users"));
    await generate(dir);
    expect(
      lucideImports(await readFile(join(dir, NAV_ICONS_FILE), "utf8")),
    ).toEqual(["UsersIcon"]);
  });

  it("writes an empty map when no module has a nav item", async () => {
    const dir = await projectWithInvoices(
      'export default { key: "invoices", nav: [] };\n',
    );
    await generate(dir);
    expect(await generatedNavIcons(dir)).toEqual({});
  });

  it("writes the same file when two modules swap their icons", async () => {
    const first = await projectWithInvoices(moduleSource("receipt"));
    await writeModule(first, "auth", moduleSource("users"));
    await generate(first);
    const second = await projectWithInvoices(moduleSource("users"));
    await writeModule(second, "auth", moduleSource("receipt"));
    await generate(second);
    expect(await readFile(join(second, NAV_ICONS_FILE), "utf8")).toBe(
      await readFile(join(first, NAV_ICONS_FILE), "utf8"),
    );
  });

  it("includes the icon of a module the project config turns off", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await writeFile(
      join(dir, "src/gato.config.ts"),
      "export default { modules: { invoices: { enabled: false } } };\n",
    );
    await generate(dir);
    expect(await generatedNavIcons(dir)).toEqual({ receipt: "ReceiptIcon" });
  });

  it("ignores a feature directory that is not registered", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await writeModule(dir, "drafts", moduleSource("recipt"));
    await generate(dir);
    expect(await generatedNavIcons(dir)).toEqual({ receipt: "ReceiptIcon" });
  });

  it("changes nothing on a second run and rewrites the file after it was deleted", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await generate(dir);
    expect((await generate(dir)).changed).toEqual([]);
    await rm(join(dir, NAV_ICONS_FILE));
    expect((await generate(dir)).changed).toEqual([NAV_ICONS_FILE]);
  });
});

describe("generate refuses a nav it cannot read", () => {
  it.each([
    ["a constant icon", "nav: [{ href: '/a', icon: ICON }]", CONSTANT_ICON],
    ["a constant nav", "nav: items", NOT_A_LIST],
    ["a spread in nav", "nav: [...items]", NOT_A_LIST],
  ])("%s, and changes no file", async (_case, nav, message) => {
    const dir = await projectWithInvoices(
      `export default { key: "invoices", ${nav} };\n`,
    );
    const before = await snapshotDir(dir, []);
    expect(await failureOf(dir)).toBe(message);
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it.each([
    [
      "a typed variable",
      'const m: ModuleDef = { nav: [{ icon: "users" }] };\nexport default m;\n',
    ],
    [
      "a variable passed to defineModule",
      'const m = { nav: [{ icon: "users" }] };\nexport default defineModule(m);\n',
    ],
  ])(
    "a module exported as %s, shows the form to write and changes no file",
    async (_case, source) => {
      const dir = await projectWithInvoices(source);
      const before = await snapshotDir(dir, []);
      const message = await failureOf(dir);
      expect(message).toContain("src/features/invoices/module.ts: ");
      expect(message).toContain("export default defineModule({ nav: [...] })");
      expect(message).not.toContain("write nav as a list");
      expect(await snapshotDir(dir, [])).toEqual(before);
    },
  );

  it("also without lucide-react installed", async () => {
    const dir = await copyMinimal();
    await addProjectModule(
      dir,
      "invoices",
      'export default { key: "invoices", nav: items };\n',
    );
    expect(await failureOf(dir)).toBe(NOT_A_LIST);
  });
});

describe("generate checks the icon names", () => {
  it("refuses an unknown name with the closest one and changes no file", async () => {
    const dir = await projectWithInvoices(moduleSource("recipt"));
    const before = await snapshotDir(dir, []);
    expect(await failureOf(dir)).toBe(UNKNOWN_RECIPT);
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it("keeps the files of an earlier run when a name becomes wrong", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await generate(dir);
    await addProjectModule(dir, "orders", moduleSource("box"));
    await writeModule(dir, "invoices", moduleSource("recipt"));
    const before = await snapshotDir(dir, []);
    expect(await failureOf(dir)).toBe(UNKNOWN_RECIPT);
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it("leaves out the suggestion when no name is close", async () => {
    const dir = await projectWithInvoices(moduleSource("zzzzzz"));
    expect(await failureOf(dir)).toBe(
      'src/features/invoices/module.ts: unknown icon "zzzzzz" in module invoices. All names: https://lucide.dev/icons',
    );
  });

  it("reports wrong names of two project modules in one error", async () => {
    const dir = await projectWithInvoices(moduleSource("recipt"));
    await addProjectModule(dir, "orders", moduleSource("zzzzzz"));
    expect((await failureOf(dir)).split("\n").sort()).toEqual([
      UNKNOWN_RECIPT,
      'src/features/orders/module.ts: unknown icon "zzzzzz" in module orders. All names: https://lucide.dev/icons',
    ]);
  });

  it.each(["constructor", "toString", "hasOwnProperty"])(
    "refuses %s, which every object has",
    async (name) => {
      const dir = await projectWithInvoices(moduleSource(name));
      expect(await failureOf(dir)).toContain(
        `src/features/invoices/module.ts: unknown icon "${name}" in module invoices.`,
      );
    },
  );

  it("refuses a name the project's own library does not have", async () => {
    const dir = await copyMinimal();
    await installLucide(dir, ["box", "users"]);
    await addProjectModule(dir, "invoices", moduleSource("webhook"));
    expect(await failureOf(dir)).toBe(
      'src/features/invoices/module.ts: unknown icon "webhook" in module invoices. All names: https://lucide.dev/icons',
    );
  });

  it("accepts a name only the project's own library has", async () => {
    const dir = await copyMinimal();
    await installLucide(dir, ["gato-paw"]);
    await addProjectModule(dir, "invoices", moduleSource("gato-paw"));
    await generate(dir);
    expect(await generatedNavIcons(dir)).toEqual({
      "gato-paw": "GatoPawIcon",
    });
  });

  it("without lucide-react writes the file unchecked and says so", async () => {
    const dir = await copyMinimal();
    await addProjectModule(dir, "invoices", moduleSource("recipt"));
    const result = await generate(dir);
    expect(result.changed).toContain(NAV_ICONS_FILE);
    expect(result.notes).toEqual([NOT_CHECKED_NOTE]);
    expect(await generatedNavIcons(dir)).toEqual({ recipt: "ReciptIcon" });
  });

  it("without lucide-react repeats the note when nothing changes", async () => {
    const dir = await copyMinimal();
    await addProjectModule(dir, "invoices", moduleSource("receipt"));
    await generate(dir);
    const second = await generate(dir);
    expect(second.changed).toEqual([]);
    expect(second.notes).toEqual([NOT_CHECKED_NOTE]);
  });
});

const EMPTY_LIST =
  "const dynamicIconImports = {};\nexport { dynamicIconImports as default };\n";
const RECEIPT_MJS_LIST = [
  "const dynamicIconImports = {",
  "  \"box\": () => import('./icons/box.mjs'),",
  "  \"receipt\": () => import('./icons/receipt.mjs')",
  "};",
  "",
  "export { dynamicIconImports as default };",
  "",
].join("\n");

describe("generate with the icon list of lucide-react 1.9 and newer", () => {
  it("refuses an unknown name and changes no file", async () => {
    const dir = await copyMinimal();
    await installLucidePackage(dir, {
      "dist/esm/dynamicIconImports.mjs": RECEIPT_MJS_LIST,
    });
    await addProjectModule(dir, "invoices", moduleSource("recipt"));
    const before = await snapshotDir(dir, []);
    expect(await failureOf(dir)).toBe(UNKNOWN_RECIPT);
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it("accepts a known name without a note", async () => {
    const dir = await copyMinimal();
    await installLucidePackage(dir, {
      "dist/esm/dynamicIconImports.mjs": RECEIPT_MJS_LIST,
    });
    await addProjectModule(dir, "invoices", moduleSource("receipt"));
    expect((await generate(dir)).notes).toEqual([]);
    expect(await generatedNavIcons(dir)).toEqual({ receipt: "ReceiptIcon" });
  });
});

describe("generate with a lucide-react that has no readable icon list", () => {
  it.each<
    [string, Record<string, string>, Record<string, unknown> | undefined]
  >([
    ["has neither file", {}, undefined],
    [
      "lists no name in both files",
      {
        "dist/esm/dynamicIconImports.js": EMPTY_LIST,
        "dist/esm/dynamicIconImports.mjs": EMPTY_LIST,
      },
      undefined,
    ],
    [
      "does not export its package.json",
      { "index.js": "module.exports = {};\n" },
      { exports: { ".": "./index.js" } },
    ],
  ])(
    "continues and does not ask for npm install when it %s",
    async (_case, files, packageJson) => {
      const dir = await copyMinimal();
      await installLucidePackage(dir, files, packageJson);
      await addProjectModule(dir, "invoices", moduleSource("recipt"));
      expect((await generate(dir)).notes).toEqual([NO_LIST_NOTE]);
      expect(await generatedNavIcons(dir)).toEqual({ recipt: "ReciptIcon" });
    },
  );
});

describe("generate with an icon the installed lucide-react does not have", () => {
  it("writes the import of a GatoJS module and adds a note", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await writeModule(dir, "demo", moduleSource("webhook"));
    const result = await generate(dir);
    expect(result.notes).toEqual([
      'Module "demo" uses the icon "webhook", which the installed lucide-react does not have. Run npm install.',
    ]);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      webhook: "WebhookIcon",
    });
  });

  it("does the same for a feature of a GatoJS module with another name", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await writeModule(dir, "auth", moduleSource("webhook"));
    const { notes } = await generate(dir);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain(
      'uses the icon "webhook", which the installed lucide-react does not have. Run npm install.',
    );
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      webhook: "WebhookIcon",
    });
  });

  it("names only the project module in the error when both have one", async () => {
    const dir = await projectWithInvoices(moduleSource("recipt"));
    await writeModule(dir, "demo", moduleSource("webhook"));
    const before = await snapshotDir(dir, []);
    expect(await failureOf(dir)).toBe(UNKNOWN_RECIPT);
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it("refuses it in a second feature of a project module", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    const statePath = join(dir, ".gato/state.json");
    await writeFile(
      statePath,
      (await readFile(statePath, "utf8")).replace(
        '"src/features/invoices/**"',
        '"src/features/invoices/**", "src/features/billing/**"',
      ),
    );
    await writeModule(dir, "billing", moduleSource("recipt"));
    expect(await failureOf(dir)).toBe(
      'src/features/billing/module.ts: unknown icon "recipt" in module billing. Did you mean "receipt"? All names: https://lucide.dev/icons',
    );
  });

  it("without lucide-react has only the note about names that were not checked", async () => {
    const dir = await copyMinimal();
    await writeModule(dir, "demo", moduleSource("webhook"));
    expect((await generate(dir)).notes).toEqual([NOT_CHECKED_NOTE]);
  });
});

const BILLING_MODULE = "src/features/billing/module.ts";
const UNKNOWN_BILLING =
  'src/features/billing/module.ts: unknown icon "recipt" in module billing. Did you mean "receipt"? All names: https://lucide.dev/icons';
const BILLING_NOTE =
  'Module "billing" uses the icon "recipt", which the installed lucide-react does not have. Run npm install.';

async function projectWithBilling(icon: string): Promise<string> {
  const dir = await projectWithInvoices(moduleSource("receipt"));
  await addGatoModule(dir, "billing", moduleSource(icon));
  return dir;
}

describe("generate with an ejected module.ts of a GatoJS module", () => {
  it("refuses an unknown icon and changes no file", async () => {
    const dir = await projectWithBilling("recipt");
    await markEjected(dir, BILLING_MODULE);
    const before = await snapshotDir(dir, []);
    expect(await failureOf(dir)).toBe(UNKNOWN_BILLING);
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it("refuses it in a feature of a GatoJS module with another name", async () => {
    const dir = await projectWithInvoices(moduleSource("receipt"));
    await writeModule(dir, "auth", moduleSource("recipt"));
    await markEjected(dir, "src/features/auth/module.ts");
    expect(await failureOf(dir)).toBe(
      'src/features/auth/module.ts: unknown icon "recipt" in module auth. Did you mean "receipt"? All names: https://lucide.dev/icons',
    );
  });

  it("reports it together with an unknown icon of a project module", async () => {
    const dir = await projectWithBilling("recipt");
    await writeModule(dir, "invoices", moduleSource("recipt"));
    await markEjected(dir, BILLING_MODULE);
    expect((await failureOf(dir)).split("\n").sort()).toEqual([
      UNKNOWN_BILLING,
      UNKNOWN_RECIPT,
    ]);
  });

  it("accepts a known icon without a note", async () => {
    const dir = await projectWithBilling("users");
    await markEjected(dir, BILLING_MODULE);
    expect((await generate(dir)).notes).toEqual([]);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      users: "UsersIcon",
    });
  });

  it("without lucide-react has only the note about names that were not checked", async () => {
    const dir = await copyMinimal();
    await addGatoModule(dir, "billing", moduleSource("recipt"));
    await markEjected(dir, BILLING_MODULE);
    expect((await generate(dir)).notes).toEqual([NOT_CHECKED_NOTE]);
  });

  it.each([
    ["a component of the module", "src/features/billing/components/card.tsx"],
    [
      "a file with the same name deeper in the module",
      "src/features/billing/components/module.ts",
    ],
    ["the module.ts of another module", "src/features/demo/module.ts"],
  ])("only adds a note when the ejected file is %s", async (_case, file) => {
    const dir = await projectWithBilling("recipt");
    await markEjected(dir, file);
    expect((await generate(dir)).notes).toEqual([BILLING_NOTE]);
    expect(await generatedNavIcons(dir)).toEqual({
      receipt: "ReceiptIcon",
      recipt: "ReciptIcon",
    });
  });
});
