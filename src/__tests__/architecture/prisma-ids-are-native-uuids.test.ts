// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { findIdViolations } from "@/test/prisma-schema-ids";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const BETTER_AUTH_MODELS = [
  "User",
  "Session",
  "Account",
  "Verification",
  "Organization",
  "Member",
  "Invitation",
  "TwoFactor",
  "Jwks",
  "OauthClient",
  "OauthResource",
  "OauthClientResource",
  "OauthRefreshToken",
  "OauthAccessToken",
  "OauthConsent",
  "OauthClientAssertion",
];

const VALID_ORGANIZATION =
  "model Organization {\n  id String @id @default(uuid(4)) @db.Uuid\n}";

function schemaFile(relative: string): { path: string; text: string } {
  return {
    path: relative,
    text: fs.readFileSync(path.join(repoRoot, relative), "utf8"),
  };
}

function repositorySchemaFiles(): { path: string; text: string }[] {
  return fs
    .readdirSync(path.join(repoRoot, "prisma/schema"))
    .filter((name) => name.endsWith(".prisma"))
    .map((name) => schemaFile(`prisma/schema/${name}`));
}

function file(text: string): { path: string; text: string }[] {
  return [{ path: "prisma/schema/x.prisma", text }];
}

describe("every Prisma id is a native uuid with an explicit version", () => {
  it("the repository's prisma/schema files have no violations", () => {
    expect(findIdViolations(repositorySchemaFiles())).toEqual([]);
  });

  it.runIf(fs.existsSync(path.join(repoRoot, "packages/gato-cli")))(
    "the gato-cli module fixtures have no violations next to the core schema",
    () => {
      expect(
        findIdViolations([
          ...repositorySchemaFiles(),
          schemaFile(
            "packages/gato-cli/src/__tests__/fixtures/invoices-module/prisma/schema/invoices.prisma",
          ),
          schemaFile(
            "packages/gato-cli/src/__tests__/fixtures/project-module/prisma/schema/notes.prisma",
          ),
          schemaFile(
            "packages/gato-cli/src/__tests__/fixtures/requests-module/prisma/schema/requests.prisma",
          ),
        ]),
      ).toEqual([]);
    },
  );
});

function repositorySchemaWithout(
  relative: string,
  line: string,
): { path: string; text: string }[] {
  return repositorySchemaFiles().map((schema) => {
    if (schema.path !== relative) {
      return schema;
    }
    expect(schema.text).toContain(line);
    return {
      path: schema.path,
      text: schema.text.replace(line, line.replace(" @db.Uuid", "")),
    };
  });
}

