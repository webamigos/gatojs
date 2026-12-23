import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import {
  evaluateNavIcons,
  installLucide,
  installLucidePackage,
  lucideImports,
} from "../../__tests__/nav-icons-kit.js";
import {
  iconExportName,
  iconSuggestion,
  readLucideNames,
  readNavIcons,
  renderNavIcons,
} from "../nav-icons.js";

const ICON_PROBLEM = {
  problem:
    'write the nav icon as a string, for example icon: "receipt" (gato generate reads it as text)',
};
const NAV_PROBLEM = {
  problem:
    "write nav as a list of objects in this file (gato generate reads the icons as text)",
};

const DEFINITION_PROBLEM = {
  problem: expect.stringContaining(
    "export default defineModule({ nav: [...] })",
  ),
};

const iconName = fc.stringMatching(/^[a-z][a-z0-9]{0,8}(-[a-z0-9]{1,6}){0,3}$/);

function moduleWith(nav: string): string {
  return `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  ${nav}
  routePrefixes: ["/invoices"],
});
`;
}

afterEach(async () => {
  await removeTempDirs();
});

describe("iconExportName", () => {
  it.each([
    ["users", "UsersIcon"],
    ["key-round", "KeyRoundIcon"],
    ["clock-3", "Clock3Icon"],
    ["grid-2x2", "Grid2x2Icon"],
    ["home", "HomeIcon"],
    ["arrow-down-01", "ArrowDown01Icon"],
    ["arrow-down-0-1", "ArrowDown01Icon"],
  ])("%s is exported as %s", (name, exported) => {
    expect(iconExportName(name)).toBe(exported);
  });
});

