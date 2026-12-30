import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseExtensionPointsFile,
  readExtensionPoints,
  renderExtensionPointsMarkdown,
  renderExtensionPointsTs,
} from "../extension-points.js";
import type { ExtensionPointCatalog } from "../extension-points.js";

const tmpDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function project(files: Record<string, unknown>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-extension-points-"));
  tmpDirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(
      join(dir, path),
      typeof content === "string" ? content : JSON.stringify(content, null, 2),
    );
  }
  return dir;
}

const DEMO_FILE = "src/features/demo/extension-points.json";
const APP_FILE = "src/shared/lib/modules/extension-points.json";
const DEMO_PATH_PREFIX = /^src\/features\/demo\/extension-points\.json: /;
const APP_PATH_PREFIX = /^src\/shared\/lib\/modules\/extension-points\.json: /;

const EMPTY: ExtensionPointCatalog = {
  modules: [],
  navItems: [],
  slots: [],
  components: [],
  events: [],
  commands: [],
  authPaths: [],
  permissions: [],
  jobs: [],
  schedules: [],
  mail: [],
  emails: [],
  devtoolsTabs: [],
  mcpTools: [],
};

const DESCRIPTION_160 =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostr.";
const DESCRIPTION_161 = `${DESCRIPTION_160}x`;

