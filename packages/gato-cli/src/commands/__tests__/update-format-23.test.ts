import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
  writeKitModule,
} from "../../__tests__/helpers.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { spawnRunner } from "../../process/runner.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

afterEach(async () => {
  await removeTempDirs();
});

const AUDIT_SCHEMA = "prisma/schema/audit-logs.prisma";
const AUTH_SCHEMA = "prisma/schema/auth.prisma";
const ORGANIZATIONS_SCHEMA = "prisma/schema/organizations.prisma";

const AUDIT_LOG_MODEL = `model AuditLog {
  id             String        @id
  organizationId String
  userId         String?
  organization   Organization  @relation(fields: [organizationId], references: [id])
  user           User?         @relation(fields: [userId], references: [id])
}
`;

const ACCOUNT_AUDIT_LOG_MODEL = `model AccountAuditLog {
  id            String  @id
  subjectUserId String?
  actorUserId   String?
  subject       User?   @relation("AccountAuditSubject", fields: [subjectUserId], references: [id], onDelete: Cascade)
  actor         User?   @relation("AccountAuditActor", fields: [actorUserId], references: [id], onDelete: SetNull)
}
`;

const RELATIONS_BEFORE = [
  { model: "User", field: "auditLogs AuditLog[]" },
  { model: "Organization", field: "auditLogs AuditLog[]" },
];

const RELATIONS_AFTER = [
  { model: "User", field: "auditLogs AuditLog[]" },
  { model: "Organization", field: "auditLogs AuditLog[]" },
  {
    model: "User",
    field:
      'accountAuditSubjectLogs AccountAuditLog[] @relation("AccountAuditSubject")',
  },
  {
    model: "User",
    field:
      'accountAuditActorLogs AccountAuditLog[] @relation("AccountAuditActor")',
  },
];

async function editJson(
  dir: string,
  relative: string,
  edit: (json: Record<string, unknown>) => void,
): Promise<void> {
  const path = join(dir, relative);
  const json = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  edit(json);
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

async function writeAuditLogs(
  kitDir: string,
  input: { version: string; schema: string; relations: unknown[] },
): Promise<void> {
  await writeKitModule(kitDir, {
    name: "audit-logs",
    version: input.version,
    files: {
      "src/features/audit-logs/module.ts":
        'export default { key: "audit-logs" };\n',
      [AUDIT_SCHEMA]: input.schema,
    },
  });
  await editJson(kitDir, "gato/modules/audit-logs.json", (json) => {
    json.files = [AUDIT_SCHEMA, "src/features/audit-logs/**"];
    json.schemaRelations = input.relations;
  });
}

async function makeFormat22Kit(targetFormat: number): Promise<string> {
  return makeTaggedKit(
    async (kitDir) => {
      await editJson(kitDir, "gato/gato.json", (json) => {
        json.gatoFormat = targetFormat;
      });
      await writeAuditLogs(kitDir, {
        version: "0.10.0",
        schema: `${AUDIT_LOG_MODEL}\n${ACCOUNT_AUDIT_LOG_MODEL}`,
        relations: RELATIONS_AFTER,
      });
    },
    async (kitDir) => {
      await editJson(kitDir, "gato/gato.json", (json) => {
        json.gatoFormat = 22;
      });
      await editJson(kitDir, "gato/modules/core.json", (json) => {
        json.files = (json.files as string[]).flatMap((file) =>
          file === "prisma/schema/**"
            ? [AUTH_SCHEMA, ORGANIZATIONS_SCHEMA]
            : [file],
        );
      });
      await writeAuditLogs(kitDir, {
        version: "0.9.1",
        schema: AUDIT_LOG_MODEL,
        relations: RELATIONS_BEFORE,
      });
    },
  );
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

async function read(dir: string, relative: string): Promise<string> {
  return readFile(join(dir, relative), "utf8");
}

interface State {
  gatoFormat: number;
  modules: Record<string, { version: string }>;
}

async function readState(dir: string): Promise<State> {
  return JSON.parse(await read(dir, ".gato/state.json")) as State;
}

describe("update across the gatoFormat 23 bump", () => {
  it("a project on gatoFormat 22 with audit-logs gets the AccountAuditLog model and ends on 23", async () => {
    const kitDir = await makeFormat22Kit(23);
    const dir = await createProjectFromTag(kitDir, "app", ["audit-logs"]);
    expect((await readState(dir)).gatoFormat).toBe(22);
    expect(await read(dir, AUDIT_SCHEMA)).not.toContain("AccountAuditLog");

    const result = await updateTo020(kitDir, dir);

    expect(result).toEqual({ exitCode: 0 });
    expect(await read(dir, AUDIT_SCHEMA)).toContain("model AccountAuditLog {");
    const state = await readState(dir);
    expect(state.gatoFormat).toBe(23);
    expect(state.modules["audit-logs"]?.version).toBe("0.10.0");
  });

  it("the User model gains the subject and the actor relation and Organization gains none", async () => {
    const kitDir = await makeFormat22Kit(23);
    const dir = await createProjectFromTag(kitDir, "app", ["audit-logs"]);
    expect(await read(dir, AUTH_SCHEMA)).toBe(`model User {
  id String @id
  // gato:relations:start
  auditLogs AuditLog[]
  // gato:relations:end
}
`);

    const result = await updateTo020(kitDir, dir);

    expect(result).toEqual({ exitCode: 0 });
    expect(await read(dir, AUTH_SCHEMA)).toBe(`model User {
  id String @id
  // gato:relations:start
  auditLogs AuditLog[]
  accountAuditSubjectLogs AccountAuditLog[] @relation("AccountAuditSubject")
  accountAuditActorLogs AccountAuditLog[] @relation("AccountAuditActor")
  // gato:relations:end
}
`);
    expect(await read(dir, ORGANIZATIONS_SCHEMA)).toBe(`model Organization {
  id String @id
  // gato:relations:start
  auditLogs AuditLog[]
  // gato:relations:end
}
`);
  });

  it("a project without audit-logs ends on 23 and gets neither the model nor the relations", async () => {
    const kitDir = await makeFormat22Kit(23);
    const dir = await createProjectFromTag(kitDir, "app", []);

    const result = await updateTo020(kitDir, dir);

    expect(result).toEqual({ exitCode: 0 });
    expect((await readState(dir)).gatoFormat).toBe(23);
    expect(existsSync(join(dir, AUDIT_SCHEMA))).toBe(false);
    expect(await read(dir, AUTH_SCHEMA)).not.toContain("AccountAuditLog");
  });

  it("a target on gatoFormat 28 is refused with the update gato-cli message and changes nothing", async () => {
    const kitDir = await makeFormat22Kit(28);
    const dir = await createProjectFromTag(kitDir, "app", ["audit-logs"]);
    const before = await snapshotDir(dir, IGNORE);

    await expect(updateTo020(kitDir, dir)).rejects.toThrow(
      new Error(
        "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );

    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});