describe("id columns without a Prisma relation are native uuids", () => {
  it("reports Session.impersonatedBy without @db.Uuid", () => {
    expect(
      findIdViolations(
        repositorySchemaWithout(
          "prisma/schema/auth.prisma",
          'impersonatedBy       String?  @map("impersonated_by") @db.Uuid',
        ),
      ),
    ).toEqual([
      "prisma/schema/auth.prisma: Session.impersonatedBy must be @db.Uuid",
    ]);
  });

  it("reports Session.activeOrganizationId without @db.Uuid", () => {
    expect(
      findIdViolations(
        repositorySchemaWithout(
          "prisma/schema/auth.prisma",
          'activeOrganizationId String?  @map("active_organization_id") @db.Uuid',
        ),
      ),
    ).toEqual([
      "prisma/schema/auth.prisma: Session.activeOrganizationId must be @db.Uuid",
    ]);
  });

  it.runIf(
    fs.existsSync(path.join(repoRoot, "prisma/schema/audit-logs.prisma")),
  )("reports AuditLog.impersonatedBy without @db.Uuid", () => {
    expect(
      findIdViolations(
        repositorySchemaWithout(
          "prisma/schema/audit-logs.prisma",
          'impersonatedBy String?      @map("impersonated_by") @db.Uuid',
        ),
      ),
    ).toEqual([
      "prisma/schema/audit-logs.prisma: AuditLog.impersonatedBy must be @db.Uuid",
    ]);
  });

  it("reports Session.impersonatedBy declared as plain text in a minimal schema", () => {
    expect(
      findIdViolations(
        file(
          "model Session {\n  id String @id @default(uuid(4)) @db.Uuid\n  impersonatedBy String?\n}",
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Session.impersonatedBy must be @db.Uuid",
    ]);
  });

  it("reports AccountAuditLog.impersonatedBy declared as plain text in a minimal schema", () => {
    expect(
      findIdViolations(
        file(
          "model AccountAuditLog {\n  id String @id @default(uuid(7)) @db.Uuid\n  impersonatedBy String?\n}",
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: AccountAuditLog.impersonatedBy must be @db.Uuid",
    ]);
  });

  it.each(["OauthRefreshToken", "OauthAccessToken"])(
    "reports %s.sessionId declared as plain text in a minimal schema",
    (model) => {
      expect(
        findIdViolations(
          file(
            `model ${model} {\n  id String @id @default(uuid(4)) @db.Uuid\n  sessionId String?\n}`,
          ),
        ),
      ).toEqual([
        `prisma/schema/x.prisma: ${model}.sessionId must be @db.Uuid`,
      ]);
    },
  );

  it("accepts Session.impersonatedBy with @db.Uuid in a minimal schema", () => {
    expect(
      findIdViolations(
        file(
          "model Session {\n  id String @id @default(uuid(4)) @db.Uuid\n  impersonatedBy String? @db.Uuid\n}",
        ),
      ),
    ).toEqual([]);
  });
});

describe("findIdViolations", () => {
  it("reports a cuid id on a GatoJS model with the uuid(7) message", () => {
    expect(
      findIdViolations(file("model X {\n  id String @id @default(cuid())\n}")),
    ).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("reports a v7 id on the better-auth User model with the uuid(4) message", () => {
    expect(
      findIdViolations(
        file("model User {\n  id String @id @default(uuid(7)) @db.Uuid\n}"),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: User.id must be String @id @default(uuid(4)) @db.Uuid (better-auth model)",
    ]);
  });

  it.each(BETTER_AUTH_MODELS)(
    "treats %s as a better-auth model that needs uuid(4)",
    (model) => {
      expect(
        findIdViolations(
          file(
            `model ${model} {\n  id String @id @default(uuid(7)) @db.Uuid\n}`,
          ),
        ),
      ).toEqual([
        `prisma/schema/x.prisma: ${model}.id must be String @id @default(uuid(4)) @db.Uuid (better-auth model)`,
      ]);
    },
  );

  it.each(BETTER_AUTH_MODELS)(
    "accepts %s with uuid(4) and @db.Uuid",
    (model) => {
      expect(
        findIdViolations(
          file(
            `model ${model} {\n  id String @id @default(uuid(4)) @db.Uuid\n}`,
          ),
        ),
      ).toEqual([]);
    },
  );

  it("reports a cuid id on a better-auth model with the uuid(4) message", () => {
    expect(
      findIdViolations(
        file("model Session {\n  id String @id @default(cuid())\n}"),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Session.id must be String @id @default(uuid(4)) @db.Uuid (better-auth model)",
    ]);
  });

  it("reports a v4 id on a GatoJS model with the uuid(7) message", () => {
    expect(
      findIdViolations(
        file("model Upload {\n  id String @id @default(uuid(4)) @db.Uuid\n}"),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Upload.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("reports uuid() without a version on a GatoJS model with the uuid(7) message", () => {
    expect(
      findIdViolations(
        file("model Upload {\n  id String @id @default(uuid()) @db.Uuid\n}"),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Upload.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("reports a uuid(7) id without @db.Uuid", () => {
    expect(
      findIdViolations(
        file("model Upload {\n  id String @id @default(uuid(7))\n}"),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Upload.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("accepts a GatoJS model with uuid(7), @db.Uuid and a column map", () => {
    expect(
      findIdViolations(
        file(
          'model Upload {\n  id String @id @default(uuid(7)) @db.Uuid\n  name String\n\n  @@map("uploads")\n}',
        ),
      ),
    ).toEqual([]);
  });

  it("reports a text foreign key that references Organization.id", () => {
    expect(
      findIdViolations(
        file(
          `${VALID_ORGANIZATION}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  organizationId String\n  organization Organization @relation(fields: [organizationId], references: [id])\n}`,
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Note.organizationId references Organization.id and must be @db.Uuid",
    ]);
  });

  it("reports an optional text foreign key with a column map", () => {
    expect(
      findIdViolations(
        file(
          `${VALID_ORGANIZATION}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  organizationId String? @map("organization_id")\n  organization Organization? @relation(fields: [organizationId], references: [id], onDelete: Cascade)\n}`,
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Note.organizationId references Organization.id and must be @db.Uuid",
    ]);
  });

  it("accepts a foreign key with @map and @db.Uuid", () => {
    expect(
      findIdViolations(
        file(
          `${VALID_ORGANIZATION}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  organizationId String @map("organization_id") @db.Uuid\n  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)\n}`,
        ),
      ),
    ).toEqual([]);
  });

  it("reports the referencing file's path when the target model lives in another file", () => {
    expect(
      findIdViolations([
        {
          path: "prisma/schema/organizations.prisma",
          text: VALID_ORGANIZATION,
        },
        {
          path: "prisma/schema/notes.prisma",
          text: "model Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  organizationId String\n  organization Organization @relation(fields: [organizationId], references: [id])\n}",
        },
      ]),
    ).toEqual([
      "prisma/schema/notes.prisma: Note.organizationId references Organization.id and must be @db.Uuid",
    ]);
  });

  it("names the referenced model in the foreign key message", () => {
    expect(
      findIdViolations(
        file(
          "model User {\n  id String @id @default(uuid(4)) @db.Uuid\n}\n\nmodel Upload {\n  id String @id @default(uuid(7)) @db.Uuid\n  uploadedById String\n  uploadedBy User @relation(fields: [uploadedById], references: [id])\n}",
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Upload.uploadedById references User.id and must be @db.Uuid",
    ]);
  });

  it("ignores text fields that are not foreign keys", () => {
    expect(
      findIdViolations(
        file(
          "model AuditLog {\n  id String @id @default(uuid(7)) @db.Uuid\n  entityId String?\n  credentialId String?\n}",
        ),
      ),
    ).toEqual([]);
  });

  it("accepts a text foreign key that references a non-id column", () => {
    expect(
      findIdViolations(
        file(
          "model Organization {\n  id String @id @default(uuid(4)) @db.Uuid\n  slug String @unique\n}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  orgSlug String\n  organization Organization @relation(fields: [orgSlug], references: [slug])\n}",
        ),
      ),
    ).toEqual([]);
  });

  it("accepts a relation to a model with only a composite @@id", () => {
    expect(
      findIdViolations(
        file(
          "model Pair {\n  a String\n  b String\n\n  @@id([a, b])\n}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  pairA String\n  pairB String\n  pair Pair @relation(fields: [pairA, pairB], references: [a, b])\n}",
        ),
      ),
    ).toEqual([]);
  });

  it("reports an Int id even with uuid(7) and @db.Uuid", () => {
    expect(
      findIdViolations(
        file("model X {\n  id Int @id @default(uuid(7)) @db.Uuid\n}"),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("reports a text foreign key with spaces inside the relation brackets", () => {
    expect(
      findIdViolations(
        file(
          `${VALID_ORGANIZATION}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  organizationId String\n  organization Organization @relation(fields: [ organizationId ], references: [ id ])\n}`,
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Note.organizationId references Organization.id and must be @db.Uuid",
    ]);
  });

  it("reports a text foreign key in a named relation", () => {
    expect(
      findIdViolations(
        file(
          `${VALID_ORGANIZATION}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  organizationId String\n  organization Organization @relation("NoteOrganization", fields: [organizationId], references: [id])\n}`,
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Note.organizationId references Organization.id and must be @db.Uuid",
    ]);
  });

  it("reports a text foreign key with no space after fields: and references:", () => {
    expect(
      findIdViolations(
        file(
          `${VALID_ORGANIZATION}\n\nmodel Note {\n  id String @id @default(uuid(7)) @db.Uuid\n  organizationId String\n  organization Organization @relation(fields:[organizationId], references:[id])\n}`,
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: Note.organizationId references Organization.id and must be @db.Uuid",
    ]);
  });

  it("reads a model declared with two spaces before its name", () => {
    expect(
      findIdViolations(file("model  X {\n  id String @id @default(cuid())\n}")),
    ).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("reads a model declared with no space before its brace", () => {
    expect(
      findIdViolations(file("model X{\n  id String @id @default(cuid())\n}")),
    ).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("does not read a model declaration inside a comment", () => {
    expect(
      findIdViolations(
        file(
          "// model Legacy {\nmodel X {\n  id String @id @default(cuid())\n}",
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("keeps reading a model past a brace inside a default value", () => {
    expect(
      findIdViolations(
        file(
          'model X {\n  meta Json @default("{}")\n  id String @id @default(cuid())\n}',
        ),
      ),
    ).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("finds @id written after another attribute", () => {
    expect(
      findIdViolations(file("model X {\n  id String @default(cuid()) @id\n}")),
    ).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("finds @id written as the last token of the line", () => {
    expect(findIdViolations(file("model X {\n  id String @id\n}"))).toEqual([
      "prisma/schema/x.prisma: X.id must be String @id @default(uuid(7)) @db.Uuid",
    ]);
  });

  it("accepts @db.Uuid written before another attribute", () => {
    expect(
      findIdViolations(
        file(
          `${VALID_ORGANIZATION}\n\nmodel Note {\n  id String @id @db.Uuid @default(uuid(7))\n  organizationId String @db.Uuid @map("organization_id")\n  organization Organization @relation(fields: [organizationId], references: [id])\n}`,
        ),
      ),
    ).toEqual([]);
  });

  test.prop([
    fc
      .stringMatching(/^[A-Z][A-Za-z0-9]{0,15}$/)
      .filter((name) => !BETTER_AUTH_MODELS.includes(name)),
  ])(
    "any GatoJS model name with a cuid id gets the uuid(7) message and passes with uuid(7)",
    (model) => {
      expect(
        findIdViolations(
          file(`model ${model} {\n  id String @id @default(cuid())\n}`),
        ),
      ).toEqual([
        `prisma/schema/x.prisma: ${model}.id must be String @id @default(uuid(7)) @db.Uuid`,
      ]);
      expect(
        findIdViolations(
          file(
            `model ${model} {\n  id String @id @default(uuid(7)) @db.Uuid\n}`,
          ),
        ),
      ).toEqual([]);
    },
  );
});