describe("readExtensionPoints", () => {
  it("lists the module row, the nav item and the slot of a dashboard feature", async () => {
    const dir = await project({
      "src/features/dashboard/extension-points.json": {
        stability: "stable",
        description: "Dashboard page and its sections",
        nav: {
          "dashboard.home": {
            stability: "stable",
            description: "Dashboard link in the sidebar",
          },
        },
        slots: {
          "dashboard.sections": {
            stability: "stable",
            description: "Sections",
          },
        },
      },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "dashboard", hasModuleTs: true }]),
    ).resolves.toEqual({
      ...EMPTY,
      modules: [
        {
          key: "dashboard",
          module: "dashboard",
          stability: "stable",
          description: "Dashboard page and its sections",
        },
      ],
      navItems: [
        {
          key: "dashboard.home",
          module: "dashboard",
          stability: "stable",
          description: "Dashboard link in the sidebar",
        },
      ],
      slots: [
        {
          key: "dashboard.sections",
          module: "dashboard",
          stability: "stable",
          description: "Sections",
        },
      ],
    });
  });

  it("maps every file key to its catalog kind, nav to navItems and the rest by name", async () => {
    const point = (description: string) => ({
      stability: "experimental",
      description,
    });
    const dir = await project({
      [DEMO_FILE]: {
        nav: { "demo.nav": point("N") },
        slots: { "demo.slot": point("S") },
        components: { "demo.component": point("C") },
        events: { "demo.event": point("E") },
        commands: { "demo.command": point("K") },
        authPaths: { "/organization/create": point("A") },
        permissions: { "demo.permission": point("P") },
        jobs: { "demo.job": point("J") },
        schedules: { "demo.schedule": point("H") },
        mail: { "demo.mail": point("M") },
        emails: { "demo.email": point("L") },
        devtoolsTabs: { "demo.tab": point("T") },
        mcpTools: { "demo.tool": point("O") },
      },
    });
    const row = (key: string, description: string) => ({
      key,
      module: "demo",
      stability: "experimental",
      description,
    });
    await expect(
      readExtensionPoints(dir, [{ name: "demo", hasModuleTs: false }]),
    ).resolves.toEqual({
      modules: [],
      navItems: [row("demo.nav", "N")],
      slots: [row("demo.slot", "S")],
      components: [row("demo.component", "C")],
      events: [row("demo.event", "E")],
      commands: [row("demo.command", "K")],
      authPaths: [row("/organization/create", "A")],
      permissions: [row("demo.permission", "P")],
      jobs: [row("demo.job", "J")],
      schedules: [row("demo.schedule", "H")],
      mail: [row("demo.mail", "M")],
      emails: [row("demo.email", "L")],
      devtoolsTabs: [row("demo.tab", "T")],
      mcpTools: [row("demo.tool", "O")],
    });
  });

  it("reads jobs and schedules from a feature file and from the app file", async () => {
    const dir = await project({
      "src/features/invoices/extension-points.json": {
        jobs: {
          "invoices.render-pdf": {
            stability: "experimental",
            description: "Render an invoice PDF",
          },
        },
        schedules: {
          "invoices.nightly": {
            stability: "stable",
            description: "Nightly invoice run",
          },
        },
      },
      [APP_FILE]: {
        jobs: {
          "app.cleanup": { stability: "stable", description: "Cleanup" },
        },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "invoices", hasModuleTs: false },
    ]);
    expect(catalog.jobs).toEqual([
      {
        key: "app.cleanup",
        module: "app",
        stability: "stable",
        description: "Cleanup",
      },
      {
        key: "invoices.render-pdf",
        module: "invoices",
        stability: "experimental",
        description: "Render an invoice PDF",
      },
    ]);
    expect(catalog.schedules).toEqual([
      {
        key: "invoices.nightly",
        module: "invoices",
        stability: "stable",
        description: "Nightly invoice run",
      },
    ]);
  });

  it("rejects a job entry without a description, naming the path", async () => {
    const dir = await project({
      [DEMO_FILE]: { jobs: { "demo.job": { stability: "stable" } } },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "demo", hasModuleTs: false }]),
    ).rejects.toThrow(DEMO_PATH_PREFIX);
  });

  it("sorts rows of features zeta and alpha by key, not by the registry order", async () => {
    const dir = await project({
      "src/features/zeta/extension-points.json": {
        stability: "stable",
        description: "Zeta",
        events: {
          "zeta.b": { stability: "stable", description: "B" },
          "zeta.a": { stability: "stable", description: "A" },
        },
      },
      "src/features/alpha/extension-points.json": {
        stability: "stable",
        description: "Alpha",
        events: { "alpha.a": { stability: "stable", description: "A" } },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "zeta", hasModuleTs: true },
      { name: "alpha", hasModuleTs: true },
    ]);
    expect(catalog.events.map((row) => row.key)).toEqual([
      "alpha.a",
      "zeta.a",
      "zeta.b",
    ]);
    expect(catalog.modules.map((row) => row.key)).toEqual(["alpha", "zeta"]);
  });

  it("orders keys by code point: users.table.columns before users.table.row-actions and a.B before a.a", async () => {
    const point = { stability: "stable", description: "x" };
    const dir = await project({
      [DEMO_FILE]: {
        slots: {
          "users.table.row-actions": point,
          "users.table.columns": point,
        },
        events: { "a.a": point, "a.B": point },
        commands: { a_b: point, "a.b": point, "a-b": point },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "demo", hasModuleTs: false },
    ]);
    expect(catalog.slots.map((row) => row.key)).toEqual([
      "users.table.columns",
      "users.table.row-actions",
    ]);
    expect(catalog.events.map((row) => row.key)).toEqual(["a.B", "a.a"]);
    expect(catalog.commands.map((row) => row.key)).toEqual([
      "a-b",
      "a.b",
      "a_b",
    ]);
  });

  it("breaks a tie on the same key by module", async () => {
    const point = { stability: "stable", description: "x" };
    const dir = await project({
      "src/features/zeta/extension-points.json": {
        slots: { "shared.panel": point },
      },
      "src/features/alpha/extension-points.json": {
        slots: { "shared.panel": point },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "zeta", hasModuleTs: false },
      { name: "alpha", hasModuleTs: false },
    ]);
    expect(catalog.slots.map((row) => row.module)).toEqual(["alpha", "zeta"]);
  });

  it("gives a feature with module.ts and no file an experimental module row with description -", async () => {
    const dir = await project({});
    await expect(
      readExtensionPoints(dir, [{ name: "notes", hasModuleTs: true }]),
    ).resolves.toEqual({
      ...EMPTY,
      modules: [
        {
          key: "notes",
          module: "notes",
          stability: "experimental",
          description: "-",
        },
      ],
    });
  });

  it("gives a feature whose file lacks the top-level fields an experimental module row with description -", async () => {
    const dir = await project({
      "src/features/notes/extension-points.json": {
        slots: { "notes.panel": { stability: "stable", description: "Panel" } },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "notes", hasModuleTs: true },
    ]);
    expect(catalog.modules).toEqual([
      {
        key: "notes",
        module: "notes",
        stability: "experimental",
        description: "-",
      },
    ]);
  });

  it("lists the points of a feature without module.ts but gives it no module row", async () => {
    const dir = await project({
      [DEMO_FILE]: {
        stability: "stable",
        description: "Demo",
        events: { "demo.done": { stability: "stable", description: "Done" } },
      },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "demo", hasModuleTs: false }]),
    ).resolves.toEqual({
      ...EMPTY,
      events: [
        {
          key: "demo.done",
          module: "demo",
          stability: "stable",
          description: "Done",
        },
      ],
    });
  });

  it("lists a slot of the app file under module app without an app module row", async () => {
    const dir = await project({
      [APP_FILE]: {
        slots: {
          "app.header.actions": {
            stability: "stable",
            description: "Header actions",
          },
        },
      },
    });
    await expect(readExtensionPoints(dir, [])).resolves.toEqual({
      ...EMPTY,
      slots: [
        {
          key: "app.header.actions",
          module: "app",
          stability: "stable",
          description: "Header actions",
        },
      ],
    });
  });

  it("returns an empty catalog without features and without the app file", async () => {
    const dir = await project({});
    await expect(readExtensionPoints(dir, [])).resolves.toEqual(EMPTY);
  });

  it.each([
    ["description", { description: "App" }],
    ["stability", { stability: "stable" }],
  ])(
    "rejects a top-level %s in the app file with the file path first",
    async (_field, topLevel) => {
      const dir = await project({ [APP_FILE]: { ...topLevel, slots: {} } });
      await expect(readExtensionPoints(dir, [])).rejects.toThrow(
        APP_PATH_PREFIX,
      );
    },
  );

  it.each([
    ["invalid JSON text", '{ "slots": '],
    ["an unknown top-level field", '{ "hooks": {} }'],
    [
      "the catalog kind name navItems instead of nav",
      '{ "navItems": { "demo.home": { "stability": "stable", "description": "Home" } } }',
    ],
    [
      "a modules field",
      '{ "modules": { "demo": { "stability": "stable", "description": "Demo" } } }',
    ],
    [
      "an unknown point field",
      '{ "slots": { "demo.panel": { "stability": "stable", "description": "Panel", "label": "x" } } }',
    ],
    [
      "stability beta",
      '{ "slots": { "demo.panel": { "stability": "beta", "description": "Panel" } } }',
    ],
    [
      "a missing stability",
      '{ "slots": { "demo.panel": { "description": "Panel" } } }',
    ],
    [
      "a missing description",
      '{ "slots": { "demo.panel": { "stability": "stable" } } }',
    ],
    [
      "an empty description",
      '{ "slots": { "demo.panel": { "stability": "stable", "description": "" } } }',
    ],
    [
      "a description with |",
      '{ "slots": { "demo.panel": { "stability": "stable", "description": "a | b" } } }',
    ],
    [
      "a description with a newline",
      '{ "slots": { "demo.panel": { "stability": "stable", "description": "a\\nb" } } }',
    ],
    [
      "a description of 161 characters",
      `{ "slots": { "demo.panel": { "stability": "stable", "description": "${DESCRIPTION_161}" } } }`,
    ],
    [
      "a description that is not a string",
      '{ "slots": { "demo.panel": { "stability": "stable", "description": 5 } } }',
    ],
    ["a point that is not an object", '{ "slots": { "demo.panel": "Panel" } }'],
    ["a kind that is an array", '{ "slots": [] }'],
    [
      "a top-level stability beta",
      '{ "stability": "beta", "description": "Demo" }',
    ],
    [
      "an empty top-level description",
      '{ "stability": "stable", "description": "" }',
    ],
    ["a file that is an array", "[]"],
  ])(
    "rejects %s with the repo-relative file path first",
    async (_case, text) => {
      const dir = await project({ [DEMO_FILE]: text });
      await expect(
        readExtensionPoints(dir, [{ name: "demo", hasModuleTs: true }]),
      ).rejects.toThrow(DEMO_PATH_PREFIX);
    },
  );

  it("rejects a feature whose extension-points.json is a directory instead of treating it as absent", async () => {
    const dir = await project({});
    await mkdir(join(dir, DEMO_FILE), { recursive: true });
    await expect(
      readExtensionPoints(dir, [{ name: "demo", hasModuleTs: true }]),
    ).rejects.toThrow(/EISDIR/);
  });

  it("names the description rule after the path for a description with |", async () => {
    const dir = await project({
      [DEMO_FILE]:
        '{ "slots": { "demo.panel": { "stability": "stable", "description": "a | b" } } }',
    });
    await expect(
      readExtensionPoints(dir, [{ name: "demo", hasModuleTs: true }]),
    ).rejects.toThrow(/description: must not contain/);
  });

  it("accepts a description of 160 characters unchanged", async () => {
    const dir = await project({
      [DEMO_FILE]: {
        slots: {
          "demo.panel": { stability: "stable", description: DESCRIPTION_160 },
        },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "demo", hasModuleTs: false },
    ]);
    expect(catalog.slots).toEqual([
      {
        key: "demo.panel",
        module: "demo",
        stability: "stable",
        description: DESCRIPTION_160,
      },
    ]);
  });

  const FEATURES = ["alpha", "beta", "gamma"];

  test.prop(
    [
      fc.uniqueArray(
        fc.tuple(
          fc.stringMatching(/^[A-Za-z0-9._-]{1,8}$/),
          fc.constantFrom(...FEATURES),
        ),
        { selector: ([key]) => key, maxLength: 12 },
      ),
      fc.shuffledSubarray(FEATURES, { minLength: 3, maxLength: 3 }),
    ],
    { numRuns: 30 },
  )(
    "lists every event once, in code point order, whatever the feature order",
    async (points, featureOrder) => {
      const files: Record<string, unknown> = {};
      for (const feature of FEATURES) {
        files[`src/features/${feature}/extension-points.json`] = {
          events: Object.fromEntries(
            points
              .filter(([, owner]) => owner === feature)
              .map(([key]) => [key, { stability: "stable", description: "d" }]),
          ),
        };
      }
      const dir = await project(files);
      const catalog = await readExtensionPoints(
        dir,
        featureOrder.map((name) => ({ name, hasModuleTs: false })),
      );
      const keys = catalog.events.map((row) => row.key);
      for (let index = 1; index < keys.length; index++) {
        const previous = keys[index - 1];
        const current = keys[index];
        expect(previous < current || previous === current).toBe(true);
      }
      expect(
        new Map(catalog.events.map((row) => [row.key, row.module])),
      ).toEqual(new Map(points));
      expect(keys).toHaveLength(points.length);
    },
  );
});