describe("readNavIcons", () => {
  it.each([
    [
      "double quotes",
      'nav: [{ href: "/a", labelKey: "nav", icon: "receipt", order: 1 }],',
    ],
    [
      "single quotes",
      "nav: [{ href: '/a', labelKey: 'nav', icon: 'receipt', order: 1 }],",
    ],
    ["no spaces", 'nav:[{href:"/a",labelKey:"nav",icon:"receipt",order:1}],'],
    [
      "one property per line",
      'nav: [\n    {\n      href: "/a",\n      icon:\n        "receipt",\n      order: 1,\n    },\n  ],',
    ],
  ])("reads the icon of a nav item written with %s", (_case, nav) => {
    expect(readNavIcons(moduleWith(nav))).toEqual({ icons: ["receipt"] });
  });

  it("reads the icons of all items in the order of the source", () => {
    expect(
      readNavIcons(
        moduleWith(
          'nav: [{ href: "/a", icon: "users", order: 1 }, { href: "/b", icon: "box", order: 2 }],',
        ),
      ),
    ).toEqual({ icons: ["users", "box"] });
  });

  it("returns no icons for an empty nav", () => {
    expect(readNavIcons(moduleWith("nav: [],"))).toEqual({ icons: [] });
  });

  it("returns no icons for a module without nav", () => {
    expect(readNavIcons('export default { key: "demo" };\n')).toEqual({
      icons: [],
    });
  });

  it.each([
    ["before nav", 'badge: { icon: "x" },\n  nav: [],'],
    ["after nav", 'nav: [],\n  badge: { icon: "x" },'],
    ["as a constant after nav", "nav: [],\n  badge: { icon: BADGE },"],
  ])("ignores an icon outside nav, %s", (_case, properties) => {
    expect(readNavIcons(moduleWith(properties))).toEqual({ icons: [] });
  });

  it.each([
    ["a line comment", '// icon: "x",'],
    ["a block comment", '/* icon: "x", */'],
    ["a line comment with a constant", "// icon: ICON,"],
    ["a line comment with a closing bracket", '// ], icon: "x"'],
    ["a block comment with an opening bracket", "/* [ { */"],
    ["a comment with an apostrophe", "// don't show it to members"],
    ["a block comment with a quote", '/* the 19" one */'],
  ])("reads only the real icon next to %s inside nav", (_case, comment) => {
    expect(
      readNavIcons(
        moduleWith(
          `nav: [\n    {\n      ${comment}\n      href: "/a",\n      icon: "receipt",\n    },\n  ],\n  badge: { icon: "y" },`,
        ),
      ),
    ).toEqual({ icons: ["receipt"] });
  });

  it("ignores a commented out item", () => {
    expect(
      readNavIcons(
        moduleWith('nav: [\n    // { href: "/a", icon: "x", order: 1 },\n  ],'),
      ),
    ).toEqual({ icons: [] });
  });

  it("ignores a commented out nav before the real one", () => {
    expect(
      readNavIcons(
        moduleWith(
          '// nav: [{ href: "/a", icon: "x" }],\n  nav: [{ href: "/a", icon: "receipt" }],',
        ),
      ),
    ).toEqual({ icons: ["receipt"] });
  });

  it.each([
    ["a closing bracket", 'labelKey: "a]b"'],
    ["an opening bracket", 'labelKey: "a[b"'],
    ["an escaped quote and a bracket", 'labelKey: "a\\"]b"'],
    ["an address with two slashes", 'href: "https://example.com/a"'],
    ["the text of an icon property", "labelKey: 'icon: \"x\"'"],
    ["the text of a nav property", 'labelKey: "nav: [ICON]"'],
  ])("is not confused by a string with %s", (_case, property) => {
    expect(
      readNavIcons(
        moduleWith(`nav: [{ ${property}, icon: "receipt", order: 1 }],`),
      ),
    ).toEqual({ icons: ["receipt"] });
  });

  it("does not take a longer property name for nav or icon", () => {
    expect(
      readNavIcons(
        moduleWith(
          'subnav: [{ icon: "x" }],\n  nav: [{ favicon: "y", icon: "receipt" }],',
        ),
      ),
    ).toEqual({ icons: ["receipt"] });
  });

  it.each([
    ["a constant", "icon: ICON"],
    ["a member of an object", "icon: icons.receipt"],
    ["a function call", 'icon: pick("receipt")'],
    ["a joined string", 'icon: "receipt" + SUFFIX'],
    ["a template with a value", "icon: `receipt-${kind}`"],
    ["a condition", 'icon: isNew ? "receipt" : "box"'],
    ["a shorthand property", "icon"],
    ["a property without a value", "icon:"],
  ])("reports an icon written as %s", (_case, property) => {
    expect(
      readNavIcons(
        moduleWith(
          `nav: [{ href: "/a", labelKey: "nav", ${property}, order: 1 }],`,
        ),
      ),
    ).toEqual(ICON_PROBLEM);
  });

  it("reports a constant icon next to an item with a plain one", () => {
    expect(
      readNavIcons(
        moduleWith(
          'nav: [{ href: "/a", icon: "receipt" }, { href: "/b", icon: ICON }],',
        ),
      ),
    ).toEqual(ICON_PROBLEM);
  });

  it.each([
    ["a constant", "nav: items,"],
    ["a shorthand property", "nav,"],
    ["a function call", "nav: buildNav(),"],
    ["a spread", "nav: [...items],"],
    [
      "a spread after a plain item",
      'nav: [{ href: "/a", icon: "receipt" }, ...items],',
    ],
    ["a list of constants", "nav: [homeItem],"],
    ["a list of function calls", 'nav: [navItem("receipt")],'],
    [
      "a list joined with another",
      'nav: [{ href: "/a", icon: "receipt" }].concat(items),',
    ],
  ])("reports nav written as %s", (_case, nav) => {
    expect(readNavIcons(moduleWith(nav))).toEqual(NAV_PROBLEM);
  });

  it.each([
    ["hides its icon in a spread", "{ ...base, order: 1 }"],
    ["is only a spread", "{ ...base }"],
    ["has no icon", '{ href: "/a", order: 1 }'],
    ["is empty", "{}"],
  ])("asks for an icon when a nav item %s", (_case, item) => {
    expect(readNavIcons(moduleWith(`nav: [${item}],`))).toEqual(ICON_PROBLEM);
  });

  it.each([
    [
      "a getter",
      'export default defineModule({ key: "a", get nav() { return items; } });',
    ],
    [
      "a computed key",
      'export default defineModule({ key: "a", ["nav"]: [{ href: "/a", icon: "users" }] });',
    ],
    [
      "a computed key in single quotes",
      "export default defineModule({ key: 'a', ['nav']: [] });",
    ],
    [
      "a spread without nav",
      'export default defineModule({ ...base, key: "a" });',
    ],
    [
      "a spread after nav",
      'export default defineModule({ nav: [{ href: "/a", icon: "users" }], ...base });',
    ],
    [
      "a spread after an empty nav",
      "export default defineModule({ nav: [], ...base });",
    ],
    [
      "a spread before and after nav",
      'export default defineModule({ ...base, nav: [{ href: "/a", icon: "users" }], ...more });',
    ],
    [
      "a spread after the icon of an item",
      'export default defineModule({ nav: [{ icon: "users", ...base }] });',
    ],
    [
      "a spread after the icon of the second item",
      'export default defineModule({ nav: [{ icon: "box" }, { icon: "users", ...base }] });',
    ],
    [
      "a spread after nav in a plain object",
      'export default { nav: [{ href: "/a", icon: "users" }], ...base };',
    ],
  ])("reports a module written with %s", (_case, source) => {
    expect(readNavIcons(`${source}\n`)).toEqual(NAV_PROBLEM);
  });

  it.each([
    ["a variable", "export default defineModule(m);"],
    ["a variable and a trailing comma", "export default defineModule(m,);"],
    [
      "a variable declared in the file",
      'const m = { key: "a", nav: [{ href: "/a", icon: "users" }] };\nexport default defineModule(m);',
    ],
    ["a variable and a type", "export default defineModule<ModuleDef>(m);"],
    [
      "a typed variable exported without defineModule",
      'const m: ModuleDef = { nav: [{ icon: "users" }] };\nexport default m;',
    ],
    [
      "a variable without a type exported without defineModule",
      'const m = { nav: [{ icon: "users" }] };\nexport default m;',
    ],
    [
      "a variable without nav exported without defineModule",
      'const m = { key: "a" };\nexport default m;',
    ],
    ["an imported variable", 'import m from "./m";\nexport default m;'],
    ["a function call", "export default defineModule(build());"],
    [
      "a variable exported as default in a list",
      'const m = { nav: [{ icon: "users" }] };\nexport { m as default };',
    ],
    ["the default export of another file", 'export { default } from "./m";'],
    ["missing in defineModule", "export default defineModule();"],
    ["not written yet", "export default"],
    [
      "an object passed to another function",
      'export default build({ nav: [{ icon: "users" }] });',
    ],
    [
      "one of two that are not exported as default",
      'defineModule({ nav: [{ icon: "users" }] });\ndefineModule({ nav: [{ icon: "box" }] });',
    ],
  ])(
    "asks for the object in defineModule when the module is %s",
    (_case, source) => {
      expect(readNavIcons(`${source}\n`)).toEqual(DEFINITION_PROBLEM);
    },
  );

  it.each([
    [
      "a default export of another file under a name",
      'export { default as Card } from "./card";\nexport default { nav: [{ icon: "users" }] };',
    ],
    [
      "the same on one line",
      'export { default as Card } from "./card"; export default { nav: [{ icon: "users" }] };',
    ],
    [
      "a default export of another file and defineModule",
      'export { default as Card } from "./card";\nexport default defineModule({ nav: [{ icon: "users" }] });',
    ],
    [
      "a default import under a name",
      'import { default as Card } from "./card";\nexport default { nav: [{ icon: "users" }] };',
    ],
    [
      "a property named default with its own nav",
      'const menus = { default: { nav: [{ icon: "x" }] } };\nexport default { nav: [{ icon: "users" }] };',
    ],
    [
      "a commented out default export",
      '// export default { nav: [{ icon: "x" }] };\nexport default { nav: [{ icon: "users" }] };',
    ],
  ])("reads the module after %s", (_case, source) => {
    expect(readNavIcons(`${source}\n`)).toEqual({ icons: ["users"] });
  });

  it.each([
    [
      "in a variable that is exported as default",
      'const m = defineModule({ nav: [{ icon: "users" }] });\nexport default m;',
    ],
    [
      "in a variable that is exported as default in a list",
      'const m = defineModule({ nav: [{ icon: "users" }] });\nexport { m as default };',
    ],
    [
      "after another one that is not exported",
      'const other = defineModule({ nav: [{ icon: "x" }] });\nexport default defineModule({ nav: [{ icon: "users" }] });',
    ],
    [
      "before another one that is not exported",
      'export default defineModule({ nav: [{ icon: "users" }] });\nconst other = defineModule({ nav: [{ icon: "x" }] });',
    ],
  ])("reads the exported module defined %s", (_case, source) => {
    expect(readNavIcons(`${source}\n`)).toEqual({ icons: ["users"] });
  });

  it.each([
    ["is empty", ""],
    ["has no default export", 'export const nav = [{ icon: "x" }];'],
    ["starts with a block and exports nothing", '{ nav: [{ icon: "x" }] }'],
    ["exports a number as default", "export default 5;"],
    ["exports a string as default", 'export default "users";'],
  ])("returns no icons for a file that %s", (_case, source) => {
    expect(readNavIcons(`${source}\n`)).toEqual({ icons: [] });
  });

  it("reads the module before a default export of another file under a name", () => {
    expect(
      readNavIcons(
        'export default { nav: [{ icon: "users" }] };\nexport { default as Card } from "./card";\n',
      ),
    ).toEqual({ icons: ["users"] });
  });

  it.each([
    [
      "a nav after a spread",
      'export default defineModule({ ...base, nav: [{ href: "/a", icon: "users" }] });',
    ],
    [
      "an icon after a spread",
      'export default defineModule({ nav: [{ ...base, icon: "users" }] });',
    ],
    [
      "spreads inside other properties",
      'export default defineModule({ nav: [{ icon: "users", meta: { ...a } }], roles: [...ROLES], permissions: { ...shared } });',
    ],
    [
      "a commented out spread after nav",
      'export default defineModule({ nav: [{ icon: "users" }], /* ...base */ });',
    ],
    [
      "a type argument",
      'export default defineModule<ModuleDef>({ nav: [{ icon: "users" }] });',
    ],
    [
      "a type argument after an object with its own nav",
      'const menu = { nav: [{ icon: "x" }] };\nexport default defineModule<ModuleDef>({ nav: [{ icon: "users" }] });',
    ],
    [
      "a nested type argument after an object with its own nav",
      'const menu = { nav: [{ icon: "x" }] };\nexport default defineModule<Extended<ModuleDef>>({ nav: [{ icon: "users" }] });',
    ],
    [
      "a function type as the type argument",
      'export default defineModule<() => ModuleDef>({ nav: [{ icon: "users" }] });',
    ],
    [
      "a type assertion before a type argument",
      'export default <ModuleDef>defineModule<ModuleDef>({ nav: [{ icon: "users" }] });',
    ],
    [
      "a type argument with an object type",
      'export default defineModule<ModuleDef & { nav: Item[] }>({ nav: [{ icon: "users" }] });',
    ],
    [
      "divisions around the icon",
      'export default defineModule({ nav: [{ order: 60 / 2, icon: "users", x: 4 / 2 }] });',
    ],
    [
      "divisions of a decimal and a group around the icon",
      'export default defineModule({ nav: [{ order: 1.5 / 2, icon: "users", x: (1 + 3) / 2 }] });',
    ],
    [
      "divisions around nav",
      'export default defineModule({ a: 60 / 2, nav: [{ icon: "users" }], b: 4 / 2 });',
    ],
    [
      "a regular expression with a quote and a bracket after a number",
      'export default defineModule({ nav: [{ order: 1, match: /["}\\]]/, icon: "users" }] });',
    ],
  ])("reads users from a module with %s", (_case, source) => {
    expect(readNavIcons(`${source}\n`)).toEqual({ icons: ["users"] });
  });

  it("returns no icons for a module object without nav and with a spread inside a property", () => {
    expect(
      readNavIcons(
        'export default defineModule({ key: "a", roles: [...ROLES] });\n',
      ),
    ).toEqual({ icons: [] });
  });

  test.prop([fc.uniqueArray(iconName, { maxLength: 6 }), fc.string()])(
    "returns every icon whatever text the labels hold",
    (names, label) => {
      const items = names.map(
        (name) =>
          `{ href: "/a", labelKey: ${JSON.stringify(label)}, icon: "${name}", order: 1 }`,
      );
      expect(readNavIcons(moduleWith(`nav: [${items.join(", ")}],`))).toEqual({
        icons: names,
      });
    },
  );
});

