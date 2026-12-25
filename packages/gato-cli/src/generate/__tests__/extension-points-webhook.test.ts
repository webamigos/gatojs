import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  parseExtensionPointsFile,
  readExtensionPoints,
  renderExtensionPointsMarkdown,
  renderExtensionPointsTs,
} from "../extension-points.js";
import type { ExtensionPointCatalog } from "../extension-points.js";
import { generate } from "../index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const DEMO_FILE = "src/features/demo/extension-points.json";
const APP_FILE = "src/shared/lib/modules/extension-points.json";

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

afterEach(async () => {
  await removeTempDirs();
});

async function copyMinimal(points: unknown): Promise<string> {
  const dir = join(await makeTempDir("gato-generate-webhook-"), "minimal");
  await cp(join(fixturesDir, "minimal"), dir, { recursive: true });
  await writeFile(join(dir, DEMO_FILE), JSON.stringify(points));
  return dir;
}

async function readLines(dir: string, path: string): Promise<string[]> {
  return (await readFile(join(dir, path), "utf8")).split("\n");
}

const parse = (points: unknown) => () =>
  parseExtensionPointsFile(DEMO_FILE, JSON.stringify(points), "demo");

describe("webhook events: reading extension-points.json", () => {
  it("keeps webhook and webhookDeprecated on the event that declares them and on no other", () => {
    const parsed = parse({
      events: {
        "demo.added": {
          stability: "stable",
          description: "Added",
          webhook: true,
        },
        "demo.renamed": {
          stability: "stable",
          description: "Renamed",
          webhook: true,
          webhookDeprecated: "demo.updated",
        },
        "demo.updated": { stability: "stable", description: "Updated" },
      },
    })();
    expect(parsed.events).toEqual([
      {
        key: "demo.added",
        module: "demo",
        stability: "stable",
        description: "Added",
        webhook: true,
      },
      {
        key: "demo.renamed",
        module: "demo",
        stability: "stable",
        description: "Renamed",
        webhook: true,
        webhookDeprecated: "demo.updated",
      },
      {
        key: "demo.updated",
        module: "demo",
        stability: "stable",
        description: "Updated",
      },
    ]);
  });

  it("keeps an empty webhookDeprecated, which means deprecated without a replacement", () => {
    const parsed = parse({
      events: {
        "demo.added": {
          stability: "stable",
          description: "Added",
          webhook: true,
          webhookDeprecated: "",
        },
      },
    })();
    expect(parsed.events).toEqual([
      {
        key: "demo.added",
        module: "demo",
        stability: "stable",
        description: "Added",
        webhook: true,
        webhookDeprecated: "",
      },
    ]);
  });

  it("reads the webhook flags with catalog schemas built during the test", async () => {
    // WHY: the catalog schemas are built at import; Stryker credits their
    // mutants only to a test that evaluates the module while it runs.
    vi.resetModules();
    const fresh = await import("../extension-points.js");
    expect(
      fresh.parseExtensionPointsFile(
        DEMO_FILE,
        JSON.stringify({
          events: {
            "demo.renamed": {
              stability: "stable",
              description: "Renamed",
              webhook: true,
              webhookDeprecated: "demo.updated",
            },
          },
        }),
        "demo",
      ).events,
    ).toEqual([
      {
        key: "demo.renamed",
        module: "demo",
        stability: "stable",
        description: "Renamed",
        webhook: true,
        webhookDeprecated: "demo.updated",
      },
    ]);
  });

  it("accepts a webhook event in the app file", async () => {
    const dir = await makeTempDir("gato-webhook-app-");
    await mkdir(dirname(join(dir, APP_FILE)), { recursive: true });
    await writeFile(
      join(dir, APP_FILE),
      JSON.stringify({
        events: {
          "app.started": {
            stability: "stable",
            description: "Started",
            webhook: true,
          },
        },
      }),
    );
    expect((await readExtensionPoints(dir, [])).events).toEqual([
      {
        key: "app.started",
        module: "app",
        stability: "stable",
        description: "Started",
        webhook: true,
      },
    ]);
  });
});