const TS_HEADER = [
  "// generated by GatoJS — do not edit. Run: npx gato generate",
  'export type ExtensionPointStability = "stable" | "experimental";',
  "",
  "export interface ExtensionPoint {",
  "  key: string;",
  "  module: string;",
  "  stability: ExtensionPointStability;",
  "  description: string;",
  "  webhook?: true;",
  "  webhookDeprecated?: string;",
  "}",
  "",
  "export const extensionPoints = {",
];

const TS_SATISFIES =
  "} as const satisfies Record<string, readonly ExtensionPoint[]>;";

describe("renderExtensionPointsTs", () => {
  it("renders an empty catalog with every list empty and every union never", () => {
    expect(renderExtensionPointsTs(EMPTY)).toBe(
      [
        ...TS_HEADER,
        "  modules: [],",
        "  navItems: [],",
        "  slots: [],",
        "  components: [],",
        "  events: [],",
        "  commands: [],",
        "  authPaths: [],",
        "  permissions: [],",
        "  jobs: [],",
        "  schedules: [],",
        "  mail: [],",
        "  emails: [],",
        "  devtoolsTabs: [],",
        "  mcpTools: [],",
        TS_SATISFIES,
        "",
        "export type ModuleKey = never;",
        "export type NavItemId = never;",
        "export type SlotId = never;",
        "export type ComponentHandle = never;",
        "export type EventName = never;",
        "export type CommandKey = never;",
        "export type PermissionKey = never;",
        "export type JobName = never;",
        "export type ScheduleId = never;",
        "export type MailPoint = never;",
        "export type EmailTemplateId = never;",
        "",
      ].join("\n"),
    );
  });

  it("renders two events as rows and as the EventName union", () => {
    expect(
      renderExtensionPointsTs({
        ...EMPTY,
        events: [
          {
            key: "a.x",
            module: "a",
            stability: "stable",
            description: "A happened",
          },
          {
            key: "b.y",
            module: "b",
            stability: "experimental",
            description: "B happened",
          },
        ],
      }),
    ).toBe(
      [
        ...TS_HEADER,
        "  modules: [],",
        "  navItems: [],",
        "  slots: [],",
        "  components: [],",
        "  events: [",
        '    { key: "a.x", module: "a", stability: "stable", description: "A happened" },',
        '    { key: "b.y", module: "b", stability: "experimental", description: "B happened" },',
        "  ],",
        "  commands: [],",
        "  authPaths: [],",
        "  permissions: [],",
        "  jobs: [],",
        "  schedules: [],",
        "  mail: [],",
        "  emails: [],",
        "  devtoolsTabs: [],",
        "  mcpTools: [],",
        TS_SATISFIES,
        "",
        "export type ModuleKey = never;",
        "export type NavItemId = never;",
        "export type SlotId = never;",
        "export type ComponentHandle = never;",
        'export type EventName = "a.x" | "b.y";',
        "export type CommandKey = never;",
        "export type PermissionKey = never;",
        "export type JobName = never;",
        "export type ScheduleId = never;",
        "export type MailPoint = never;",
        "export type EmailTemplateId = never;",
        "",
      ].join("\n"),
    );
  });

  it("puts each kind into its own list and union, auth paths into no union", () => {
    const row = (key: string) => ({
      key,
      module: "m",
      stability: "stable" as const,
      description: "d",
    });
    expect(
      renderExtensionPointsTs({
        modules: [row("m")],
        navItems: [row("m.nav")],
        slots: [row("m.slot")],
        components: [row("m.component")],
        events: [row("m.event")],
        commands: [row("m.command")],
        authPaths: [row("/organization/create")],
        permissions: [row("m.permission")],
        jobs: [row("m.job")],
        schedules: [row("m.schedule")],
        mail: [row("m.mail")],
        emails: [row("m.email")],
        devtoolsTabs: [row("m.tab")],
        mcpTools: [row("m.tool")],
      }),
    ).toBe(
      [
        ...TS_HEADER,
        "  modules: [",
        '    { key: "m", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  navItems: [",
        '    { key: "m.nav", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  slots: [",
        '    { key: "m.slot", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  components: [",
        '    { key: "m.component", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  events: [",
        '    { key: "m.event", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  commands: [",
        '    { key: "m.command", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  authPaths: [",
        '    { key: "/organization/create", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  permissions: [",
        '    { key: "m.permission", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  jobs: [",
        '    { key: "m.job", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  schedules: [",
        '    { key: "m.schedule", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  mail: [",
        '    { key: "m.mail", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  emails: [",
        '    { key: "m.email", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  devtoolsTabs: [",
        '    { key: "m.tab", module: "m", stability: "stable", description: "d" },',
        "  ],",
        "  mcpTools: [",
        '    { key: "m.tool", module: "m", stability: "stable", description: "d" },',
        "  ],",
        TS_SATISFIES,
        "",
        'export type ModuleKey = "m";',
        'export type NavItemId = "m.nav";',
        'export type SlotId = "m.slot";',
        'export type ComponentHandle = "m.component";',
        'export type EventName = "m.event";',
        'export type CommandKey = "m.command";',
        'export type PermissionKey = "m.permission";',
        'export type JobName = "m.job";',
        'export type ScheduleId = "m.schedule";',
        'export type MailPoint = "m.mail";',
        'export type EmailTemplateId = "m.email";',
        "",
      ].join("\n"),
    );
  });

  it("renders a job and a schedule as rows and as the JobName and ScheduleId unions", () => {
    const lines = renderExtensionPointsTs({
      ...EMPTY,
      jobs: [
        {
          key: "invoices.render-pdf",
          module: "invoices",
          stability: "experimental",
          description: "Render a PDF",
        },
      ],
      schedules: [
        {
          key: "invoices.nightly",
          module: "invoices",
          stability: "stable",
          description: "Nightly run",
        },
      ],
    }).split("\n");
    expect(lines).toContain('export type JobName = "invoices.render-pdf";');
    expect(lines).toContain('export type ScheduleId = "invoices.nightly";');
    const jobsAt = lines.indexOf("  jobs: [");
    expect(lines.slice(jobsAt, jobsAt + 6)).toEqual([
      "  jobs: [",
      '    { key: "invoices.render-pdf", module: "invoices", stability: "experimental", description: "Render a PDF" },',
      "  ],",
      "  schedules: [",
      '    { key: "invoices.nightly", module: "invoices", stability: "stable", description: "Nightly run" },',
      "  ],",
    ]);
    expect(lines[jobsAt - 1]).toBe("  permissions: [],");
    expect(lines[jobsAt + 6]).toBe("  mail: [],");
    expect(lines[jobsAt + 7]).toBe("  emails: [],");
    expect(lines[jobsAt + 8]).toBe("  devtoolsTabs: [],");
    expect(lines[jobsAt + 9]).toBe("  mcpTools: [],");
    expect(lines[jobsAt + 10]).toBe(TS_SATISFIES);
  });

  it("joins two job names into one union", () => {
    const ts = renderExtensionPointsTs({
      ...EMPTY,
      jobs: [
        { key: "a.x", module: "a", stability: "stable", description: "d" },
        { key: "b.y", module: "b", stability: "stable", description: "d" },
      ],
    });
    expect(ts.split("\n")).toContain('export type JobName = "a.x" | "b.y";');
    expect(ts.split("\n")).toContain("export type ScheduleId = never;");
  });

  it("escapes a quote and a backslash in a description as JSON", () => {
    const ts = renderExtensionPointsTs({
      ...EMPTY,
      slots: [
        {
          key: "demo.panel",
          module: "demo",
          stability: "stable",
          description: 'Say "hi" \\ bye',
        },
      ],
    });
    expect(ts.split("\n")).toContain(
      '    { key: "demo.panel", module: "demo", stability: "stable", description: "Say \\"hi\\" \\\\ bye" },',
    );
  });
});