describe("renderNavIcons", () => {
  it("starts with the header of a generated file and types the map", () => {
    const source = renderNavIcons(["users"]);
    expect(source.split("\n")[0]).toBe(
      "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
    );
    expect(source).toContain('import type { LucideIcon } from "lucide-react";');
    expect(source).toContain(
      "export const navIcons: Readonly<Record<string, LucideIcon>> = {",
    );
    expect(source.endsWith("\n")).toBe(true);
  });

  it("maps each name to its lucide export", async () => {
    const source = renderNavIcons(["users", "key-round", "grid-2x2"]);
    expect(await evaluateNavIcons(source)).toEqual({
      "grid-2x2": "Grid2x2Icon",
      "key-round": "KeyRoundIcon",
      users: "UsersIcon",
    });
  });

  it("imports an icon used by two modules once", async () => {
    const source = renderNavIcons(["users", "users"]);
    expect(lucideImports(source)).toEqual(["UsersIcon"]);
    expect(await evaluateNavIcons(source)).toEqual({ users: "UsersIcon" });
  });

  it("imports two names of one export once and keeps both keys", async () => {
    const source = renderNavIcons(["arrow-down-01", "arrow-down-0-1"]);
    expect(lucideImports(source)).toEqual(["ArrowDown01Icon"]);
    expect(await evaluateNavIcons(source)).toEqual({
      "arrow-down-01": "ArrowDown01Icon",
      "arrow-down-0-1": "ArrowDown01Icon",
    });
  });

  it("without names renders an empty map and imports only the type", async () => {
    const source = renderNavIcons([]);
    expect(await evaluateNavIcons(source)).toEqual({});
    expect(source.match(/^import .*$/gm)).toEqual([
      'import type { LucideIcon } from "lucide-react";',
    ]);
  });

  it("writes the imports and the map of the published file", () => {
    expect(renderNavIcons(["webhook", "users", "key-round"])).toBe(
      [
        "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
        'import { KeyRoundIcon, UsersIcon, WebhookIcon } from "lucide-react";',
        'import type { LucideIcon } from "lucide-react";',
        "",
        "export const navIcons: Readonly<Record<string, LucideIcon>> = {",
        '  "key-round": KeyRoundIcon,',
        "  users: UsersIcon,",
        "  webhook: WebhookIcon,",
        "};",
        "",
      ].join("\n"),
    );
  });

  it("writes an empty map on one line", () => {
    expect(renderNavIcons([])).toBe(
      [
        "// generated by GatoJS — do not edit. Run: npm run gato -- generate",
        'import type { LucideIcon } from "lucide-react";',
        "",
        "export const navIcons: Readonly<Record<string, LucideIcon>> = {};",
        "",
      ].join("\n"),
    );
  });

  it("sorts the imports by export name, not by icon name", () => {
    expect(lucideImports(renderNavIcons(["clock", "clock-3"]))).toEqual([
      "Clock3Icon",
      "ClockIcon",
    ]);
  });

  it("sorts the names", async () => {
    expect(
      Object.keys(
        await evaluateNavIcons(renderNavIcons(["users", "box", "receipt"])),
      ),
    ).toEqual(["box", "receipt", "users"]);
  });

  test.prop([
    fc
      .uniqueArray(iconName, { minLength: 2, maxLength: 8 })
      .chain((names) =>
        fc.tuple(
          fc.constant(names),
          fc.shuffledSubarray(names, { minLength: names.length }),
        ),
      ),
  ])(
    "renders the same file for any order of the names",
    ([names, shuffled]) => {
      expect(renderNavIcons(shuffled)).toBe(renderNavIcons(names));
    },
  );
});

