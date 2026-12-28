import { describe, expect, it } from "vitest";
import { addWorkflow } from "../workflows-file.js";
import { withWindowsLineEnds } from "./workflow-project.js";

const PATH = "src/features/invoices/workflows.ts";

const REGISTER_IMPORT =
  'import { defineWorkflows, registered } from "@/features/workflows/register";\n';
const INVOICE_IMPORT =
  'import { invoiceWorkflow } from "./invoice-workflow";\n';
const CREDIT_NOTE_IMPORT =
  'import { creditNoteWorkflow } from "./credit-note-workflow";\n';

const INVOICE_ENTRY = `  registered({
    workflow: invoiceWorkflow,
    labelKey: "invoice",
    event: "invoices.invoice-transitioned",
    describe: ({ id, number }) => ({ label: number, href: \`/invoices/\${id}\` }),
  }),
`;
const CREDIT_NOTE_ENTRY = `  registered({
    workflow: creditNoteWorkflow,
    labelKey: "credit-note",
    event: "invoices.credit-note-transitioned",
    describe: ({ id }) => ({ label: id, href: "/invoices" }),
  }),
`;

function fileWith(imports: string, entries: string): string {
  return `${imports}
export const workflows = defineWorkflows([
${entries}]);
`;
}

const ONE = fileWith(`${REGISTER_IMPORT}${INVOICE_IMPORT}`, INVOICE_ENTRY);

function addCreditNote(source: string) {
  return addWorkflow(source, {
    path: PATH,
    workflow: "creditNoteWorkflow",
    entry: CREDIT_NOTE_ENTRY,
    imports: [
      { name: "registered", from: "@/features/workflows/register" },
      { name: "creditNoteWorkflow", from: "./credit-note-workflow" },
    ],
  });
}

function expectRefused(source: string): void {
  const result = addCreditNote(source);

  expect(result).not.toHaveProperty("next");
  expect(result).toEqual({ problem: expect.stringContaining(PATH) });
  expect(result).toEqual({
    problem: expect.stringContaining("workflow: creditNoteWorkflow,"),
  });
  expect(result).toEqual({
    problem: expect.stringContaining(
      'event: "invoices.credit-note-transitioned",',
    ),
  });
}

