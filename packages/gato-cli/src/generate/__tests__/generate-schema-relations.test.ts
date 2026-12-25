import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generate } from "../index.js";

const tmpDirs: string[] = [];

const EMPTY_REGION = "// gato:relations:start\n// gato:relations:end\n";

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function makeProject(options: {
  installed?: Record<string, { model: string; field: string }[]>;
  project?: Record<string, { model: string; field: string }[]>;
  schemas?: Record<string, string>;
}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-schema-relations-"));
  tmpDirs.push(dir);
  const manifest = (
    name: string,
    schemaRelations: { model: string; field: string }[],
  ) => ({
    name,
    version: "1.0.0",
    description: name,
    files: [`src/features/${name}/**`],
    schemaRelations,
  });
  await put(
    dir,
    ".gato/state.json",
    JSON.stringify({
      gatoVersion: "0.0.0",
      gatoFormat: 13,
      locales: ["pl"],
      modules: Object.fromEntries(
        Object.entries(options.installed ?? {}).map(([name, relations]) => [
          name,
          { version: "1.0.0", manifest: manifest(name, relations), files: {} },
        ]),
      ),
      projectModules: Object.fromEntries(
        Object.entries(options.project ?? {}).map(([name, relations]) => [
          name,
          { manifest: manifest(name, relations) },
        ]),
      ),
    }),
  );
  await put(dir, "prisma/schema/auth.prisma", EMPTY_REGION);
  await put(dir, "prisma/schema/organizations.prisma", EMPTY_REGION);
  for (const [file, content] of Object.entries(options.schemas ?? {})) {
    await put(dir, `prisma/schema/${file}`, content);
  }
  return dir;
}

async function read(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

const BILLING_SCHEMA = [
  "enum Plan {",
  "  FREE",
  "  PRO",
  "}",
  "",
  "model Subscription {",
  "  id     String @id",
  "  userId String",
  "  plan   Plan",
  "}",
  "",
].join("\n");

describe("generate: schemaRelations may only declare relations", () => {
  it("rejects a project module with a scalar line before writing any file", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "phone String?" }] },
    });
    await expect(generate(dir)).rejects.toThrow(
      "on model User is not a relation",
    );
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(EMPTY_REGION);
    expect(existsSync(join(dir, "src/modules.generated.ts"))).toBe(false);
  });

  it("rejects an installed module with a scalar line on Organization before writing any file", async () => {
    const dir = await makeProject({
      installed: { crm: [{ model: "Organization", field: "meta Json?" }] },
    });
    await expect(generate(dir)).rejects.toThrow(
      "on model Organization is not a relation",
    );
    expect(await read(dir, "prisma/schema/organizations.prisma")).toBe(
      EMPTY_REGION,
    );
    expect(existsSync(join(dir, "src/modules.data.generated.ts"))).toBe(false);
  });

  it("rejects a line whose type is an enum declared in the project schema", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
      schemas: { "billing.prisma": BILLING_SCHEMA },
    });
    await expect(generate(dir)).rejects.toThrow(
      'Module "billing": schemaRelations line "plan Plan?" on model User is not a relation; schemaRelations may only add relation fields such as "profile UserProfile?" or "invoices Invoice[]". Keep the data in a model your module owns, keyed by userId or organizationId, and add only the back-relation (see https://docs.gatojs.com/guides/extending-users-and-accounts).',
    );
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(EMPTY_REGION);
    expect(existsSync(join(dir, "src/modules.generated.ts"))).toBe(false);
  });

  it("rejects an enum list line on Organization using an enum from another schema file", async () => {
    const dir = await makeProject({
      installed: {
        "audit-logs": [
          { model: "Organization", field: "auditLogs AuditLog[]" },
          { model: "Organization", field: "channels AuditChannel[]" },
        ],
      },
      schemas: {
        "audit-logs.prisma": [
          "enum AuditChannel {",
          "  WEB",
          "  API",
          "}",
          "",
          "model AuditLog {",
          "  id String @id",
          "}",
          "",
        ].join("\n"),
      },
    });
    await expect(generate(dir)).rejects.toThrow(
      'Module "audit-logs": schemaRelations line "channels AuditChannel[]" on model Organization is not a relation',
    );
    expect(await read(dir, "prisma/schema/organizations.prisma")).toBe(
      EMPTY_REGION,
    );
  });

  it("rejects an enum declared with extra whitespace", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "tier   Tier?" }] },
      schemas: { "billing.prisma": "enum   Tier   {\n  A\n}\n" },
    });
    await expect(generate(dir)).rejects.toThrow(
      'Module "billing": schemaRelations line "tier   Tier?" on model User is not a relation',
    );
  });

  it("writes relation lines to models even when the schema declares enums", async () => {
    const dir = await makeProject({
      project: {
        billing: [
          { model: "User", field: "subscriptions Subscription[]" },
          { model: "Organization", field: "subscriptions Subscription[]" },
        ],
      },
      schemas: { "billing.prisma": BILLING_SCHEMA },
    });
    await generate(dir);
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(
      "// gato:relations:start\n  subscriptions Subscription[]\n// gato:relations:end\n",
    );
    expect(await read(dir, "prisma/schema/organizations.prisma")).toBe(
      "// gato:relations:start\n  subscriptions Subscription[]\n// gato:relations:end\n",
    );
  });

  it("does not treat a model whose name only starts with an enum name as an enum", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plans PlanChange[]" }] },
      schemas: {
        "billing.prisma": `${BILLING_SCHEMA}model PlanChange {\n  id String @id\n}\n`,
      },
    });
    await generate(dir);
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(
      "// gato:relations:start\n  plans PlanChange[]\n// gato:relations:end\n",
    );
  });

  it("keeps the shipped uploads relation lines next to the UploadVisibility enum", async () => {
    const dir = await makeProject({
      installed: {
        uploads: [
          { model: "User", field: "uploads Upload[]" },
          { model: "Organization", field: "uploads Upload[]" },
        ],
      },
      schemas: {
        "uploads.prisma": [
          "enum UploadVisibility {",
          "  PRIVATE",
          "  ORGANIZATION",
          "}",
          "",
          "model Upload {",
          "  id         String           @id",
          "  visibility UploadVisibility",
          "}",
          "",
        ].join("\n"),
      },
    });
    await generate(dir);
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(
      "// gato:relations:start\n  uploads Upload[]\n// gato:relations:end\n",
    );
  });
});