describe("iconSuggestion", () => {
  it.each([
    ["two letters swapped in a long name", "settigns", "settings"],
    ["one letter missing in a two-letter name", "bx", "box"],
  ])("suggests a name with %s", (_case, name, suggested) => {
    expect(iconSuggestion(name, new Set([suggested]))).toBe(
      ` Did you mean "${suggested}"?`,
    );
  });

  it.each([
    ["the last two letters are extra in a short name", "users", "use"],
    ["the library has no names", "users", undefined],
  ])("suggests nothing when %s", (_case, name, known) => {
    expect(
      iconSuggestion(name, new Set(known === undefined ? [] : [known])),
    ).toBe("");
  });

  it.each([
    ["the closest name", "wallets", ["ballet", "wallet"], "wallet"],
    ["the closest name", "wallets", ["wallet", "ballet"], "wallet"],
    ["the first of two equally close names", "boz", ["boy", "box"], "box"],
    ["the first of two equally close names", "boz", ["box", "boy"], "box"],
  ])("suggests %s for %s among %j", (_case, name, known, suggested) => {
    expect(iconSuggestion(name, new Set(known))).toBe(
      ` Did you mean "${suggested}"?`,
    );
  });
});

const NEW_LIST = [
  "const dynamicIconImports = {",
  "  \"alarm-check\": () => import('./icons/alarm-clock-check.mjs'),",
  "  \"receipt\": () => import('./icons/receipt.mjs')",
  "};",
  "",
].join("\n");
const OLD_LIST = [
  "const dynamicIconImports = {",
  "  \"users\": () => import('./icons/users.js'),",
  "};",
  "",
].join("\n");

