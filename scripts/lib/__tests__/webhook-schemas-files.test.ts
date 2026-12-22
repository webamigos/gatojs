// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { check } from "prettier";
import { afterEach, describe, expect, it } from "vitest";
import { checkWebhookSchemaFiles } from "../webhook-schemas-files";

const GATO = "webhook-schemas.gato.json";
const PROJECT = "webhook-schemas.project.json";
const HINT =
  "webhook schemas changed additively; run WEBHOOK_SCHEMAS_WRITE=1 npm test -- webhook-schemas-contract";
const WRITE = { WEBHOOK_SCHEMAS_WRITE: "1" };

const ID = {
  type: "object",
  properties: { id: { type: "string" } },
  required: ["id"],
};
const ID_AND_NOTE = {
  type: "object",
  properties: { id: { type: "string" }, note: { type: "string" } },
  required: ["id"],
};
const EMPTY = { type: "object", properties: {} };

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

interface Fixture {
  gato?: unknown;
  project?: unknown;
  features?: readonly string[];
  projectModules?: readonly string[];
  manifestFiles?: Record<string, readonly string[]>;
}

function createRoot({
  gato,
  project,
  features = ["users", "uploads"],
  projectModules = [],
  manifestFiles = {},
}: Fixture): string {
  const root = mkdtempSync(path.join(tmpdir(), "webhook-schemas-"));
  roots.push(root);
  for (const feature of [...features, ...projectModules]) {
    mkdirSync(path.join(root, "src/features", feature), { recursive: true });
  }
  mkdirSync(path.join(root, ".gato"));
  writeFileSync(
    path.join(root, ".gato/state.json"),
    JSON.stringify({
      modules: { core: {} },
      projectModules: Object.fromEntries(
        projectModules.map((name) => [
          name,
          { manifest: { name, files: manifestFiles[name] } },
        ]),
      ),
    }),
  );
  if (gato !== undefined) {
    writeFileSync(path.join(root, GATO), JSON.stringify(gato));
  }
  if (project !== undefined) {
    writeFileSync(path.join(root, PROJECT), JSON.stringify(project));
  }
  return root;
}

const text = (root: string, file: string) =>
  readFileSync(path.join(root, file), "utf8");
const json = (root: string, file: string): unknown =>
  JSON.parse(text(root, file));

const run = (
  root: string,
  current: Record<string, unknown>,
  env: Record<string, string | undefined> = {},
) => checkWebhookSchemaFiles({ root, current, env });