const MD_INTRO = [
  "<!-- generated by GatoJS — do not edit. Run: npx gato generate -->",
  "# Extension points",
  "",
  "Change GatoJS behaviour through these keys, not by editing Gato files (skill: `.agents/skills/gato-extend/SKILL.md`). A `stable` key changes only with a `gatoFormat` bump and a release note naming the old and new key; an `experimental` key can change in any release. Labels and descriptions live in each module's `extension-points.json`.",
  "",
];

const TABLE_HEAD = [
  "| Key | Module | Label | Description |",
  "| --- | --- | --- | --- |",
];

function beforeJobs(markdown: string): string {
  return markdown.split("\n## Jobs\n")[0];
}

function fromJobs(markdown: string): string[] {
  const lines = markdown.split("\n");
  return lines.slice(lines.indexOf("## Jobs"));
}

describe("renderExtensionPointsMarkdown", () => {
  it("renders every section of an empty catalog in order with _None._", () => {
    expect(beforeJobs(renderExtensionPointsMarkdown(EMPTY))).toBe(
      [
        ...MD_INTRO,
        "## Modules",
        "",
        "Configure under `modules.<key>` in `src/gato.config.ts`.",
        "",
        "_None._",
        "",
        "## Nav items",
        "",
        "Reorder or hide under `modules.<module>.nav`, or put in a group under `navGroups`, in `src/gato.config.ts`.",
        "",
        "_None._",
        "",
        "## Slots",
        "",
        "Contribute from `slots.ts` or `client-slots.ts`; reorder or remove contributions under `modules.<module>.slots`.",
        "",
        "_None._",
        "",
        "## Component handles",
        "",
        "Replace or wrap from `components.ts` or in `src/gato.components.ts`.",
        "",
        "_None._",
        "",
        "## Events",
        "",
        "Subscribe from `subscribers.ts`; subscribers run after the operation succeeded.",
        "",
        "_None._",
        "",
        "## Commands",
        "",
        "Add `before` hooks from `command-hooks.ts`.",
        "",
        "_None._",
        "",
        "## Better-auth paths",
        "",
        "Not GatoJS commands: hook them with a `before` or `after` hook in your module's `auth.ts` plugin.",
        "",
        "_None._",
        "",
        "## Permissions",
        "",
        "Check with `can(context, key)` or `requirePermission(key)`; change default roles under `modules.<module>.permissions`; add organization roles under `organizationRoles`.",
        "",
        "_None._",
        "",
      ].join("\n"),
    );
    expect(fromJobs(renderExtensionPointsMarkdown(EMPTY))).toEqual([
      "## Jobs",
      "",
      expect.stringMatching(/\S/),
      "",
      "_None._",
      "",
      "## Schedules",
      "",
      expect.stringMatching(/\S/),
      "",
      "_None._",
      "",
      "## Mail",
      "",
      "Send with `sendEmail` from `@/shared/lib/mail`; keep templates in your module's `emails/` directory.",
      "",
      "_None._",
      "",
      "## Email templates",
      "",
      "Replace under `modules.<module>.emails` in `src/gato.config.ts` with `overrideEmail`.",
      "",
      "_None._",
      "",
      "## Messages",
      "",
      "Override any message of core and modules per locale in `src/gato.messages.ts` with `defineMessageOverrides`; keys live in `src/app/messages/` and `src/features/<module>/i18n/`. Email copy is under `<module>.emails.<name>`.",
      "",
      "## Locales",
      "",
      "A project's languages are the `locales` and `defaultLocale` in `.gato/state.json`, a BCP 47 language code with an optional region (such as `de`, `pt-BR`, `es-419`). Change them with `npx gato locales <codes> [--default <code>]`; `npx gato locales fill <code>` copies missing keys from English.",
      "",
      "## Dev console tabs",
      "",
      expect.stringMatching(/\S/),
      "",
      "_None._",
      "",
      "## MCP tools",
      "",
      expect.stringMatching(/\S/),
      "",
      "_None._",
      "",
    ]);
  });

  it("renders tables for filled kinds and _None._ for the empty ones", () => {
    expect(
      renderExtensionPointsMarkdown({
        ...EMPTY,
        modules: [
          {
            key: "account",
            module: "account",
            stability: "stable",
            description: "Account page",
          },
        ],
        authPaths: [
          {
            key: "/organization/create",
            module: "organizations",
            stability: "stable",
            description: "Create an organization",
          },
        ],
        permissions: [
          {
            key: "uploads.delete-others",
            module: "uploads",
            stability: "stable",
            description: "Delete files of others",
          },
          {
            key: "uploads.view",
            module: "uploads",
            stability: "experimental",
            description: "See files",
          },
        ],
      }).split("\n## Jobs\n")[0],
    ).toBe(
      [
        ...MD_INTRO,
        "## Modules",
        "",
        "Configure under `modules.<key>` in `src/gato.config.ts`.",
        "",
        ...TABLE_HEAD,
        "| `account` | account | stable | Account page |",
        "",
        "## Nav items",
        "",
        "Reorder or hide under `modules.<module>.nav`, or put in a group under `navGroups`, in `src/gato.config.ts`.",
        "",
        "_None._",
        "",
        "## Slots",
        "",
        "Contribute from `slots.ts` or `client-slots.ts`; reorder or remove contributions under `modules.<module>.slots`.",
        "",
        "_None._",
        "",
        "## Component handles",
        "",
        "Replace or wrap from `components.ts` or in `src/gato.components.ts`.",
        "",
        "_None._",
        "",
        "## Events",
        "",
        "Subscribe from `subscribers.ts`; subscribers run after the operation succeeded.",
        "",
        "_None._",
        "",
        "## Commands",
        "",
        "Add `before` hooks from `command-hooks.ts`.",
        "",
        "_None._",
        "",
        "## Better-auth paths",
        "",
        "Not GatoJS commands: hook them with a `before` or `after` hook in your module's `auth.ts` plugin.",
        "",
        ...TABLE_HEAD,
        "| `/organization/create` | organizations | stable | Create an organization |",
        "",
        "## Permissions",
        "",
        "Check with `can(context, key)` or `requirePermission(key)`; change default roles under `modules.<module>.permissions`; add organization roles under `organizationRoles`.",
        "",
        ...TABLE_HEAD,
        "| `uploads.delete-others` | uploads | stable | Delete files of others |",
        "| `uploads.view` | uploads | experimental | See files |",
        "",
      ].join("\n"),
    );
  });

  it("renders the Jobs and Schedules sections after Permissions with their rows", () => {
    const lines = renderExtensionPointsMarkdown({
      ...EMPTY,
      jobs: [
        {
          key: "invoices.render-pdf",
          module: "invoices",
          stability: "experimental",
          description: "Render a PDF",
        },
      ],
      schedules: [
        {
          key: "invoices.nightly",
          module: "invoices",
          stability: "stable",
          description: "Nightly run",
        },
      ],
    }).split("\n");
    const permissionsAt = lines.indexOf("## Permissions");
    const jobsAt = lines.indexOf("## Jobs");
    const schedulesAt = lines.indexOf("## Schedules");
    expect(permissionsAt).toBeGreaterThan(0);
    expect(jobsAt).toBeGreaterThan(permissionsAt);
    expect(schedulesAt).toBeGreaterThan(jobsAt);
    expect(lines.slice(jobsAt + 3, jobsAt + 8)).toEqual([
      "",
      ...TABLE_HEAD,
      "| `invoices.render-pdf` | invoices | experimental | Render a PDF |",
      "",
    ]);
    expect(lines.slice(schedulesAt + 3, schedulesAt + 8)).toEqual([
      "",
      ...TABLE_HEAD,
      "| `invoices.nightly` | invoices | stable | Nightly run |",
      "",
    ]);
    expect(lines[schedulesAt + 8]).toBe("## Mail");
  });

  it("puts each kind under its own heading", () => {
    const row = (key: string) => ({
      key,
      module: "m",
      stability: "stable" as const,
      description: "d",
    });
    const lines = renderExtensionPointsMarkdown({
      modules: [row("m")],
      navItems: [row("m.nav")],
      slots: [row("m.slot")],
      components: [row("m.component")],
      events: [row("m.event")],
      commands: [row("m.command")],
      authPaths: [row("/p")],
      permissions: [row("m.permission")],
      jobs: [row("m.job")],
      schedules: [row("m.schedule")],
      mail: [row("m.mail")],
      emails: [row("m.email")],
      devtoolsTabs: [row("m.tab")],
      mcpTools: [row("m.tool")],
    }).split("\n");
    const rowAfter = (heading: string) => lines[lines.indexOf(heading) + 6];
    expect(rowAfter("## Modules")).toBe("| `m` | m | stable | d |");
    expect(rowAfter("## Nav items")).toBe("| `m.nav` | m | stable | d |");
    expect(rowAfter("## Slots")).toBe("| `m.slot` | m | stable | d |");
    expect(rowAfter("## Component handles")).toBe(
      "| `m.component` | m | stable | d |",
    );
    expect(rowAfter("## Events")).toBe("| `m.event` | m | stable | d |  |");
    expect(rowAfter("## Commands")).toBe("| `m.command` | m | stable | d |");
    expect(rowAfter("## Better-auth paths")).toBe("| `/p` | m | stable | d |");
    expect(rowAfter("## Permissions")).toBe(
      "| `m.permission` | m | stable | d |",
    );
    expect(rowAfter("## Jobs")).toBe("| `m.job` | m | stable | d |");
    expect(rowAfter("## Schedules")).toBe("| `m.schedule` | m | stable | d |");
    expect(rowAfter("## Mail")).toBe("| `m.mail` | m | stable | d |");
    expect(rowAfter("## Email templates")).toBe(
      "| `m.email` | m | stable | d |",
    );
    expect(rowAfter("## Dev console tabs")).toBe(
      "| `m.tab` | m | stable | d |",
    );
    expect(rowAfter("## MCP tools")).toBe("| `m.tool` | m | stable | d |");
    expect(lines).not.toContain("_None._");
  });

  it("writes a description with a quote and a backslash raw", () => {
    const markdown = renderExtensionPointsMarkdown({
      ...EMPTY,
      slots: [
        {
          key: "demo.panel",
          module: "demo",
          stability: "stable",
          description: 'Say "hi" \\ bye',
        },
      ],
    });
    expect(markdown.split("\n")).toContain(
      '| `demo.panel` | demo | stable | Say "hi" \\ bye |',
    );
  });

  it("ends with exactly one newline", () => {
    const markdown = renderExtensionPointsMarkdown(EMPTY);
    expect(markdown.endsWith("_None._\n")).toBe(true);
    expect(markdown.endsWith("\n\n")).toBe(false);
  });
});