describe("addWorkflow", () => {
  it("adds the entry after the others and imports only the new definition", () => {
    expect(addCreditNote(ONE)).toEqual({
      next: fileWith(
        `${REGISTER_IMPORT}${INVOICE_IMPORT}${CREDIT_NOTE_IMPORT}`,
        `${INVOICE_ENTRY}${CREDIT_NOTE_ENTRY}`,
      ),
    });
  });

  it("does not import a definition the file already imports", () => {
    const imports = `${REGISTER_IMPORT}${INVOICE_IMPORT}${CREDIT_NOTE_IMPORT}`;

    expect(addCreditNote(fileWith(imports, INVOICE_ENTRY))).toEqual({
      next: fileWith(imports, `${INVOICE_ENTRY}${CREDIT_NOTE_ENTRY}`),
    });
  });

  it("reads code, not a call or a bracket in a comment or a text", () => {
    const imports = `${REGISTER_IMPORT}${INVOICE_IMPORT}`;
    const entry = INVOICE_ENTRY.replace(
      "    labelKey",
      '    // WHY: export const workflows = defineWorkflows([ ]) was here\n    note: "]);",\n    labelKey',
    );

    expect(addCreditNote(fileWith(imports, entry))).toEqual({
      next: fileWith(
        `${imports}${CREDIT_NOTE_IMPORT}`,
        `${entry}${CREDIT_NOTE_ENTRY}`,
      ),
    });
  });

  it("keeps the code after the call byte for byte", () => {
    const rest = "\nexport const names  =  ['invoice'];\n";
    const result = addCreditNote(`${ONE}${rest}`);

    expect(result).toEqual({ next: expect.stringMatching(/'invoice'\];\n$/) });
    expect(result).toEqual({
      next: expect.stringContaining(`${CREDIT_NOTE_ENTRY}]);\n${rest}`),
    });
  });

  it.each([
    ["alone", CREDIT_NOTE_ENTRY],
    ["after another one", `${INVOICE_ENTRY}${CREDIT_NOTE_ENTRY}`],
    ["before another one", `${CREDIT_NOTE_ENTRY}${INVOICE_ENTRY}`],
  ])(
    "changes nothing when the identical entry is there %s",
    (_where, entries) => {
      const source = fileWith(
        `${REGISTER_IMPORT}${INVOICE_IMPORT}${CREDIT_NOTE_IMPORT}`,
        entries,
      );

      expect(addCreditNote(source)).toEqual({ next: source });
      expect(addCreditNote(withWindowsLineEnds(source))).toEqual({
        next: withWindowsLineEnds(source),
      });
    },
  );

  it("keeps the line ends of a Windows file", () => {
    expect(addCreditNote(withWindowsLineEnds(ONE))).toEqual({
      next: withWindowsLineEnds(
        fileWith(
          `${REGISTER_IMPORT}${INVOICE_IMPORT}${CREDIT_NOTE_IMPORT}`,
          `${INVOICE_ENTRY}${CREDIT_NOTE_ENTRY}`,
        ),
      ),
    });
  });

  it.each([
    ["event", "credit-note-transitioned", "credit-note-changed"],
    ["link", 'href: "/invoices"', 'href: "/credit-notes"'],
  ])("refuses an entry of the workflow with another %s", (_part, from, to) => {
    const result = addCreditNote(
      fileWith(
        `${REGISTER_IMPORT}${CREDIT_NOTE_IMPORT}`,
        CREDIT_NOTE_ENTRY.replace(from, to),
      ),
    );

    expect(result).not.toHaveProperty("next");
    expect(result).toEqual({
      problem: expect.stringContaining("creditNoteWorkflow"),
    });
  });

  it.each([
    ["an empty file", ""],
    ["a list without the call", "export const workflows = [];\n"],
    [
      "a list kept in a variable",
      `${REGISTER_IMPORT}import { list } from "./list";\n\nexport const workflows = defineWorkflows(list);\n`,
    ],
    [
      "a spread list",
      ONE.replace("  registered({", "  ...others,\n  registered({"),
    ],
    [
      "a list under another name",
      ONE.replace("const workflows", "const invoiceWorkflows"),
    ],
    ["a call that never ends", ONE.replace(/\]\);\n$/, "")],
    [
      "a call that is only in a comment",
      `/*\n${ONE}*/\nexport const workflows = load();\n`,
    ],
    [
      "another value with the name of the definition",
      ONE.replace(
        "\nexport",
        '\nconst creditNoteWorkflow = "credit-note";\n\nexport',
      ),
    ],
  ])("refuses %s and gives the lines to add", (_name, source) => {
    expectRefused(source);
  });
});

describe("addWorkflow with a file it must not damage", () => {
  const LINES_BY_HAND = `Cannot edit workflows in src/features/invoices/workflows.ts; add these lines by hand and run the command again:
import { registered } from "@/features/workflows/register";
import { creditNoteWorkflow } from "./credit-note-workflow";
  registered({
    workflow: creditNoteWorkflow,
    labelKey: "credit-note",
    event: "invoices.credit-note-transitioned",
    describe: ({ id }) => ({ label: id, href: "/invoices" }),
  }),`;

  it.each([
    ["a last entry without a comma", ONE.replace("  }),\n]);", "  })\n]);")],
    ["a second argument", ONE.replace("\n]);\n", "\n], OPTIONS);\n")],
    [
      "a file that starts with another list",
      `export const invoices = defineWorkflows([
${INVOICE_ENTRY}]);

${REGISTER_IMPORT}${INVOICE_IMPORT}`,
    ],
    [
      "an entry whose definition is not imported",
      fileWith(REGISTER_IMPORT, CREDIT_NOTE_ENTRY),
    ],
  ])("refuses %s with the exact lines to add", (_name, source) => {
    expect(addCreditNote(source)).toEqual({ problem: LINES_BY_HAND });
  });

  it("gives the exact entry when the workflow has other values", () => {
    expect(
      addCreditNote(
        fileWith(
          `${REGISTER_IMPORT}${CREDIT_NOTE_IMPORT}`,
          CREDIT_NOTE_ENTRY.replace('"credit-note"', '"note"'),
        ),
      ),
    ).toEqual({
      problem: `creditNoteWorkflow is already registered in src/features/invoices/workflows.ts with other values; change the entry to these lines and run the command again:
  registered({
    workflow: creditNoteWorkflow,
    labelKey: "credit-note",
    event: "invoices.credit-note-transitioned",
    describe: ({ id }) => ({ label: id, href: "/invoices" }),
  }),`,
    });
  });
});
