import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import { makeArchiveProject, ORDER_BLOCK } from "./archive-project.js";
import { expectRefusal, runGenerate, runOk } from "./archive-runner.js";

function newCommand(name: string, kind: string): string[] {
  return ["command", "shop", name, "--kind", kind];
}

async function expectAccepted(
  name: string,
  kind: string,
  prisma?: string,
): Promise<void> {
  const report = await runOk(
    await makeArchiveProject({ prisma }),
    newCommand(name, kind),
  );
  expect(report.created).toContain(
    `src/features/shop/services/commands/${name}-command.ts`,
  );
}

beforeEach(() => {
  runGenerate.mockClear();
});

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new command: a reserved word as the name", () => {
  it.each([
    ["create", "create-order"],
    ["update", "update-order"],
    ["delete", "delete-order"],
    ["archive", "archive-order"],
    ["restore", "restore-order"],
    ["custom", "delete-shop"],
  ])(
    "refuses delete with --kind %s and suggests %s",
    async (kind, suggestion) => {
      await expectRefusal(
        await makeArchiveProject(),
        newCommand("delete", kind),
        `Command name "delete" clashes with delete, which already has a meaning in the generated code; choose another name such as ${suggestion}`,
      );
    },
  );

  it.each([
    "arguments",
    "await",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "debugger",
    "default",
    "do",
    "else",
    "enum",
    "eval",
    "export",
    "extends",
    "false",
    "finally",
    "for",
    "function",
    "if",
    "implements",
    "import",
    "in",
    "instanceof",
    "interface",
    "let",
    "new",
    "null",
    "package",
    "private",
    "protected",
    "public",
    "return",
    "static",
    "super",
    "switch",
    "this",
    "throw",
    "true",
    "try",
    "typeof",
    "var",
    "void",
    "while",
    "with",
    "yield",
  ])("refuses %s, which cannot name a constant in a module", async (word) => {
    await expectRefusal(
      await makeArchiveProject(),
      newCommand(word, "custom"),
      `Command name "${word}" clashes with ${word}, which already has a meaning in the generated code; choose another name such as ${word}-shop`,
    );
  });

  it("refuses it in a dry run too", async () => {
    await expectRefusal(
      await makeArchiveProject(),
      [...newCommand("delete", "delete"), "--dry-run"],
      'Command name "delete" clashes with delete, which already has a meaning in the generated code; choose another name such as delete-order',
    );
  });

  it.each([
    "async",
    "context",
    "created",
    "delete-order",
    "get",
    "import-orders",
    "new-order",
    "type",
    "undefined",
  ])("accepts %s, which is not reserved", async (name) => {
    await expectAccepted(name, "custom");
  });
});

describe("gato new command: a name that the generated code uses", () => {
  it.each([
    ["custom", "run-command", "runCommand", "run-command-shop"],
    ["custom", "define-command", "defineCommand", "define-command-shop"],
    ["create", "run-command", "runCommand", "create-order"],
    ["create", "prisma", "prisma", "create-order"],
    ["update", "define-command", "defineCommand", "update-order"],
    ["update", "failure", "failure", "update-order"],
    ["update", "prisma", "prisma", "update-order"],
    ["delete", "failure", "failure", "delete-order"],
    ["delete", "prisma", "prisma", "delete-order"],
    ["delete", "any-archive-state", "anyArchiveState", "delete-order"],
    ["archive", "archive-input-schema", "archiveInputSchema", "archive-order"],
    ["archive", "define-command", "defineCommand", "archive-order"],
    ["archive", "run-command", "runCommand", "archive-order"],
    ["archive", "run-archive", "runArchive", "archive-order"],
    ["archive", "order-archive", "orderArchive", "archive-order"],
    ["restore", "archive-input-schema", "archiveInputSchema", "restore-order"],
    ["restore", "define-command", "defineCommand", "restore-order"],
    ["restore", "run-command", "runCommand", "restore-order"],
    ["restore", "run-restore", "runRestore", "restore-order"],
    ["restore", "order-archive", "orderArchive", "restore-order"],
  ])(
    "refuses --kind %s %s because of the import %s and suggests %s",
    async (kind, name, taken, suggestion) => {
      await expectRefusal(
        await makeArchiveProject(),
        newCommand(name, kind),
        `Command name "${name}" clashes with ${taken}, which already has a meaning in the generated code; choose another name such as ${suggestion}`,
      );
    },
  );

  it.each([
    ["custom", "run", "runCommand", "run-shop"],
    ["custom", "define", "defineCommand", "define-shop"],
    ["custom", "operation", "OperationResult", "operation-shop"],
    ["create", "operation", "OperationResult", "create-order"],
    ["update", "id", "idSchema", "update-order"],
    ["delete", "id", "idSchema", "delete-order"],
    ["archive", "run", "runCommand", "archive-order"],
    ["restore", "define", "defineCommand", "restore-order"],
  ])(
    "refuses --kind %s %s, whose function, type or schema would be a second %s",
    async (kind, name, taken, suggestion) => {
      await expectRefusal(
        await makeArchiveProject(),
        newCommand(name, kind),
        `Command name "${name}" clashes with ${taken}, which already has a meaning in the generated code; choose another name such as ${suggestion}`,
      );
    },
  );

  it.each([
    ["custom", "input", "input-shop"],
    ["custom", "confirmation", "confirmation-shop"],
    ["delete", "input", "delete-order"],
    ["archive", "confirmation", "archive-order"],
  ])(
    "refuses --kind %s %s, because the parameter hides the command",
    async (kind, name, suggestion) => {
      await expectRefusal(
        await makeArchiveProject(),
        newCommand(name, kind),
        `Command name "${name}" clashes with ${name}, which already has a meaning in the generated code; choose another name such as ${suggestion}`,
      );
    },
  );

  it.each([
    ["archive", "run-restore"],
    ["archive", "failure"],
    ["archive", "prisma"],
    ["archive", "operation"],
    ["archive", "id"],
    ["restore", "run-archive"],
    ["custom", "run-archive"],
    ["custom", "order-archive"],
    ["custom", "archive-input-schema"],
    ["custom", "failure"],
    ["custom", "prisma"],
    ["create", "failure"],
    ["create", "any-archive-state"],
    ["update", "any-archive-state"],
    ["delete", "order-archive"],
  ])(
    "accepts --kind %s %s, because that file does not use the name",
    async (kind, name) => {
      await expectAccepted(name, kind);
    },
  );

  it("accepts any-archive-state for a delete of a model without archive columns", async () => {
    await expectAccepted("any-archive-state", "delete", ORDER_BLOCK);
  });
});