describe("parseExtensionPointsFile: error messages", () => {
  const FILE = "src/features/demo/extension-points.json";
  const parse = (text: string) => () =>
    parseExtensionPointsFile(FILE, text, "demo");

  it("names a stability other than stable or experimental", () => {
    expect(
      parse(
        '{ "slots": { "demo.panel": { "stability": "beta", "description": "Panel" } } }',
      ),
    ).toThrow(
      new Error(
        'src/features/demo/extension-points.json: slots.demo.panel.stability: expected "stable" or "experimental"',
      ),
    );
  });

  it("names an empty description", () => {
    expect(
      parse(
        '{ "slots": { "demo.panel": { "stability": "stable", "description": "" } } }',
      ),
    ).toThrow(
      new Error(
        "src/features/demo/extension-points.json: slots.demo.panel.description: must not be empty",
      ),
    );
  });

  it("names a description longer than 160 characters", () => {
    expect(
      parse(
        `{ "slots": { "demo.panel": { "stability": "stable", "description": "${DESCRIPTION_161}" } } }`,
      ),
    ).toThrow(
      new Error(
        "src/features/demo/extension-points.json: slots.demo.panel.description: must be at most 160 characters",
      ),
    );
  });

  it("names a description with a newline", () => {
    expect(
      parse(
        '{ "slots": { "demo.panel": { "stability": "stable", "description": "a\\nb" } } }',
      ),
    ).toThrow(
      new Error(
        "src/features/demo/extension-points.json: slots.demo.panel.description: must be a single line",
      ),
    );
  });

  it("names a description with a pipe", () => {
    expect(
      parse(
        '{ "slots": { "demo.panel": { "stability": "stable", "description": "a | b" } } }',
      ),
    ).toThrow(
      new Error(
        'src/features/demo/extension-points.json: slots.demo.panel.description: must not contain "|"',
      ),
    );
  });

  it("joins two problems with a semicolon and names each path with dots", () => {
    expect(
      parse(
        '{ "jobs": { "demo.job": { "stability": "beta", "description": "" } } }',
      ),
    ).toThrow(
      new Error(
        'src/features/demo/extension-points.json: jobs.demo.job.stability: expected "stable" or "experimental"; jobs.demo.job.description: must not be empty',
      ),
    );
  });

  it("names an empty top-level description without a nested path", () => {
    expect(parse('{ "stability": "stable", "description": "" }')).toThrow(
      new Error(
        "src/features/demo/extension-points.json: description: must not be empty",
      ),
    );
  });

  it("names invalid JSON with the file path and the parser message", () => {
    expect(parse('{ "slots": ')).toThrow(
      /^src\/features\/demo\/extension-points\.json: invalid JSON \(.+\)$/,
    );
  });
});