describe("webhook events: generator problems", () => {
  it("rejects a webhook on an experimental event", () => {
    expect(
      parse({
        events: {
          "x.y": {
            stability: "experimental",
            description: "Y",
            webhook: true,
          },
        },
      }),
    ).toThrow(
      new Error(
        'src/features/demo/extension-points.json: event x.y: webhook requires stability "stable"',
      ),
    );
  });

  it.each(["demo.updated", ""])(
    "rejects webhookDeprecated %j on an event without webhook",
    (webhookDeprecated) => {
      expect(
        parse({
          events: {
            "x.y": {
              stability: "stable",
              description: "Y",
              webhookDeprecated,
            },
          },
        }),
      ).toThrow(
        new Error(
          "src/features/demo/extension-points.json: event x.y: webhookDeprecated requires webhook",
        ),
      );
    },
  );

  it("does not ask an experimental event without webhook to be stable", () => {
    expect(
      parse({
        events: {
          "x.y": {
            stability: "experimental",
            description: "Y",
            webhookDeprecated: "",
          },
        },
      }),
    ).toThrow(
      new Error(
        "src/features/demo/extension-points.json: event x.y: webhookDeprecated requires webhook",
      ),
    );
  });

  it("names every wrong event of a file, joined with a semicolon", () => {
    expect(
      parse({
        events: {
          "x.a": {
            stability: "experimental",
            description: "A",
            webhook: true,
          },
          "x.b": { stability: "stable", description: "B", webhook: true },
          "x.c": {
            stability: "stable",
            description: "C",
            webhookDeprecated: "x.b",
          },
        },
      }),
    ).toThrow(
      new Error(
        'src/features/demo/extension-points.json: event x.a: webhook requires stability "stable"; event x.c: webhookDeprecated requires webhook',
      ),
    );
  });

  it("checks the events of the app file too", () => {
    expect(() =>
      parseExtensionPointsFile(
        APP_FILE,
        JSON.stringify({
          events: {
            "app.started": {
              stability: "experimental",
              description: "Started",
              webhook: true,
            },
          },
        }),
        "app",
      ),
    ).toThrow(
      new Error(
        'src/shared/lib/modules/extension-points.json: event app.started: webhook requires stability "stable"',
      ),
    );
  });

  it.each([false, "yes", "true", 1, null, {}])(
    "rejects webhook %j, only true opts in",
    (webhook) => {
      expect(
        parse({
          events: {
            "demo.added": {
              stability: "stable",
              description: "Added",
              webhook,
            },
          },
        }),
      ).toThrow(
        /^src\/features\/demo\/extension-points\.json: events\.demo\.added\.webhook: /,
      );
    },
  );

  it.each([true, 5, null, {}])(
    "rejects webhookDeprecated %j, which is not a string",
    (webhookDeprecated) => {
      expect(
        parse({
          events: {
            "demo.added": {
              stability: "stable",
              description: "Added",
              webhook: true,
              webhookDeprecated,
            },
          },
        }),
      ).toThrow(
        /^src\/features\/demo\/extension-points\.json: events\.demo\.added\.webhookDeprecated: /,
      );
    },
  );

  it.each([
    "nav",
    "slots",
    "components",
    "commands",
    "authPaths",
    "permissions",
    "jobs",
    "schedules",
    "mail",
    "emails",
    "devtoolsTabs",
    "mcpTools",
  ])("rejects both webhook fields on an entry of %s", (kind) => {
    const point = { stability: "stable", description: "Point" };
    expect(
      parse({ [kind]: { "demo.point": { ...point, webhook: true } } }),
    ).toThrow(`${DEMO_FILE}: ${kind}.demo.point: Unrecognized key: "webhook"`);
    expect(
      parse({ [kind]: { "demo.point": { ...point, webhookDeprecated: "" } } }),
    ).toThrow(
      `${DEMO_FILE}: ${kind}.demo.point: Unrecognized key: "webhookDeprecated"`,
    );
  });

  it("rejects webhook on the module itself", () => {
    expect(
      parse({ stability: "stable", description: "Demo", webhook: true }),
    ).toThrow(
      'src/features/demo/extension-points.json: Unrecognized key: "webhook"',
    );
  });
});

const EVENTS: ExtensionPointCatalog["events"] = [
  {
    key: "demo.added",
    module: "demo",
    stability: "stable",
    description: "Added",
    webhook: true,
  },
  {
    key: "demo.closed",
    module: "demo",
    stability: "stable",
    description: "Closed",
    webhook: true,
    webhookDeprecated: "",
  },
  {
    key: "demo.renamed",
    module: "demo",
    stability: "stable",
    description: "Renamed",
    webhook: true,
    webhookDeprecated: "demo.updated",
  },
  {
    key: "demo.updated",
    module: "demo",
    stability: "stable",
    description: "Updated",
  },
];

