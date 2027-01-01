// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  findRestrictsBetweenModules,
  readModuleFiles,
} from "../../../scripts/lib/architecture/module-relations";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const MODULES = [
  { name: "core", files: ["prisma/schema/organizations.prisma"] },
  { name: "a", files: ["src/features/a/**", "prisma/schema/a*.prisma"] },
  { name: "b", files: ["prisma/schema/b.prisma"] },
];

const ORGANIZATION = {
  path: "prisma/schema/organizations.prisma",
  text: "model Organization {\n  id String @id\n}\n",
};

const ALPHA = {
  path: "prisma/schema/a.prisma",
  text: `model Alpha {
  id   String @id
  meta Json   @default("{}")

  // gato:relations:start
  betas Beta[]
  // gato:relations:end
}
`,
};

const OWN_ORGANIZATION =
  "  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)";

const REPORTED =
  "prisma/schema/b.prisma: Beta.alpha restricts the deletion of Alpha of another module, but Beta has no organizationId of its own with onDelete: Cascade";

const beta = (...fields: string[]) => ({
  path: "prisma/schema/b.prisma",
  text: [
    "model Beta {",
    "  id             String  @id",
    "  organizationId String",
    "  alphaId        String",
    ...fields,
    "}",
    "",
  ].join("\n"),
});

const alphaField = (action: string, type = "Alpha") =>
  `  alpha ${type} @relation(fields: [alphaId], references: [id]${action})`;

const problemsOf = (...fields: string[]) =>
  findRestrictsBetweenModules([ORGANIZATION, ALPHA, beta(...fields)], MODULES);

function repositorySchema() {
  return listFiles(repoRoot, "prisma/schema", (file) =>
    file.endsWith(".prisma"),
  ).map((file) => ({ path: file, text: readRepoFile(repoRoot, file) }));
}

describe("a relation that restricts the deletion of a record of another module", () => {
  it("is in the schema of this project only on models that go with their organization", () => {
    expect(
      findRestrictsBetweenModules(
        repositorySchema(),
        readModuleFiles(repoRoot),
      ),
    ).toEqual([]);
  });

  it("is found next to the real schema and the real modules", () => {
    expect(
      findRestrictsBetweenModules(
        [
          ...repositorySchema(),
          {
            path: "prisma/schema/probe.prisma",
            text: "model ArchitectureProbe {\n  id String @id\n  callId String\n  call ApiCallLog @relation(fields: [callId], references: [id], onDelete: Restrict)\n}\n",
          },
        ],
        readModuleFiles(repoRoot),
      ),
    ).toEqual([
      "prisma/schema/probe.prisma: ArchitectureProbe.call restricts the deletion of ApiCallLog of another module, but ArchitectureProbe has no organizationId of its own with onDelete: Cascade",
    ]);
  });
});

describe("findRestrictsBetweenModules", () => {
  it.each([
    ["Restrict", alphaField(", onDelete: Restrict")],
    [
      "Restrict before onUpdate",
      alphaField(", onDelete: Restrict, onUpdate: Cascade"),
    ],
    [
      "Restrict on an optional relation",
      alphaField(", onDelete: Restrict", "Alpha?"),
    ],
    ["no onDelete on a required relation", alphaField("")],
  ])("reports %s in a model without its organization", (_case, field) => {
    expect(problemsOf(field)).toEqual([REPORTED]);
  });

  it.each([
    ["restricts", "onDelete: Restrict"],
    ["sets to null", "onDelete: SetNull"],
    ["does nothing to", "onDelete: NoAction"],
  ])("reports it when the organization %s the record", (_case, action) => {
    const problems = problemsOf(
      alphaField(", onDelete: Restrict"),
      OWN_ORGANIZATION.replace("onDelete: Cascade", action),
    );

    expect(problems).toContain(REPORTED);
  });

  it("does not take a cascade through another column for the organization of the record", () => {
    expect(
      problemsOf(
        alphaField(", onDelete: Restrict"),
        "  seller Organization @relation(fields: [sellerId], references: [id], onDelete: Cascade)",
      ),
    ).toEqual([REPORTED]);
  });

  it("does not take a cascade from another model for the organization of the record", () => {
    expect(
      problemsOf(
        alphaField(", onDelete: Restrict"),
        OWN_ORGANIZATION.replace(" Organization ", " Alpha "),
      ),
    ).toEqual([REPORTED]);
  });

  it("does not take a commented relation for the organization of the record", () => {
    expect(
      problemsOf(
        alphaField(", onDelete: Restrict"),
        OWN_ORGANIZATION.replace("  organization", "  // organization"),
      ),
    ).toEqual([REPORTED]);
  });

  it("accepts Restrict in a model that goes with its organization", () => {
    expect(
      problemsOf(alphaField(", onDelete: Restrict"), OWN_ORGANIZATION),
    ).toEqual([]);
  });

  it.each([
    ["Cascade", alphaField(", onDelete: Cascade")],
    ["SetNull", alphaField(", onDelete: SetNull", "Alpha?")],
    ["NoAction", alphaField(", onDelete: NoAction")],
    ["no onDelete on an optional relation", alphaField("", "Alpha?")],
    [
      "Restrict only in a comment after the relation",
      `${alphaField("", "Alpha?")} // onDelete: Restrict`,
    ],
    [
      "a comment",
      `  // alpha Alpha @relation(fields: [alphaId], references: [id], onDelete: Restrict)`,
    ],
  ])("accepts %s", (_case, field) => {
    expect(problemsOf(field)).toEqual([]);
  });

  it("accepts Restrict between two models of one module", () => {
    const restricting = beta(alphaField(", onDelete: Restrict"));

    expect(
      findRestrictsBetweenModules(
        [ALPHA, { ...restricting, path: "prisma/schema/a-more.prisma" }],
        MODULES,
      ),
    ).toEqual([]);
  });
});