describe("parseExtensionPointsFile: module row needs both fields", () => {
  it("returns no module row for a feature file with only a stability", () => {
    const parsed = parseExtensionPointsFile(
      DEMO_FILE,
      JSON.stringify({ stability: "stable" }),
      "demo",
    );
    expect(parsed.moduleRow).toBeUndefined();
  });

  it("returns no module row for a feature file with only a description", () => {
    const parsed = parseExtensionPointsFile(
      DEMO_FILE,
      JSON.stringify({ description: "Only a description" }),
      "demo",
    );
    expect(parsed.moduleRow).toBeUndefined();
  });

  it("returns the module row when both fields are present", () => {
    const parsed = parseExtensionPointsFile(
      DEMO_FILE,
      JSON.stringify({ stability: "stable", description: "Demo module" }),
      "demo",
    );
    expect(parsed.moduleRow).toEqual({
      stability: "stable",
      description: "Demo module",
    });
  });

  test.prop(
    [
      fc.option(fc.constantFrom("stable", "experimental"), { nil: undefined }),
      fc.option(fc.constantFrom("Demo module", "Other text"), {
        nil: undefined,
      }),
    ],
    { numRuns: 50 },
  )(
    "sets the module row exactly when both fields are present",
    (stability, description) => {
      const parsed = parseExtensionPointsFile(
        DEMO_FILE,
        JSON.stringify({ stability, description }),
        "demo",
      );
      expect(parsed.moduleRow !== undefined).toBe(
        stability !== undefined && description !== undefined,
      );
    },
  );
});