describe("comparing the files with the current schemas", () => {
  it("passes when both files hold the current schemas", async () => {
    const root = createRoot({
      gato: { "users.invited": ID },
      project: { "invoices.paid": ID },
      projectModules: ["invoices"],
    });
    expect(
      await run(root, { "invoices.paid": ID, "users.invited": ID }),
    ).toEqual([]);
  });

  it("names the event, the path and the kind of a breaking change", async () => {
    const root = createRoot({ gato: { "users.invited": ID }, project: {} });
    expect(await run(root, { "users.invited": EMPTY })).toEqual([
      "webhook payload users.invited id: property-removed",
    ]);
  });

  it("reports a breaking change of a project event", async () => {
    const root = createRoot({
      gato: {},
      project: { "invoices.paid": ID },
      projectModules: ["invoices"],
    });
    expect(await run(root, { "invoices.paid": EMPTY })).toEqual([
      "webhook payload invoices.paid id: property-removed",
    ]);
  });

  it("reports a removed event of an installed module, without a path", async () => {
    const root = createRoot({
      gato: { "uploads.deleted": ID, "users.invited": ID },
      project: {},
    });
    expect(await run(root, { "users.invited": ID })).toEqual([
      "webhook payload uploads.deleted: event-removed",
    ]);
  });

  it("asks to write the files after an additive change", async () => {
    const root = createRoot({ gato: { "users.invited": ID }, project: {} });
    expect(await run(root, { "users.invited": ID_AND_NOTE })).toEqual([HINT]);
  });

  it("asks to write the files after a new event", async () => {
    const root = createRoot({ gato: { "users.invited": ID }, project: {} });
    expect(
      await run(root, { "uploads.deleted": ID, "users.invited": ID }),
    ).toEqual([HINT]);
  });

  it("asks to write the files after a deprecation marker", async () => {
    const root = createRoot({ gato: { "users.invited": ID }, project: {} });
    expect(
      await run(root, { "users.invited": { ...ID, deprecated: true } }),
    ).toEqual([HINT]);
  });

  it("reports only the breaking changes when there are additive ones too", async () => {
    const root = createRoot({
      gato: { "uploads.deleted": ID, "users.invited": ID },
      project: {},
    });
    expect(
      await run(root, {
        "uploads.deleted": EMPTY,
        "users.invited": ID_AND_NOTE,
      }),
    ).toEqual(["webhook payload uploads.deleted id: property-removed"]);
  });

  it("finds an event of a project module in the GatoJS file in the wrong place", async () => {
    const root = createRoot({
      gato: { "invoices.paid": ID },
      project: {},
      projectModules: ["invoices"],
    });
    expect(await run(root, { "invoices.paid": ID })).toEqual([HINT]);
  });

  it("does not pass without the GatoJS file", async () => {
    const root = createRoot({ project: {} });
    expect(await run(root, { "users.invited": ID })).toEqual([HINT]);
  });

  it("reads a missing project file as no project events", async () => {
    const root = createRoot({
      gato: { "users.invited": ID },
      projectModules: ["invoices"],
    });
    expect(await run(root, { "users.invited": ID })).toEqual([]);
    expect(
      await run(root, { "invoices.paid": ID, "users.invited": ID }),
    ).toEqual([HINT]);
  });

  it.each([
    [GATO, "{"],
    [GATO, "[]"],
    [PROJECT, "null"],
  ])("refuses %s with the content %s and names the file", async (file, bad) => {
    const root = createRoot({ gato: {}, project: {} });
    writeFileSync(path.join(root, file), bad);
    await expect(run(root, {}, WRITE)).rejects.toThrow(file);
    expect(text(root, file)).toBe(bad);
  });

  it("writes nothing on its own", async () => {
    const root = createRoot({ gato: { "users.invited": ID } });
    await run(root, { "users.invited": ID_AND_NOTE });
    expect(json(root, GATO)).toEqual({ "users.invited": ID });
    expect(existsSync(path.join(root, PROJECT))).toBe(false);
  });
});

describe("modules that are not installed", () => {
  it("leaves out the events of a module without a feature directory", async () => {
    const root = createRoot({
      gato: {
        "api-keys.created": ID,
        "uploads.deleted": ID,
        "users.invited": ID,
      },
      project: {},
      features: ["users"],
    });
    expect(await run(root, { "users.invited": ID })).toEqual([]);
  });

  it("does not take a module with a similar name for the missing one", async () => {
    const root = createRoot({
      gato: { "api.called": ID, "api-keys.created": ID },
      project: {},
      features: ["api"],
    });
    expect(await run(root, {})).toEqual([
      "webhook payload api.called: event-removed",
    ]);
  });

  it("still reports a removed core event", async () => {
    const root = createRoot({
      gato: { "uploads.deleted": ID, "users.invited": ID },
      project: {},
      features: ["users"],
    });
    expect(await run(root, {})).toEqual([
      "webhook payload users.invited: event-removed",
    ]);
  });

  it("keeps their entries in both files when it writes", async () => {
    const root = createRoot({
      gato: { "uploads.deleted": ID, "users.invited": ID },
      project: { "crm.lead-won": ID },
      features: ["users"],
      projectModules: ["invoices"],
    });
    expect(
      await run(
        root,
        { "invoices.paid": ID, "users.invited": ID_AND_NOTE },
        WRITE,
      ),
    ).toEqual([]);
    expect(json(root, GATO)).toEqual({
      "uploads.deleted": ID,
      "users.invited": ID_AND_NOTE,
    });
    expect(json(root, PROJECT)).toEqual({
      "crm.lead-won": ID,
      "invoices.paid": ID,
    });
  });
});

describe("the features a project module owns through its manifest", () => {
  it("are the ones with a glob, whatever the name of the module and its other files", async () => {
    const root = createRoot({
      gato: {},
      project: {},
      features: ["users", "billing"],
      projectModules: ["invoicing"],
      manifestFiles: {
        invoicing: ["prisma/schema/billing.prisma", "src/features/billing/**"],
      },
    });
    expect(
      await run(root, { "billing.paid": ID, "users.invited": ID }, WRITE),
    ).toEqual([]);
    expect(json(root, GATO)).toEqual({ "users.invited": ID });
    expect(json(root, PROJECT)).toEqual({ "billing.paid": ID });
  });

  it.each([
    [
      "a feature directory of a nested package",
      "packages/kit/src/features/users/**",
    ],
    [
      "a single file inside a GatoJS feature",
      "src/features/users/emails/custom.ts",
    ],
    ["a glob for some files of a GatoJS feature", "src/features/users/**/*.ts"],
  ])("do not include the feature of %s", async (_label, file) => {
    const root = createRoot({
      gato: {},
      project: {},
      projectModules: ["branding"],
      manifestFiles: { branding: [file] },
    });
    expect(await run(root, { "users.invited": ID }, WRITE)).toEqual([]);
    expect(json(root, GATO)).toEqual({ "users.invited": ID });
    expect(json(root, PROJECT)).toEqual({});
  });
});

