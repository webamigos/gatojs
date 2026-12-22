// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("schema relations of the audit-logs module", () => {
  it("the manifest adds the subject and the actor relation of account rows to User", () => {
    const manifest = JSON.parse(read("gato/modules/audit-logs.json")) as {
      schemaRelations: unknown;
    };

    expect(manifest.schemaRelations).toEqual([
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
    ]);
  });

  it.each([
    'accountAuditSubjectLogs AccountAuditLog[] @relation("AccountAuditSubject")',
    'accountAuditActorLogs AccountAuditLog[] @relation("AccountAuditActor")',
  ])("the generated User relations contain %s", (relation) => {
    const region = read("prisma/schema/auth.prisma")
      .split("// gato:relations:start")[1]
      ?.split("// gato:relations:end")[0];

    expect(region).toContain(relation);
  });
});