describe("devtoolsTabs catalog", () => {
  const queues = {
    "jobs.queues": {
      stability: "experimental",
      description: "Queue depth and failed runs",
    },
  };

  it("reads devtoolsTabs of a feature file into the devtoolsTabs kind", async () => {
    const dir = await project({
      "src/features/jobs/extension-points.json": { devtoolsTabs: queues },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "jobs", hasModuleTs: false }]),
    ).resolves.toEqual({
      ...EMPTY,
      devtoolsTabs: [
        {
          key: "jobs.queues",
          module: "jobs",
          stability: "experimental",
          description: "Queue depth and failed runs",
        },
      ],
    });
  });

  it("a feature file without the devtoolsTabs block adds no devtoolsTabs row", async () => {
    const dir = await project({
      [DEMO_FILE]: {
        slots: { "demo.panel": { stability: "stable", description: "Panel" } },
      },
      "src/features/jobs/extension-points.json": { devtoolsTabs: queues },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "demo", hasModuleTs: false },
      { name: "jobs", hasModuleTs: false },
    ]);
    expect(catalog.devtoolsTabs.map((row) => row.module)).toEqual(["jobs"]);
  });

  it("a feature without any file adds no devtoolsTabs row", async () => {
    const dir = await project({});
    const catalog = await readExtensionPoints(dir, [
      { name: "demo", hasModuleTs: true },
    ]);
    expect(catalog.devtoolsTabs).toEqual([]);
  });

  it("sorts devtoolsTabs rows by key", async () => {
    const dir = await project({
      "src/features/zeta/extension-points.json": {
        devtoolsTabs: {
          "zeta.b": { stability: "experimental", description: "B" },
        },
      },
      "src/features/alpha/extension-points.json": {
        devtoolsTabs: {
          "alpha.a": { stability: "experimental", description: "A" },
        },
      },
    });
    const catalog = await readExtensionPoints(dir, [
      { name: "zeta", hasModuleTs: false },
      { name: "alpha", hasModuleTs: false },
    ]);
    expect(catalog.devtoolsTabs.map((row) => row.key)).toEqual([
      "alpha.a",
      "zeta.b",
    ]);
  });

  it("rejects a devtoolsTabs entry without a description, naming the path", async () => {
    const dir = await project({
      "src/features/jobs/extension-points.json": {
        devtoolsTabs: { "jobs.queues": { stability: "experimental" } },
      },
    });
    await expect(
      readExtensionPoints(dir, [{ name: "jobs", hasModuleTs: false }]),
    ).rejects.toThrow(
      /^src\/features\/jobs\/extension-points\.json: devtoolsTabs\.jobs\.queues\.description: /,
    );
  });

  it("renders the Dev console tabs section before the MCP tools, with the row and its label", () => {
    const lines = renderExtensionPointsMarkdown({
      ...EMPTY,
      devtoolsTabs: [
        {
          key: "jobs.queues",
          module: "jobs",
          stability: "experimental",
          description: "Queue depth and failed runs",
        },
      ],
    }).split("\n");
    const headingAt = lines.indexOf("## Dev console tabs");
    expect(headingAt).toBeGreaterThan(lines.indexOf("## Schedules"));
    expect(lines.filter((line) => line.startsWith("## ")).slice(-2)).toEqual([
      "## Dev console tabs",
      "## MCP tools",
    ]);
    expect(lines[headingAt + 2]).toBe(
      "Contribute from a module's `devtools.ts`; the dev console lists them next to its own tabs.",
    );
    expect(lines[headingAt + 4]).toBe("| Key | Module | Label | Description |");
    expect(lines[headingAt + 6]).toBe(
      "| `jobs.queues` | jobs | experimental | Queue depth and failed runs |",
    );
  });

  it("renders _None._ under Dev console tabs when no module has tabs", () => {
    const lines = renderExtensionPointsMarkdown(EMPTY).split("\n");
    const headingAt = lines.indexOf("## Dev console tabs");
    expect(headingAt).toBeGreaterThan(-1);
    expect(lines[headingAt + 4]).toBe("_None._");
    expect(lines.slice(headingAt + 5, headingAt + 7)).toEqual([
      "",
      "## MCP tools",
    ]);
  });

  it("renders devtoolsTabs rows in the TS catalog after schedules and none when empty", () => {
    expect(renderExtensionPointsTs(EMPTY).split("\n")).toContain(
      "  devtoolsTabs: [],",
    );
    const ts = renderExtensionPointsTs({
      ...EMPTY,
      devtoolsTabs: [
        {
          key: "jobs.queues",
          module: "jobs",
          stability: "experimental",
          description: "Queue depth and failed runs",
        },
      ],
    }).split("\n");
    const at = ts.indexOf("  devtoolsTabs: [");
    expect(at).toBeGreaterThan(ts.indexOf("  schedules: [],"));
    expect(ts[at + 1]).toBe(
      '    { key: "jobs.queues", module: "jobs", stability: "experimental", description: "Queue depth and failed runs" },',
    );
    expect(ts[at + 2]).toBe("  ],");
  });
});