describe("webhook events: rendering", () => {
  it("writes the flag and the deprecation after the description in the TypeScript catalog", () => {
    const lines = renderExtensionPointsTs({ ...EMPTY, events: EVENTS }).split(
      "\n",
    );
    const at = lines.indexOf("  events: [");
    expect(lines.slice(at, at + 6)).toEqual([
      "  events: [",
      '    { key: "demo.added", module: "demo", stability: "stable", description: "Added", webhook: true },',
      '    { key: "demo.closed", module: "demo", stability: "stable", description: "Closed", webhook: true, webhookDeprecated: "" },',
      '    { key: "demo.renamed", module: "demo", stability: "stable", description: "Renamed", webhook: true, webhookDeprecated: "demo.updated" },',
      '    { key: "demo.updated", module: "demo", stability: "stable", description: "Updated" },',
      "  ],",
    ]);
  });

  it("shows yes, deprecated or an empty Webhook cell in the Events table", () => {
    const lines = renderExtensionPointsMarkdown({
      ...EMPTY,
      events: EVENTS,
    }).split("\n");
    const at = lines.indexOf("## Events");
    expect(lines.slice(at + 4, at + 11)).toEqual([
      "| Key | Module | Label | Description | Webhook |",
      "| --- | --- | --- | --- | --- |",
      "| `demo.added` | demo | stable | Added | yes |",
      "| `demo.closed` | demo | stable | Closed | deprecated |",
      "| `demo.renamed` | demo | stable | Renamed | deprecated |",
      "| `demo.updated` | demo | stable | Updated |  |",
      "",
    ]);
  });

  it("adds the Webhook column to no table but Events", () => {
    const row = (key: string) => ({
      key,
      module: "demo",
      stability: "stable" as const,
      description: "d",
    });
    const lines = renderExtensionPointsMarkdown({
      modules: [row("demo")],
      navItems: [row("demo.nav")],
      slots: [row("demo.slot")],
      components: [row("demo.component")],
      events: [row("demo.event")],
      commands: [row("demo.command")],
      authPaths: [row("/demo")],
      permissions: [row("demo.permission")],
      jobs: [row("demo.job")],
      schedules: [row("demo.schedule")],
      mail: [row("demo.mail")],
      emails: [row("demo.email")],
      devtoolsTabs: [row("demo.tab")],
      mcpTools: [row("demo.tool")],
    }).split("\n");
    expect(
      lines.filter(
        (line) => line === "| Key | Module | Label | Description | Webhook |",
      ),
    ).toHaveLength(1);
    expect(
      lines.filter((line) => line === "| Key | Module | Label | Description |"),
    ).toHaveLength(13);
  });

  test.prop([fc.string()], { numRuns: 100 })(
    "a webhookDeprecated text survives reading and rendering as one JSON string",
    (replacement) => {
      const parsed = parse({
        events: {
          "demo.added": {
            stability: "stable",
            description: "Added",
            webhook: true,
            webhookDeprecated: replacement,
          },
        },
      })();
      const line = renderExtensionPointsTs({
        ...EMPTY,
        events: parsed.events ?? [],
      })
        .split("\n")
        .find((text) => text.startsWith('    { key: "demo.added"'));
      const literal = /, webhookDeprecated: (".*") \},$/.exec(line ?? "")?.[1];
      expect(JSON.parse(literal ?? "null")).toBe(replacement);
    },
  );
});

describe("webhook events: gato generate", () => {
  it("carries the flag from extension-points.json into both catalog files", async () => {
    const dir = await copyMinimal({
      events: {
        "organizations.member-added": {
          stability: "stable",
          description: "A user became a member",
          webhook: true,
        },
      },
    });
    await generate(dir);
    expect(await readLines(dir, "src/extension-points.generated.ts")).toContain(
      '    { key: "organizations.member-added", module: "demo", stability: "stable", description: "A user became a member", webhook: true },',
    );
    expect(await readLines(dir, "EXTENSION_POINTS.md")).toContain(
      "| `organizations.member-added` | demo | stable | A user became a member | yes |",
    );
    expect((await generate(dir)).changed).toEqual([]);
  });

  it("stops on a webhook on an experimental event and changes no file", async () => {
    const dir = await copyMinimal({
      events: {
        "x.y": { stability: "experimental", description: "Y", webhook: true },
      },
    });
    const before = await snapshotDir(dir, []);
    await expect(generate(dir)).rejects.toThrow(
      new Error(
        'src/features/demo/extension-points.json: event x.y: webhook requires stability "stable"',
      ),
    );
    expect(await snapshotDir(dir, [])).toEqual(before);
  });
});