describe("generate: enum detection reads only prisma files and real declarations", () => {
  it("treats a project without prisma/schema as having no enums and generates", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
    });
    await rm(join(dir, "prisma"), { recursive: true, force: true });
    await expect(generate(dir)).resolves.toMatchObject({
      changed: expect.arrayContaining(["src/modules.generated.ts"]),
    });
    expect(existsSync(join(dir, "src/modules.generated.ts"))).toBe(true);
  });

  it.each([["notes.md"], ["README.txt"], ["plan.prisma.bak"]])(
    "ignores an enum declared in the non-prisma file %s",
    async (file) => {
      const dir = await makeProject({
        project: { billing: [{ model: "User", field: "plan Plan?" }] },
        schemas: { [file]: "enum Plan {\n  FREE\n}\n" },
      });
      await generate(dir);
      expect(await read(dir, "prisma/schema/auth.prisma")).toBe(
        "// gato:relations:start\n  plan Plan?\n// gato:relations:end\n",
      );
    },
  );

  it.each([
    ["a commented-out declaration", "// enum Plan {\n//   FREE\n// }\n"],
    ["a doc comment", "/// enum Plan {\nmodel Plan {\n  id String @id\n}\n"],
    ["a word ending in enum", "xenum Plan {\n  FREE\n}\n"],
    [
      "a field named like enum inside a model",
      "model Other {\n  id String @id\n  myenum Plan {\n}\n",
    ],
  ])("does not register an enum from %s", async (_label, content) => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
      schemas: { "billing.prisma": content },
    });
    await generate(dir);
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(
      "// gato:relations:start\n  plan Plan?\n// gato:relations:end\n",
    );
  });

  it("registers an indented enum declaration", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
      schemas: { "billing.prisma": "  enum Plan {\n    FREE\n  }\n" },
    });
    await expect(generate(dir)).rejects.toThrow(
      'Module "billing": schemaRelations line "plan Plan?" on model User is not a relation',
    );
  });

  it("registers a tab-indented enum declaration", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
      schemas: { "billing.prisma": "\tenum\tPlan\t{\n\tFREE\n}\n" },
    });
    await expect(generate(dir)).rejects.toThrow(
      'Module "billing": schemaRelations line "plan Plan?" on model User is not a relation',
    );
  });

  it("registers an enum declared after other blocks in the file", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
      schemas: {
        "billing.prisma":
          "model Subscription {\n  id String @id\n}\n\nenum Plan {\n  FREE\n}\n",
      },
    });
    await expect(generate(dir)).rejects.toThrow(
      'Module "billing": schemaRelations line "plan Plan?" on model User is not a relation',
    );
  });

  it("registers an enum whose brace sits right after the name", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
      schemas: { "billing.prisma": "enum Plan{\n  FREE\n}\n" },
    });
    await expect(generate(dir)).rejects.toThrow(
      'Module "billing": schemaRelations line "plan Plan?" on model User is not a relation',
    );
  });

  it("matches the enum name exactly, not a longer enum that starts with it", async () => {
    const dir = await makeProject({
      project: { billing: [{ model: "User", field: "plan Plan?" }] },
      schemas: {
        "billing.prisma":
          "enum PlanKind {\n  A\n}\n\nmodel Plan {\n  id String @id\n}\n",
      },
    });
    await generate(dir);
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(
      "// gato:relations:start\n  plan Plan?\n// gato:relations:end\n",
    );
  });
});