describe("the Mail catalog kind", () => {
  const MAIL_SEND = {
    key: "mail.send",
    module: "app",
    stability: "stable" as const,
    description:
      "Send a transactional email with sendEmail; define templates with defineEmail",
  };
  const MAIL_SENTENCE =
    "Send with `sendEmail` from `@/shared/lib/mail`; keep templates in your module's `emails/` directory.";

  it("reads a mail key of the app file into the mail list", async () => {
    const dir = await project({
      [APP_FILE]: {
        mail: {
          "mail.send": {
            stability: "stable",
            description: MAIL_SEND.description,
          },
        },
      },
    });
    await expect(readExtensionPoints(dir, [])).resolves.toEqual({
      ...EMPTY,
      mail: [MAIL_SEND],
    });
  });

  it("renders the Mail section with its sentence and the mail.send row", () => {
    const lines = renderExtensionPointsMarkdown({
      ...EMPTY,
      mail: [MAIL_SEND],
    }).split("\n");
    const mailAt = lines.indexOf("## Mail");
    expect(mailAt).toBeGreaterThan(-1);
    expect(lines[mailAt + 2]).toBe(MAIL_SENTENCE);
    expect(lines.slice(mailAt + 3, mailAt + 8)).toEqual([
      "",
      ...TABLE_HEAD,
      "| `mail.send` | app | stable | Send a transactional email with sendEmail; define templates with defineEmail |",
      "",
    ]);
  });

  it("orders the headings Schedules, Mail, Email templates, Messages, Locales, Dev console tabs, MCP tools and keeps MCP tools last", () => {
    const headings = renderExtensionPointsMarkdown({
      ...EMPTY,
      mail: [MAIL_SEND],
    })
      .split("\n")
      .filter((line) => line.startsWith("## "));
    expect(headings.slice(-7)).toEqual([
      "## Schedules",
      "## Mail",
      "## Email templates",
      "## Messages",
      "## Locales",
      "## Dev console tabs",
      "## MCP tools",
    ]);
  });

  it("keeps mail rows out of every other section", () => {
    const lines = renderExtensionPointsMarkdown({
      ...EMPTY,
      mail: [MAIL_SEND],
    }).split("\n");
    const mailAt = lines.indexOf("## Mail");
    const before = lines.slice(0, mailAt);
    const after = lines.slice(lines.indexOf("## Dev console tabs"));
    expect(before.some((line) => line.includes("mail.send"))).toBe(false);
    expect(after.some((line) => line.includes("mail.send"))).toBe(false);
    expect(lines.slice(lines.indexOf("## Schedules") + 4, mailAt)).toEqual([
      "_None._",
      "",
    ]);
  });

  it("renders _None._ under Mail when no module sends mail", () => {
    const lines = renderExtensionPointsMarkdown(EMPTY).split("\n");
    const mailAt = lines.indexOf("## Mail");
    expect(lines[mailAt + 4]).toBe("_None._");
  });

  it("rejects a mail description longer than 160 characters", async () => {
    const dir = await project({
      [APP_FILE]: {
        mail: {
          "mail.send": { stability: "stable", description: DESCRIPTION_161 },
        },
      },
    });
    await expect(readExtensionPoints(dir, [])).rejects.toThrow(
      new Error(
        "src/shared/lib/modules/extension-points.json: mail.mail.send.description: must be at most 160 characters",
      ),
    );
  });

  it("renders the mail list in the TS catalog between schedules and devtoolsTabs", () => {
    const ts = renderExtensionPointsTs({ ...EMPTY, mail: [MAIL_SEND] }).split(
      "\n",
    );
    const at = ts.indexOf("  mail: [");
    expect(at).toBeGreaterThan(ts.indexOf("  schedules: [],"));
    expect(ts[at + 1]).toBe(
      '    { key: "mail.send", module: "app", stability: "stable", description: "Send a transactional email with sendEmail; define templates with defineEmail" },',
    );
    expect(ts[at + 3]).toBe("  emails: [],");
    expect(ts[at + 4]).toBe("  devtoolsTabs: [],");
    expect(ts).toContain('export type MailPoint = "mail.send";');
  });
});