describe("the write mode", () => {
  it("writes sorted, Prettier-formatted files, project events to the project file", async () => {
    const root = createRoot({
      gato: {},
      project: {},
      projectModules: ["invoices"],
    });
    expect(
      await run(
        root,
        { "users.invited": EMPTY, "invoices.paid": ID, "uploads.deleted": ID },
        WRITE,
      ),
    ).toEqual([]);
    expect(text(root, GATO)).toBe(
      `{
  "uploads.deleted": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string"
      }
    },
    "required": ["id"]
  },
  "users.invited": {
    "type": "object",
    "properties": {}
  }
}
`,
    );
    expect(text(root, PROJECT)).toBe(
      `{
  "invoices.paid": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string"
      }
    },
    "required": ["id"]
  }
}
`,
    );
    expect(await check(text(root, GATO), { parser: "json" })).toBe(true);
  });

  it("leaves files the next run accepts and does not change again", async () => {
    const root = createRoot({ project: {} });
    await run(root, { "users.invited": ID }, WRITE);
    const written = text(root, GATO);
    expect(await run(root, { "users.invited": ID })).toEqual([]);
    expect(await run(root, { "users.invited": ID }, WRITE)).toEqual([]);
    expect(text(root, GATO)).toBe(written);
  });

  it("does not touch a file whose events did not change", async () => {
    const root = createRoot({
      gato: { "users.invited": ID },
      project: {},
      projectModules: ["invoices"],
    });
    const before = text(root, GATO);
    await run(root, { "invoices.paid": ID, "users.invited": ID }, WRITE);
    expect(text(root, GATO)).toBe(before);
  });

  it("does not write over a breaking change", async () => {
    const root = createRoot({
      gato: { "users.invited": ID },
      project: {},
      projectModules: ["invoices"],
    });
    expect(
      await run(root, { "invoices.paid": ID, "users.invited": EMPTY }, WRITE),
    ).toEqual(["webhook payload users.invited id: property-removed"]);
    expect(json(root, GATO)).toEqual({ "users.invited": ID });
    expect(json(root, PROJECT)).toEqual({});
  });

  it.each(["true", "1"])(
    "fails and writes nothing when CI is %s",
    async (CI) => {
      const root = createRoot({ gato: { "users.invited": ID }, project: {} });
      expect(
        await run(root, { "users.invited": ID_AND_NOTE }, { ...WRITE, CI }),
      ).toEqual([
        "WEBHOOK_SCHEMAS_WRITE is set in CI; write the webhook schemas locally and commit them",
      ]);
      expect(json(root, GATO)).toEqual({ "users.invited": ID });
    },
  );

  it("fails in CI even when there is nothing to write", async () => {
    const root = createRoot({ gato: { "users.invited": ID }, project: {} });
    expect(
      await run(root, { "users.invited": ID }, { ...WRITE, CI: "true" }),
    ).toEqual([
      "WEBHOOK_SCHEMAS_WRITE is set in CI; write the webhook schemas locally and commit them",
    ]);
  });

  it("compares as usual in CI without the variable", async () => {
    const root = createRoot({ gato: { "users.invited": ID }, project: {} });
    expect(
      await run(root, { "users.invited": ID_AND_NOTE }, { CI: "true" }),
    ).toEqual([HINT]);
  });

  it.each(["0", "", "false"])(
    "is off when the variable is %j",
    async (WEBHOOK_SCHEMAS_WRITE) => {
      const root = createRoot({ gato: { "users.invited": ID }, project: {} });
      expect(
        await run(
          root,
          { "users.invited": ID_AND_NOTE },
          { WEBHOOK_SCHEMAS_WRITE },
        ),
      ).toEqual([HINT]);
      expect(json(root, GATO)).toEqual({ "users.invited": ID });
    },
  );
});