describe("readLucideNames", () => {
  it("reads the names of the library installed in the project", async () => {
    const dir = await makeTempDir("gato-lucide-");
    await installLucide(dir, ["box", "grid-2x2", "arrow-down-0-1"]);
    const names = await readLucideNames(dir);
    expect([...(names ?? [])].sort()).toEqual([
      "arrow-down-0-1",
      "box",
      "grid-2x2",
    ]);
  });

  it("finds a library installed in a parent directory of the project", async () => {
    const root = await makeTempDir("gato-lucide-workspace-");
    await installLucide(root, ["box"]);
    const projectDir = join(root, "apps/web");
    await mkdir(projectDir, { recursive: true });
    expect([...((await readLucideNames(projectDir)) ?? [])]).toEqual(["box"]);
  });

  it("prefers the project's own library over the one of a parent directory", async () => {
    const root = await makeTempDir("gato-lucide-workspace-");
    await installLucide(root, ["box"]);
    const projectDir = join(root, "apps/web");
    await installLucide(projectDir, ["receipt"]);
    expect([...((await readLucideNames(projectDir)) ?? [])]).toEqual([
      "receipt",
    ]);
  });

  it("returns null when the library is not installed", async () => {
    expect(await readLucideNames(await makeTempDir("gato-lucide-"))).toBeNull();
  });

  it("returns null when the library lists no name", async () => {
    const dir = await makeTempDir("gato-lucide-");
    await installLucide(dir, []);
    expect(await readLucideNames(dir)).toBeNull();
  });

  it("returns null when the library has no list of names", async () => {
    const dir = await makeTempDir("gato-lucide-");
    await mkdir(join(dir, "node_modules/lucide-react"), { recursive: true });
    await writeFile(
      join(dir, "node_modules/lucide-react/package.json"),
      '{ "name": "lucide-react", "version": "9.9.9" }\n',
    );
    expect(await readLucideNames(dir)).toBeNull();
  });

  it.each([
    ["names without quotes", "  box: () => import('./icons/box.js'),"],
    ["names in single quotes", "  'box': () => import('./icons/box.js'),"],
    ["no spaces", '"box":()=>import("./icons/box.js"),'],
    ["a space before the colon", "  \"box\" : () => import('./icons/box.js'),"],
    [
      "a commented out name",
      "  // \"old-box\": () => import('./icons/old-box.js'),\n  \"box\": () => import('./icons/box.js'),",
    ],
  ])("reads the names from a list with %s", async (_case, entries) => {
    const dir = await makeTempDir("gato-lucide-");
    await installLucidePackage(dir, {
      "dist/esm/dynamicIconImports.js": `const dynamicIconImports = {\n${entries}\n};\n`,
    });
    expect([...((await readLucideNames(dir)) ?? [])]).toEqual(["box"]);
  });

  it("fails when the list of names cannot be read", async () => {
    const dir = await makeTempDir("gato-lucide-");
    await installLucidePackage(dir);
    await mkdir(
      join(dir, "node_modules/lucide-react/dist/esm/dynamicIconImports.mjs"),
      { recursive: true },
    );
    await expect(readLucideNames(dir)).rejects.toMatchObject({
      code: "EISDIR",
    });
  });

  it("fails when the package.json of the library is broken", async () => {
    const dir = await makeTempDir("gato-lucide-");
    await installLucidePackage(dir);
    await writeFile(
      join(dir, "node_modules/lucide-react/package.json"),
      "{ broken",
    );
    await expect(readLucideNames(dir)).rejects.toThrow("package.json");
  });

  it.each([
    [
      ".mjs without a .js file",
      { "dist/esm/dynamicIconImports.mjs": NEW_LIST },
      ["alarm-check", "receipt"],
    ],
    [
      ".mjs next to a .js file without names",
      {
        "dist/esm/dynamicIconImports.js": "module.exports = {};\n",
        "dist/esm/dynamicIconImports.mjs": NEW_LIST,
      },
      ["alarm-check", "receipt"],
    ],
    [
      ".js next to a .mjs file without names",
      {
        "dist/esm/dynamicIconImports.js": OLD_LIST,
        "dist/esm/dynamicIconImports.mjs": "export default {};\n",
      },
      ["users"],
    ],
  ])("reads the names from %s", async (_case, files, expected) => {
    const dir = await makeTempDir("gato-lucide-");
    await installLucidePackage(dir, files);
    expect([...((await readLucideNames(dir)) ?? [])].sort()).toEqual(expected);
  });
});
