import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { usage } from "../../cli.js";
import { readWorkflowDefinitions } from "../workflow-definitions.js";
import {
  expectNothingWritten,
  expectRefusal,
  read,
  run,
  runGenerate,
  runOk,
} from "./archive-runner.js";
import { writeProjectFile } from "./fixture-project.js";
import {
  CREDIT_NOTE_BLOCK,
  INVOICE_BLOCK,
  INVOICE_DEFINITION,
  INVOICE_REGISTRATIONS,
  INVOICE_WIRING_TEST,
  INVOICE_WITH_STATUS_BLOCK,
  INVOICES_EVENTS,
  INVOICES_MODULE,
  INVOICES_MODULE_WITH_WORKFLOW,
  makeWorkflowProject,
  TRANSITION_INVOICE_COMMAND,
  withWindowsLineEnds,
} from "./workflow-project.js";

const FEATURE_DIR = "src/features/invoices";
const STATE = ".gato/state.json";
const SCHEMA = "prisma/schema/invoices.prisma";
const MODULE = `${FEATURE_DIR}/module.ts`;
const CATALOG = `${FEATURE_DIR}/extension-points.json`;
const EVENTS = `${FEATURE_DIR}/events.ts`;
const WORKFLOWS = `${FEATURE_DIR}/workflows.ts`;
const DEFINITION = `${FEATURE_DIR}/invoice-workflow.ts`;
const COMMAND = `${FEATURE_DIR}/services/commands/transition-invoice-command.ts`;
const WIRING_TEST = `${FEATURE_DIR}/__tests__/invoice-workflow.test.ts`;
const EN = `${FEATURE_DIR}/i18n/en.json`;
const DE = `${FEATURE_DIR}/i18n/de.json`;

const NEW_INVOICE = ["workflow", "invoices", "invoice"];
const NEW_CREDIT_NOTE = [
  "workflow",
  "invoices",
  "credit-note",
  "--model",
  "CreditNote",
];
const TWO_MODELS = `${INVOICE_BLOCK}\n${CREDIT_NOTE_BLOCK}`;
const NAME_RULE =
  "use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters";

const LABELS = {
  "status-draft": "Draft",
  "status-submitted": "Submitted",
  "status-approved": "Approved",
  "status-rejected": "Rejected",
  "transition-submit": "Submit",
  "transition-approve": "Approve",
  "transition-reject": "Reject",
  "transition-withdraw": "Withdraw",
};

let projectDir: string;

beforeEach(async () => {
  runGenerate.mockReset();
  runGenerate.mockImplementation(async () => {});
  projectDir = await makeWorkflowProject();
});

afterAll(async () => {
  await removeTempDirs();
});

async function readJson(dir: string, path: string) {
  return JSON.parse(await read(dir, path));
}

async function refusedText(dir: string, argv: string[]): Promise<string> {
  const before = await snapshotDir(dir, []);
  runGenerate.mockClear();
  const outcome = await run(dir, argv);
  expect(outcome).toEqual({
    exitCode: 1,
    stdout: "",
    stderr: expect.stringMatching(/^Nothing was written:\n- /),
  });
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
  return outcome.stderr;
}

describe("gato new workflow: the files", () => {
  it("creates five files and edits the module, the catalogue, the texts, the model and the state", async () => {
    const report = await runOk(projectDir, NEW_INVOICE);

    expect(report.created.sort()).toEqual([
      WIRING_TEST,
      EVENTS,
      DEFINITION,
      COMMAND,
      WORKFLOWS,
    ]);
    expect(report.updated.sort()).toEqual([STATE, SCHEMA, CATALOG, EN, MODULE]);
    expect(report.skipped).toEqual([]);
  });

  it("writes only what the report lists", async () => {
    const before = await snapshotDir(projectDir, []);
    const report = await runOk(projectDir, NEW_INVOICE);
    const after = await snapshotDir(projectDir, []);

    expect(
      Object.keys(after)
        .filter((path) => after[path] !== before[path])
        .sort(),
    ).toEqual([...report.created, ...report.updated].sort());
  });

  it("adds the status, the date and the index to the model", async () => {
    await runOk(projectDir, NEW_INVOICE);

    expect(await read(projectDir, SCHEMA)).toBe(INVOICE_WITH_STATUS_BLOCK);
  });

  it("writes the definition with its key, model, fields and first status", async () => {
    await runOk(projectDir, NEW_INVOICE);
    const definition = await read(projectDir, DEFINITION);

    for (const line of [
      'import { defineWorkflow } from "@/features/workflows/define-workflow";',
      "export const invoiceWorkflow = defineWorkflow({",
      '  key: "invoices.invoice",',
      '  model: "Invoice",',
      '  field: "status",',
      '  since: "statusSince",',
      '  initial: "draft",',
    ]) {
      expect(definition.split("\n")).toContain(line);
    }
    expect(definition.split("decision: true")).toHaveLength(3);
    expect(definition.split('"invoices.submit-invoice"')).toHaveLength(3);
    expect(definition.split('"invoices.decide-invoice"')).toHaveLength(3);
  });

  it("writes the command that runs the transition and emits its event", async () => {
    await runOk(projectDir, NEW_INVOICE);

    expect(await read(projectDir, COMMAND)).toBe(TRANSITION_INVOICE_COMMAND);
  });

  it("declares the event with the payload of a transition", async () => {
    await runOk(projectDir, NEW_INVOICE);

    expect(await read(projectDir, EVENTS)).toBe(INVOICES_EVENTS);
  });

  it("registers the workflow under the name that gato generate looks for", async () => {
    await runOk(projectDir, NEW_INVOICE);
    const lines = (await read(projectDir, WORKFLOWS)).split("\n");

    for (const line of [
      'import { defineWorkflows, registered } from "@/features/workflows/register";',
      'import { invoiceWorkflow } from "./invoice-workflow";',
      "export const workflows = defineWorkflows([",
      "    workflow: invoiceWorkflow,",
      '    event: "invoices.invoice-transitioned",',
    ]) {
      expect(lines).toContain(line);
    }
  });

  it("requires workflows, lists the command and declares two permissions in the module", async () => {
    await runOk(projectDir, NEW_INVOICE);

    expect(await read(projectDir, MODULE)).toBe(INVOICES_MODULE_WITH_WORKFLOW);
  });

  it("requires workflows in the manifest too", async () => {
    await runOk(projectDir, NEW_INVOICE);
    const { projectModules, modules } = await readJson(projectDir, STATE);

    expect(projectModules.invoices.manifest).toMatchObject({
      name: "invoices",
      requires: ["workflows"],
      files: ["src/features/invoices/**", SCHEMA],
    });
    expect(Object.keys(modules).sort()).toEqual([
      "api-keys",
      "core",
      "workflows",
    ]);
  });

  it("describes the command, the event and the permissions in the catalogue", async () => {
    await runOk(projectDir, NEW_INVOICE);
    const entry = {
      stability: "experimental",
      description: expect.stringMatching(/\S/),
    };

    expect(await readJson(projectDir, CATALOG)).toEqual({
      stability: "experimental",
      description: "Invoices",
      commands: { "invoices.transition-invoice": entry },
      events: { "invoices.invoice-transitioned": entry },
      permissions: {
        "invoices.submit-invoice": entry,
        "invoices.decide-invoice": entry,
      },
    });
  });

  it("runs gato generate once, after the files are written", async () => {
    const seen: string[] = [];
    runGenerate.mockImplementation(async (dir) => {
      seen.push(await read(dir, COMMAND));
    });
    await runOk(projectDir, NEW_INVOICE);

    expect(seen).toEqual([TRANSITION_INVOICE_COMMAND]);
  });

  it("names the files after the workflow, not after the model", async () => {
    const dir = await makeWorkflowProject({ prisma: TWO_MODELS });
    const report = await runOk(dir, [
      "workflow",
      "invoices",
      "refund",
      "--model",
      "CreditNote",
    ]);

    expect(report.created).toContain(`${FEATURE_DIR}/refund-workflow.ts`);
    expect(report.created).toContain(
      `${FEATURE_DIR}/services/commands/transition-refund-command.ts`,
    );
    const definition = await read(dir, `${FEATURE_DIR}/refund-workflow.ts`);
    expect(definition).toContain('  key: "invoices.refund",\n');
    expect(definition).toContain('  model: "CreditNote",\n');
    const schema = await read(dir, SCHEMA);
    expect(schema.startsWith(`${INVOICE_BLOCK}\n`)).toBe(true);
    expect(
      schema.split("@@index([organizationId, status, statusSince])"),
    ).toHaveLength(2);
  });
});

describe("gato new workflow: the texts", () => {
  it("writes a text for every label, permission and error in English", async () => {
    await runOk(projectDir, NEW_INVOICE);

    expect(await readJson(projectDir, EN)).toMatchObject({
      nav: "Invoices",
      title: "Invoices",
      ...LABELS,
      "permission-submit-invoice": expect.stringMatching(/\S/),
      "permission-decide-invoice": expect.stringMatching(/\S/),
      errors: { "transition-invoice-failed": expect.stringMatching(/\S/) },
    });
  });

  it("in a project in German and English writes both files, the German one with the English text", async () => {
    const dir = await makeWorkflowProject({ locales: ["de", "en"] });
    const report = await runOk(dir, NEW_INVOICE);
    const german = await readJson(dir, DE);

    expect(german).toMatchObject({
      ...LABELS,
      errors: { "transition-invoice-failed": expect.stringMatching(/\S/) },
    });
    expect(german).toEqual(await readJson(dir, EN));
    expect(report.updated).toEqual(expect.arrayContaining([DE, EN]));
    expect(report.toTranslate).toEqual([
      {
        path: DE,
        keys: expect.arrayContaining([
          "status-draft",
          "status-submitted",
          "status-approved",
          "status-rejected",
          "transition-submit",
          "transition-approve",
          "transition-reject",
          "transition-withdraw",
          "permission-submit-invoice",
          "permission-decide-invoice",
          "errors.transition-invoice-failed",
        ]),
      },
    ]);
  });

  it("lists every text it added for the translator, and no text the feature had", async () => {
    const dir = await makeWorkflowProject({ locales: ["de", "en"] });
    const report = await runOk(dir, NEW_INVOICE);
    const { nav, title, errors, ...added } = await readJson(dir, DE);

    expect({ nav, title }).toEqual({ nav: "Invoices", title: "Invoices" });
    expect(Object.keys(errors)).toEqual(["transition-invoice-failed"]);
    expect(report.toTranslate[0].keys.sort()).toEqual(
      [...Object.keys(added), "errors.transition-invoice-failed"].sort(),
    );
  });

  it("prints the German file under Translate these keys", async () => {
    const dir = await makeWorkflowProject({ locales: ["de", "en"] });
    const { stdout } = await run(dir, NEW_INVOICE);

    expect(stdout).toContain(`\nTranslate these keys:\n  ${DE}: `);
    expect(stdout).not.toContain(`${EN}: `);
  });

  it("writes only the languages of the project", async () => {
    const dir = await makeWorkflowProject({ locales: ["de"] });
    await runOk(dir, NEW_INVOICE);
    const files = Object.keys(await snapshotDir(dir, []));

    expect(files.filter((path) => path.includes("/i18n/"))).toEqual([DE]);
    expect(await readJson(dir, DE)).toMatchObject(LABELS);
  });

  it("keeps a text a person wrote and reports it", async () => {
    const dir = await makeWorkflowProject({
      locales: ["de", "en"],
      files: { [DE]: '{\n  "status-draft": "Entwurf"\n}\n' },
    });
    const report = await runOk(dir, NEW_INVOICE);

    expect(await readJson(dir, DE)).toMatchObject({
      ...LABELS,
      "status-draft": "Entwurf",
    });
    expect(report.skipped).toEqual([
      {
        path: DE,
        reason: 'key status-draft has different text: kept "Entwurf"',
      },
    ]);
  });

  it("gives the kind of record a text of its own when the workflow is named like a group of texts", async () => {
    await runOk(projectDir, ["workflow", "invoices", "errors"]);
    const labelKey = /^ {4}labelKey: "([^"]+)",$/m.exec(
      await read(projectDir, WORKFLOWS),
    )?.[1];

    expect((await readJson(projectDir, EN))[labelKey ?? ""]).toEqual(
      expect.stringMatching(/\S/),
    );
  });

  it("refuses texts that are not JSON", async () => {
    const dir = await makeWorkflowProject({ files: { [EN]: "{not" } });

    await expectRefusal(dir, NEW_INVOICE, `Cannot read ${EN}: invalid JSON`);
  });
});

describe("gato new workflow: the module workflows", () => {
  it("refuses in a project without it and names the command that adds it", async () => {
    const dir = await makeWorkflowProject({ withWorkflows: false });

    await expectRefusal(
      dir,
      NEW_INVOICE,
      "Module workflows is not installed; run: npx gato add workflows",
    );
  });

  it("refuses in a dry run and as JSON too", async () => {
    const dir = await makeWorkflowProject({ withWorkflows: false });
    const outcome = await run(dir, [...NEW_INVOICE, "--dry-run", "--json"]);

    expect(outcome.exitCode).toBe(1);
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: false,
      problems: [
        "Module workflows is not installed; run: npx gato add workflows",
      ],
    });
  });
});

describe("gato new workflow: the model", () => {
  it("asks for --model when the feature has several models", async () => {
    const dir = await makeWorkflowProject({ prisma: TWO_MODELS });

    await expectRefusal(
      dir,
      NEW_INVOICE,
      "Feature invoices has several models (Invoice, CreditNote); pass --model <Name>",
    );
  });

  it("refuses a model of another feature", async () => {
    await expectRefusal(
      projectDir,
      [...NEW_INVOICE, "--model", "Order"],
      `Model Order is not in ${SCHEMA}`,
    );
  });

  it("refuses a feature without a model and names the command that adds one", async () => {
    const dir = await makeWorkflowProject({ prisma: null });

    expect(await refusedText(dir, NEW_INVOICE)).toContain(
      "Feature invoices has no model; run: npx gato new model invoices <Name>",
    );
  });

  it.each([
    ["no organizationId", ""],
    [
      "an optional organizationId",
      '  organizationId String?  @map("organization_id") @db.Uuid\n',
    ],
  ])("refuses a model with %s", async (_name, line) => {
    const dir = await makeWorkflowProject({
      prisma: INVOICE_BLOCK.replace(
        '  organizationId String   @map("organization_id") @db.Uuid\n',
        line,
      ),
    });
    const text = await refusedText(dir, NEW_INVOICE);

    expect(text).toContain("Invoice");
    expect(text).toContain("organizationId");
  });

  it.each([
    ["a text without a default", "  status         String\n"],
    ["an enum", "  status         InvoiceStatus @default(draft)\n"],
  ])(
    "refuses %s as the status and names what it needs",
    async (_name, line) => {
      const dir = await makeWorkflowProject({
        prisma: INVOICE_BLOCK.replace(
          "\n  organization Organization",
          `${line}\n  organization Organization`,
        ),
      });

      expect(await refusedText(dir, NEW_INVOICE)).toContain(
        'status String @default("draft")',
      );
    },
  );

  it("does not list the schema when the model has everything", async () => {
    const dir = await makeWorkflowProject({
      prisma: INVOICE_WITH_STATUS_BLOCK,
    });
    const report = await runOk(dir, NEW_INVOICE);

    expect(report.updated).not.toContain(SCHEMA);
    expect(await read(dir, SCHEMA)).toBe(INVOICE_WITH_STATUS_BLOCK);
  });
});

describe("gato new workflow: a second workflow in the feature", () => {
  let dir: string;
  let first: Record<string, string>;

  beforeEach(async () => {
    dir = await makeWorkflowProject({ prisma: TWO_MODELS });
    await runOk(dir, [...NEW_INVOICE, "--model", "Invoice"]);
    first = await snapshotDir(dir, []);
  });

  it("creates its own three files and edits the shared ones", async () => {
    const report = await runOk(dir, NEW_CREDIT_NOTE);

    expect(report.created.sort()).toEqual([
      `${FEATURE_DIR}/__tests__/credit-note-workflow.test.ts`,
      `${FEATURE_DIR}/credit-note-workflow.ts`,
      `${FEATURE_DIR}/services/commands/transition-credit-note-command.ts`,
    ]);
    expect(report.updated).toEqual(
      expect.arrayContaining([EVENTS, WORKFLOWS, MODULE, CATALOG, EN, SCHEMA]),
    );
  });

  it("leaves the definition, the command and the test of the first one alone", async () => {
    await runOk(dir, NEW_CREDIT_NOTE);

    for (const path of [DEFINITION, COMMAND, WIRING_TEST]) {
      expect(await read(dir, path)).toBe(first[path]);
    }
  });

  it("adds an event after the first one and imports the payload once", async () => {
    await runOk(dir, NEW_CREDIT_NOTE);

    expect(await read(dir, EVENTS)).toBe(
      INVOICES_EVENTS.replace(
        "\n});",
        '\n  "invoices.credit-note-transitioned": statusTransitionEvent,\n});',
      ),
    );
  });

  it("adds a registration and keeps the first one as it was", async () => {
    await runOk(dir, NEW_CREDIT_NOTE);
    const before = first[WORKFLOWS];
    const after = await read(dir, WORKFLOWS);

    expect(after).toContain(
      before.slice(before.indexOf("  registered({"), before.lastIndexOf("]);")),
    );
    expect(after).toContain(
      'import { creditNoteWorkflow } from "./credit-note-workflow";\n',
    );
    expect(after.split("    workflow: creditNoteWorkflow,\n")).toHaveLength(2);
    expect(after.split("    workflow: invoiceWorkflow,\n")).toHaveLength(2);
    expect(
      after.split('    event: "invoices.credit-note-transitioned",\n'),
    ).toHaveLength(2);
  });

  it("requires workflows once, and declares all four permissions and both commands", async () => {
    await runOk(dir, NEW_CREDIT_NOTE);
    const { projectModules } = await readJson(dir, STATE);

    expect(projectModules.invoices.manifest.requires).toEqual(["workflows"]);
    expect(await read(dir, MODULE)).toBe(
      INVOICES_MODULE_WITH_WORKFLOW.replace(
        '  commands: ["invoices.transition-invoice"],\n',
        '  commands: ["invoices.transition-invoice", "invoices.transition-credit-note"],\n',
      ).replace(
        "  },\n});\n",
        `    "invoices.submit-credit-note": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-credit-note",
    },
    "invoices.decide-credit-note": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-credit-note",
    },
  },
});
`,
      ),
    );
  });

  it("keeps the texts of the first one and adds its own", async () => {
    await runOk(dir, NEW_CREDIT_NOTE);
    const texts = await readJson(dir, EN);

    expect(texts).toMatchObject(JSON.parse(first[EN]));
    expect(texts).toMatchObject({
      "permission-submit-credit-note": expect.stringMatching(/\S/),
      "permission-decide-credit-note": expect.stringMatching(/\S/),
      errors: { "transition-credit-note-failed": expect.stringMatching(/\S/) },
    });
  });

  it("refuses the same workflow again and names its definition", async () => {
    expect(
      await refusedText(dir, [...NEW_INVOICE, "--model", "Invoice"]),
    ).toContain(DEFINITION);
  });
});

describe("gato new workflow: a file it cannot read", () => {
  it.each([
    [
      WORKFLOWS,
      'import { list } from "./list";\n\nexport const workflows = list;\n',
      ["workflow: invoiceWorkflow,", 'event: "invoices.invoice-transitioned",'],
    ],
    [
      EVENTS,
      'import { list } from "./list";\n\nexport const events = list;\n',
      ['"invoices.invoice-transitioned": statusTransitionEvent'],
    ],
    [
      MODULE,
      INVOICES_MODULE.replace("commands: []", "commands: COMMANDS"),
      ['"invoices.transition-invoice"', "commands"],
    ],
    [
      MODULE,
      INVOICES_MODULE.replace(
        "  commands: [],\n",
        "  commands: [],\n  permissions: PERMISSIONS,\n",
      ),
      [
        '"invoices.submit-invoice"',
        '"invoices.decide-invoice"',
        'defaultRoles: ["owner", "admin", "member"]',
        'defaultRoles: ["owner", "admin"]',
      ],
    ],
    [
      MODULE,
      INVOICES_MODULE.replace(
        '  key: "invoices",\n',
        '  key: "invoices",\n  requires: REQUIRED,\n',
      ),
      ["requires", '"workflows"'],
    ],
  ])(
    "refuses %s in the form %j and gives the lines to add",
    async (path, source, lines) => {
      const dir = await makeWorkflowProject({ files: { [path]: source } });
      const text = await refusedText(dir, NEW_INVOICE);

      expect(text).toContain(path);
      for (const line of lines) {
        expect(text).toContain(line);
      }
    },
  );

  it("refuses a feature without a module file", async () => {
    await rm(join(projectDir, MODULE));

    expect(await refusedText(projectDir, NEW_INVOICE)).toContain(MODULE);
  });

  it("refuses an event that is already declared with another payload, and offers no option it does not have", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [EVENTS]: INVOICES_EVENTS.replace(
          ": statusTransitionEvent,",
          ": z.object({}),",
        ),
      },
    });
    const text = await refusedText(dir, NEW_INVOICE);

    expect(text).toContain("invoices.invoice-transitioned");
    expect(text).not.toContain("--event");
  });
});

describe("gato new workflow: a model that already has a workflow", () => {
  const definitionOf = (model: string) =>
    `import { defineWorkflow } from "@/features/workflows/define-workflow";

export const approvalWorkflow = defineWorkflow({
  key: "billing.approval",
  model: "${model}",
  field: "status",
});
`;

  function expectAdvice(text: string, definition: string): void {
    expect(text).toContain("Invoice");
    expect(text).toContain(definition);
    expect(text).toContain("by hand");
    expect(text).toContain("where");
    expect(text).toMatch(/history/i);
    expect(text).toMatch(/permissions/i);
  }

  it("refuses a second workflow of the same feature", async () => {
    await runOk(projectDir, NEW_INVOICE);

    expectAdvice(
      await refusedText(projectDir, ["workflow", "invoices", "audit"]),
      DEFINITION,
    );
  });

  it.each([
    "src/features/billing/approval-workflow.ts",
    "src/features/billing/services/invoice-statuses.ts",
    "src/features/invoices/statuses.ts",
  ])("refuses when %s defines one", async (path) => {
    const dir = await makeWorkflowProject({
      files: { [path]: definitionOf("Invoice") },
    });

    expectAdvice(await refusedText(dir, NEW_INVOICE), path);
    expectAdvice(await refusedText(dir, [...NEW_INVOICE, "--dry-run"]), path);
  });

  it.each([
    [
      "a workflow of a model whose name starts the same",
      "src/features/billing/approval-workflow.ts",
      definitionOf("InvoiceLine"),
    ],
    [
      "an archive definition of the model",
      "src/features/invoices/invoice-archive.ts",
      'import { defineArchive } from "@/shared/lib/archive/define-archive";\n\nexport const invoiceArchive = defineArchive({\n  key: "invoices.invoice",\n  model: "Invoice",\n});\n',
    ],
    [
      "a definition that is commented out",
      "src/features/billing/approval-workflow.ts",
      `/*\n${definitionOf("Invoice")}*/\nexport {};\n`,
    ],
    [
      "a definition in a test",
      "src/features/billing/__tests__/approval-workflow-fixture.ts",
      definitionOf("Invoice"),
    ],
  ])("does not take %s for one", async (_name, path, source) => {
    const dir = await makeWorkflowProject({ files: { [path]: source } });
    const report = await runOk(dir, NEW_INVOICE);

    expect(report.created).toContain(DEFINITION);
  });
});

describe("gato new workflow: the run after the lines were added by hand", () => {
  it.each([
    ["Unix", (source: string) => source],
    ["Windows", withWindowsLineEnds],
  ])(
    "takes the event, the registration and the module as done in %s files",
    async (_name, lineEnds) => {
      await runOk(projectDir, NEW_INVOICE);
      const files = Object.fromEntries(
        await Promise.all(
          [EVENTS, WORKFLOWS, MODULE].map(async (path) => [
            path,
            lineEnds(await read(projectDir, path)),
          ]),
        ),
      );
      const dir = await makeWorkflowProject({ files });
      const report = await runOk(dir, NEW_INVOICE);

      expect(report.created.sort()).toEqual([WIRING_TEST, DEFINITION, COMMAND]);
      for (const path of [EVENTS, WORKFLOWS, MODULE]) {
        expect(report.updated).not.toContain(path);
        expect(await read(dir, path)).toBe(files[path]);
      }
    },
  );

  it("goes through after the refusal of an events file without its last comma", async () => {
    const eventsWith = (last: string) => `import { z } from "zod";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({ invoiceId: z.string() })${last}
});
`;
    const dir = await makeWorkflowProject({
      files: { [EVENTS]: eventsWith("") },
    });
    await refusedText(dir, NEW_INVOICE);
    const completed = eventsWith(
      ',\n  "invoices.invoice-transitioned": statusTransitionEvent,',
    );
    await writeProjectFile(dir, EVENTS, completed);
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, EVENTS)).toBe(completed);
  });

  it("refuses a registration of the same workflow with another event", async () => {
    await runOk(projectDir, NEW_INVOICE);
    const registrations = await read(projectDir, WORKFLOWS);
    const dir = await makeWorkflowProject({
      files: {
        [WORKFLOWS]: registrations.replace(
          "invoice-transitioned",
          "invoice-changed",
        ),
      },
    });

    expect(await refusedText(dir, NEW_INVOICE)).toContain(WORKFLOWS);
  });
});

describe("gato new workflow: files with Windows line ends", () => {
  it("edits them and keeps their line ends", async () => {
    const catalog =
      '{\n  "stability": "experimental",\n  "description": "Invoices"\n}\n';
    const dir = await makeWorkflowProject({
      prisma: withWindowsLineEnds(INVOICE_BLOCK),
      files: {
        [MODULE]: withWindowsLineEnds(INVOICES_MODULE),
        [EVENTS]: withWindowsLineEnds(
          INVOICES_EVENTS.replace(
            "invoice-transitioned",
            "refund-transitioned",
          ),
        ),
        [EN]: withWindowsLineEnds('{\n  "nav": "Invoices"\n}\n'),
        [CATALOG]: withWindowsLineEnds(catalog),
      },
    });
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, SCHEMA)).toBe(
      withWindowsLineEnds(INVOICE_WITH_STATUS_BLOCK),
    );
    expect(await read(dir, MODULE)).toBe(
      withWindowsLineEnds(INVOICES_MODULE_WITH_WORKFLOW),
    );
    expect(await read(dir, EVENTS)).toBe(
      withWindowsLineEnds(
        INVOICES_EVENTS.replace(
          '  "invoices.invoice-transitioned": statusTransitionEvent,\n',
          '  "invoices.refund-transitioned": statusTransitionEvent,\n  "invoices.invoice-transitioned": statusTransitionEvent,\n',
        ),
      ),
    );
    for (const path of [EN, CATALOG]) {
      const source = await read(dir, path);
      expect(source).toContain("invoice");
      expect(source).not.toMatch(/(?<!\r)\n/);
    }
  });
});

describe("gato new workflow: a permission that exists", () => {
  const moduleWithDecide = (roles: string) =>
    INVOICES_MODULE.replace(
      "  commands: [],\n",
      `  commands: [],
  permissions: {
    "invoices.decide-invoice": {
      defaultRoles: ${roles},
      labelKey: "permission-decide-invoice",
    },
  },
`,
    );

  it("keeps its roles, and says in the report who has it", async () => {
    const dir = await makeWorkflowProject({
      files: { [MODULE]: moduleWithDecide('["owner", "admin", "member"]') },
    });
    const { skipped } = await runOk(dir, NEW_INVOICE);

    expect(skipped).toEqual([
      {
        path: MODULE,
        reason: expect.stringContaining("invoices.decide-invoice"),
      },
    ]);
    expect(skipped[0].reason).toContain("owner, admin, member");
    expect(await read(dir, MODULE)).toContain(`    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin", "member"],
`);
  });

  it("reports it also when the roles are not written there", async () => {
    const dir = await makeWorkflowProject({
      files: { [MODULE]: moduleWithDecide("DECIDERS") },
    });
    const { skipped } = await runOk(dir, NEW_INVOICE);

    expect(skipped).toEqual([
      {
        path: MODULE,
        reason: expect.stringContaining("invoices.decide-invoice"),
      },
    ]);
  });

  it("does not describe other roles in the catalogue", async () => {
    const dir = await makeWorkflowProject({
      files: { [MODULE]: moduleWithDecide('["owner", "admin", "member"]') },
    });
    await runOk(dir, NEW_INVOICE);
    const { permissions } = await readJson(dir, CATALOG);

    expect(permissions["invoices.decide-invoice"].description).not.toMatch(
      /owner, admin(?!, member)/,
    );
  });
});

describe("gato new workflow: an events file with its own statusTransitionEvent", () => {
  const EVENTS_HEAD =
    'import { defineEvents } from "@/shared/lib/events/define-events";\n';

  it.each([
    ["declares", "\nconst statusTransitionEvent = z.object({});\n"],
    [
      "imports another",
      'import { statusTransitionEvent } from "./contracts/events";\n',
    ],
  ])("is refused when it %s", async (_name, binding) => {
    for (const entry of [
      '  "invoices.created": z.object({}),\n',
      '  "invoices.invoice-transitioned": statusTransitionEvent,\n',
    ]) {
      const dir = await makeWorkflowProject({
        files: {
          [EVENTS]: `import { z } from "zod";\n${EVENTS_HEAD}${binding}\nexport const events = defineEvents({\n${entry}});\n`,
        },
      });
      const text = await refusedText(dir, NEW_INVOICE);

      expect(text).toContain(EVENTS);
      expect(text).toContain("statusTransitionEvent");
    }
  });
});

describe("gato new workflow: the id of the model", () => {
  const ID = "  id             String   @id @default(uuid(7)) @db.Uuid\n";

  it.each([
    ["a number", "  id Int @id @default(autoincrement())\n"],
    ["a cuid", "  id String @id @default(cuid())\n"],
    ["a text of any form", "  id String @id\n"],
  ])("refuses %s, because the history needs a uuid", async (_name, line) => {
    const dir = await makeWorkflowProject({
      prisma: INVOICE_BLOCK.replace(ID, line),
    });
    const text = await refusedText(dir, NEW_INVOICE);

    expect(text).toContain("Invoice");
    expect(text).toMatch(/\bid\b/);
    expect(text).toMatch(/uuid/i);
  });

  it("accepts a uuid column without a default", async () => {
    const dir = await makeWorkflowProject({
      prisma: INVOICE_BLOCK.replace(ID, "  id String @id @db.Uuid\n"),
    });
    const report = await runOk(dir, NEW_INVOICE);

    expect(report.created).toContain(DEFINITION);
  });
});

describe("gato new workflow: files that exist", () => {
  it.each([DEFINITION, COMMAND, WIRING_TEST])(
    "refuses to replace %s",
    async (path) => {
      const dir = await makeWorkflowProject({
        files: { [path]: "export const mine = 1;\n" },
      });

      expect(await refusedText(dir, NEW_INVOICE)).toContain(path);
    },
  );

  it("refuses to replace the definition in a dry run too", async () => {
    const dir = await makeWorkflowProject({
      files: { [DEFINITION]: "export const mine = 1;\n" },
    });

    expect(await refusedText(dir, [...NEW_INVOICE, "--dry-run"])).toContain(
      DEFINITION,
    );
  });
});

describe("gato new workflow: --dry-run and --json", () => {
  it("--dry-run --json gives the report of the real run and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const preview = await runOk(projectDir, [...NEW_INVOICE, "--dry-run"]);

    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
    expect(preview.dryRun).toBe(true);
    expect(preview.created).toContain(DEFINITION);
    expect(await runOk(projectDir, NEW_INVOICE)).toEqual({
      ...preview,
      dryRun: false,
    });
  });

  it("--dry-run prints what it would write", async () => {
    const { exitCode, stdout, stderr } = await run(projectDir, [
      ...NEW_INVOICE,
      "--dry-run",
    ]);

    expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" });
    expect(stdout).toContain(`would create ${DEFINITION}\n`);
    expect(stdout).toContain(`would create ${WIRING_TEST}\n`);
    expect(stdout).toContain(`would update ${MODULE}\n`);
  });

  it("prints every fact of the JSON report", async () => {
    const report = await runOk(projectDir, [...NEW_INVOICE, "--dry-run"]);
    const { stdout } = await run(projectDir, NEW_INVOICE);

    for (const path of report.created) {
      expect(stdout).toContain(`created ${path}\n`);
    }
    for (const path of report.updated) {
      expect(stdout).toContain(`updated ${path}\n`);
    }
    for (const step of report.nextSteps) {
      expect(stdout).toContain(step);
    }
    for (const { path } of report.tests) {
      expect(stdout).toContain(path);
    }
  });
});

describe("gato new workflow: what is left to do", () => {
  it.each([
    ["the migration", "npx prisma migrate dev --name "],
    [
      "the first status in the create command",
      "startWorkflow(tx, invoiceWorkflow, context,",
    ],
    [
      "the history in the delete command",
      "deleteStatusHistory(tx, invoiceWorkflow, context,",
    ],
    ["the check for one's own record", "refuse"],
    ["the link for nav", 'href: "/waiting"'],
    ["the gate", "npm run verify"],
  ])("names %s", async (_name, text) => {
    const report = await runOk(projectDir, NEW_INVOICE);

    expect(report.nextSteps.join("\n")).toContain(text);
  });

  it.each([
    [
      "the command that writes the generated files again",
      /href: "\/waiting"/,
      /npx gato generate/,
    ],
    ["the transaction of the create", /startWorkflow\(tx/, /\btransaction\b/i],
    ["imported records", /startWorkflow\(tx/, /\bimported\b/i],
    [
      "the path of the function",
      /startWorkflow\(tx/,
      /@\/features\/workflows\/api/,
    ],
    ["a field for the author", /\brefuse\b/, /createdById/],
  ])("names %s in the step it belongs to", async (_name, step, text) => {
    const { nextSteps } = await runOk(projectDir, NEW_INVOICE);

    expect(nextSteps.find((line: string) => step.test(line))).toMatch(text);
  });

  it("puts the migration before the gate", async () => {
    const steps = (await runOk(projectDir, NEW_INVOICE)).nextSteps.join("\n");

    expect(steps.indexOf("npx prisma migrate dev")).toBeGreaterThanOrEqual(0);
    expect(steps.indexOf("npx prisma migrate dev")).toBeLessThan(
      steps.indexOf("npm run verify"),
    );
  });

  it("names the tests to write, and not the one it wrote", async () => {
    const { tests } = await runOk(projectDir, NEW_INVOICE);

    expect(tests).toContainEqual({
      kind: "isolation",
      path: `${FEATURE_DIR}/services/__tests__/invoices-isolation.integration.test.ts`,
      subjects: ["transitionInvoiceCommand"],
    });
    expect(tests).toContainEqual({
      kind: "unit",
      path: `${FEATURE_DIR}/services/commands/__tests__/transition-invoice-command.test.ts`,
      subjects: ["transitionInvoiceCommand"],
    });
    expect(tests.map(({ path }: { path: string }) => path)).not.toContain(
      WIRING_TEST,
    );
  });
});

describe("gato new workflow: names", () => {
  it.each([
    "creditNote",
    "credit_note",
    "credit.note",
    "c",
    "-note",
    "../../shared/note",
    "a".repeat(51),
  ])("refuses the name %j before it builds a path", async (name) => {
    await expectRefusal(
      projectDir,
      ["workflow", "invoices", "--", name],
      `Workflow name "${name}": ${NAME_RULE}`,
    );
  });

  it.each([
    ["define", "defineWorkflow"],
    ["input-schema", "transitionInputSchema"],
  ])(
    "refuses the name %s, because %s already has a meaning in the generated code",
    async (name, taken) => {
      const text = await refusedText(projectDir, [
        "workflow",
        "invoices",
        name,
      ]);

      expect(text).toContain(name);
      expect(text).toContain(taken);
    },
  );

  it("refuses a-2 after a2 and says that both names give the same constant", async () => {
    const dir = await makeWorkflowProject({ prisma: TWO_MODELS });
    await runOk(dir, ["workflow", "invoices", "a2", "--model", "Invoice"]);
    const text = await refusedText(dir, [
      "workflow",
      "invoices",
      "a-2",
      "--model",
      "CreditNote",
    ]);

    expect(text).toMatch(/\ba-2\b/);
    expect(text).toMatch(/\ba2\b/);
    expect(text).toContain("a2Workflow");
    expect(text).not.toContain("is already registered");
  });

  it("refuses a feature that is not in the project", async () => {
    await expectRefusal(
      projectDir,
      ["workflow", "billing", "invoice"],
      "Feature billing is not a project feature; run: npx gato new feature billing",
    );
  });

  it("refuses a GatoJS module", async () => {
    await expectRefusal(
      projectDir,
      ["workflow", "workflows", "invoice"],
      "Feature workflows is not a project feature; run: npx gato new feature workflows",
    );
  });

  it.each([
    [["workflow"], "Specify the feature\n"],
    [["workflow", "invoices"], "Specify the name\n"],
    [[...NEW_INVOICE, "again"], "Unexpected argument: again\n"],
    [[...NEW_INVOICE, "--kind", "custom"], "Unknown option: --kind\n"],
  ])("%j prints %j", async (argv, stderr) => {
    await expectNothingWritten(projectDir, argv, stderr);
  });
});

describe("usage of new workflow", () => {
  it("lists the kind with its option", () => {
    expect(usage().split("\n")).toContain(
      "  npx gato new workflow <feature> <name> [--model <Name>]",
    );
  });
});

describe("gato new workflow: the exact content", () => {
  it("writes the definition, the registration and the wiring test", async () => {
    await runOk(projectDir, NEW_INVOICE);

    expect(await read(projectDir, DEFINITION)).toBe(INVOICE_DEFINITION);
    expect(await read(projectDir, WORKFLOWS)).toBe(INVOICE_REGISTRATIONS);
    expect(await read(projectDir, WIRING_TEST)).toBe(INVOICE_WIRING_TEST);
  });

  it("writes the words of the name in every text", async () => {
    const dir = await makeWorkflowProject({ prisma: CREDIT_NOTE_BLOCK });
    await runOk(dir, NEW_CREDIT_NOTE);

    expect(await readJson(dir, EN)).toEqual({
      nav: "Invoices",
      title: "Invoices",
      "workflow-credit-note": "Credit note",
      ...LABELS,
      "permission-submit-credit-note": "Submit or withdraw: credit note",
      "permission-decide-credit-note": "Approve or reject: credit note",
      errors: {
        "transition-credit-note-failed": "Could not change the status",
      },
    });
  });

  it("describes each entry of the catalogue with the words of the name and the default roles", async () => {
    const dir = await makeWorkflowProject({ prisma: CREDIT_NOTE_BLOCK });
    await runOk(dir, NEW_CREDIT_NOTE);

    expect(await readJson(dir, CATALOG)).toEqual({
      stability: "experimental",
      description: "Invoices",
      events: {
        "invoices.credit-note-transitioned": {
          stability: "experimental",
          description: "The status changed: credit note",
        },
      },
      commands: {
        "invoices.transition-credit-note": {
          stability: "experimental",
          description: "Change the status: credit note",
        },
      },
      permissions: {
        "invoices.submit-credit-note": {
          stability: "experimental",
          description:
            "Submit or withdraw: credit note (default: owner, admin, member)",
        },
        "invoices.decide-credit-note": {
          stability: "experimental",
          description: "Approve or reject: credit note (default: owner, admin)",
        },
      },
    });
  });

  it.each([
    ["the first route prefix", '["/bills", "/invoices"]', "/bills"],
    ["the feature when the list of prefixes is empty", "[]", "/invoices"],
    [
      "the feature when the prefixes are a constant",
      "ROUTE_PREFIXES",
      "/invoices",
    ],
  ])("links a record to %s", async (_name, prefixes, href) => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: INVOICES_MODULE.replace(
          'routePrefixes: ["/invoices"]',
          `routePrefixes: ${prefixes}`,
        ),
      },
    });
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, WORKFLOWS)).toContain(
      `    describe: ({ id }) => ({ label: id, href: "${href}" }),\n`,
    );
  });
});

describe("gato new workflow: the exact refusal", () => {
  it("names only the definition that exists", async () => {
    const dir = await makeWorkflowProject({
      files: { [DEFINITION]: "export const mine = 1;\n" },
    });

    await expectRefusal(
      dir,
      NEW_INVOICE,
      "Workflow invoice already exists: src/features/invoices/invoice-workflow.ts",
    );
  });

  it("lists the three parts of a module in another form, and nothing else", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: `import { defineModule } from "@/shared/lib/modules/define-module";

const invoices = defineModule({
  key: "invoices",
  commands: COMMANDS,
});

export default invoices;
`,
      },
    });

    await expectRefusal(
      dir,
      NEW_INVOICE,
      `Cannot edit requires in src/features/invoices/module.ts; write the module as export default defineModule({ … }) with one property on each line, then run the command again, or add "workflows" to its requires array by hand
- Cannot edit commands in src/features/invoices/module.ts; add "invoices.transition-invoice" to its commands array by hand
- Cannot edit permissions in src/features/invoices/module.ts; write the module as export default defineModule({ … }) with one property on each line, then run the command again, or add these lines to its permissions by hand:
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },`,
    );
  });

  it("names the event that has another payload", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [EVENTS]: INVOICES_EVENTS.replace(
          ": statusTransitionEvent,",
          ": z.object({}),",
        ),
      },
    });

    await expectRefusal(
      dir,
      NEW_INVOICE,
      "Event invoices.invoice-transitioned is already declared in src/features/invoices/events.ts with another payload; use another workflow name",
    );
  });

  it("gives the lines for an events file built elsewhere", async () => {
    const dir = await makeWorkflowProject({
      files: { [EVENTS]: "export const events = buildEvents();\n" },
    });

    await expectRefusal(
      dir,
      NEW_INVOICE,
      `Cannot edit events in src/features/invoices/events.ts; add these lines by hand, with a comma after the entry before them, and run the command again:
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
  "invoices.invoice-transitioned": statusTransitionEvent,`,
    );
  });

  it("gives the lines for a Windows file too", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: withWindowsLineEnds(
          INVOICES_MODULE.replace(
            '  key: "invoices",\n',
            '  key: "invoices",\n  requires: REQUIRED,\n',
          ),
        ),
      },
    });

    await expectRefusal(
      dir,
      NEW_INVOICE,
      'Cannot edit requires in src/features/invoices/module.ts; add "workflows" to its requires array by hand',
    );
  });
});

describe("gato new workflow: files a person changed", () => {
  it("leaves the state file alone when it already requires workflows", async () => {
    await runOk(projectDir, NEW_INVOICE);
    const state = `${JSON.stringify(await readJson(projectDir, STATE), null, 4)}\n`;
    const dir = await makeWorkflowProject({ files: { [STATE]: state } });
    const report = await runOk(dir, NEW_INVOICE);

    expect(report.updated).not.toContain(STATE);
    expect(await read(dir, STATE)).toBe(state);
  });

  it("creates the text file a language does not have yet", async () => {
    const dir = await makeWorkflowProject({ locales: ["en", "de"] });
    await rm(join(dir, DE));
    const report = await runOk(dir, NEW_INVOICE);

    expect(report.created).toContain(DE);
    expect(report.toTranslate).toHaveLength(1);
    expect(report.toTranslate[0].keys).toHaveLength(12);
    expect(await read(dir, DE)).toBe(`{
  "workflow-invoice": "Invoice",
  "status-draft": "Draft",
  "status-submitted": "Submitted",
  "status-approved": "Approved",
  "status-rejected": "Rejected",
  "transition-submit": "Submit",
  "transition-approve": "Approve",
  "transition-reject": "Reject",
  "transition-withdraw": "Withdraw",
  "permission-submit-invoice": "Submit or withdraw: invoice",
  "permission-decide-invoice": "Approve or reject: invoice",
  "errors": {
    "transition-invoice-failed": "Could not change the status"
  }
}
`);
  });

  it("asks to translate only the texts it added", async () => {
    const dir = await makeWorkflowProject({
      locales: ["en", "de"],
      files: {
        [DE]: JSON.stringify({
          "status-draft": "Entwurf",
          errors: { "transition-invoice-failed": "Fehler" },
        }),
      },
    });
    const report = await runOk(dir, NEW_INVOICE);

    expect(report.toTranslate).toEqual([
      {
        path: DE,
        keys: [
          "workflow-invoice",
          "status-submitted",
          "status-approved",
          "status-rejected",
          "transition-submit",
          "transition-approve",
          "transition-reject",
          "transition-withdraw",
          "permission-submit-invoice",
          "permission-decide-invoice",
        ],
      },
    ]);
  });

  it("writes Unix line ends into a text file that was one line", async () => {
    const dir = await makeWorkflowProject({
      files: { [EN]: '{"nav":"Invoices"}' },
    });
    await runOk(dir, NEW_INVOICE);
    const source = await read(dir, EN);

    expect(source.startsWith('{\n  "nav": "Invoices",\n')).toBe(true);
    expect(source).not.toContain("\r");
  });

  it("adds the event when the same line is only in a comment after the map", async () => {
    const withComment = (events: string) => `import { z } from "zod";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.created": z.object({}),
${events}});

/*
  "invoices.invoice-transitioned": statusTransitionEvent,
*/
`;
    const dir = await makeWorkflowProject({
      files: { [EVENTS]: withComment("") },
    });
    await runOk(dir, NEW_INVOICE);

    expect(await read(dir, EVENTS)).toBe(
      withComment(
        '  "invoices.invoice-transitioned": statusTransitionEvent,\n',
      ),
    );
  });
});

describe("gato new workflow: workflows of other models", () => {
  it("reads no definitions in a project without features", async () => {
    const dir = await makeWorkflowProject();
    await rm(join(dir, "src"), { recursive: true });

    expect(await readWorkflowDefinitions(dir)).toEqual([]);
  });

  const definitionOf = (constant: string, body: string) =>
    `export const ${constant} = defineWorkflow({${body}});\n`;

  it("takes a constant that only another feature uses", async () => {
    const dir = await makeWorkflowProject({
      files: {
        "src/features/billing/invoice-workflow.ts": definitionOf(
          "invoiceWorkflow",
          ' model: "BillingInvoice" ',
        ),
      },
    });
    const report = await runOk(dir, NEW_INVOICE);

    expect(report.created).toContain(DEFINITION);
  });

  it.each([
    [
      "before",
      `export const invoiceArchive = defineArchive({ model: "Invoice" });\n${definitionOf("creditNoteWorkflow", ' model: "CreditNote" ')}`,
    ],
    [
      "after",
      `${definitionOf("creditNoteWorkflow", ' model: "CreditNote" ')}export const invoiceArchive = defineArchive({ model: "Invoice" });\n`,
    ],
  ])(
    "does not take the archive of the model %s another workflow for its workflow",
    async (_where, source) => {
      const dir = await makeWorkflowProject({
        files: { "src/features/billing/definitions.ts": source },
      });
      const report = await runOk(dir, NEW_INVOICE);

      expect(report.created).toContain(DEFINITION);
    },
  );

  it.each([
    [
      "after nested objects",
      definitionOf(
        "approvalWorkflow",
        ' statuses: { draft: { labels: ["a"] } }, model: "Invoice" ',
      ),
    ],
    [
      "in a call that is not closed",
      'export const approvalWorkflow = defineWorkflow({ model: "Invoice"\n',
    ],
  ])("finds the model %s", async (_where, source) => {
    const path = "src/features/billing/approval.ts";
    const dir = await makeWorkflowProject({ files: { [path]: source } });

    expect(await refusedText(dir, NEW_INVOICE)).toContain(
      `Model Invoice already has a workflow in ${path};`,
    );
  });

  it("names the first definition by path when the model has two", async () => {
    const source = definitionOf("approvalWorkflow", ' model: "Invoice" ');
    const dir = await makeWorkflowProject({
      files: {
        "src/features/zebra/a.ts": source,
        "src/features/billing/services/z.ts": source,
        "src/features/billing/b.ts": source,
      },
    });

    expect(await refusedText(dir, NEW_INVOICE)).toContain(
      "Model Invoice already has a workflow in src/features/billing/b.ts;",
    );
  });
});

describe("gato new workflow: the roles of a permission that exists", () => {
  const moduleWith = (permissions: string, after = "") =>
    `${INVOICES_MODULE.replace(
      "  commands: [],\n",
      `  commands: [],\n  permissions: {\n${permissions}  },\n`,
    )}${after}`;
  const DECIDE_WITH_SPREAD = `    "invoices.decide-invoice": {
      ...DECIDE,
    },
`;
  const KEPT_AS_WRITTEN = {
    path: MODULE,
    reason:
      "permission invoices.decide-invoice already exists: kept its default roles as they are written there",
  };

  it.each([
    ["Unix", (source: string) => source],
    ["Windows", withWindowsLineEnds],
  ])("reports and describes them in a %s file", async (_name, lineEnds) => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: lineEnds(
          moduleWith(`    "invoices.manage": {
      defaultRoles: ["admin"],
      labelKey: "permission-manage",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "accountant"],
      labelKey: "permission-decide-invoice",
    },
`),
        ),
      },
    });
    const { skipped } = await runOk(dir, NEW_INVOICE);
    const { permissions } = await readJson(dir, CATALOG);

    expect(skipped).toEqual([
      {
        path: MODULE,
        reason:
          "permission invoices.decide-invoice already exists: kept its default roles owner, accountant",
      },
    ]);
    expect(permissions).toEqual({
      "invoices.submit-invoice": {
        stability: "experimental",
        description:
          "Submit or withdraw: invoice (default: owner, admin, member)",
      },
      "invoices.decide-invoice": {
        stability: "experimental",
        description: "Approve or reject: invoice (default: owner, accountant)",
      },
    });
  });

  it.each([
    [
      "the next permission",
      moduleWith(`${DECIDE_WITH_SPREAD}    "invoices.view": {
      defaultRoles: ["guest"],
      labelKey: "permission-view",
    },
`),
    ],
    [
      "the code after the permissions",
      moduleWith(
        DECIDE_WITH_SPREAD,
        '\nexport const GUESTS = { defaultRoles: ["guest"] };\n',
      ),
    ],
  ])("does not read the roles of %s for its own", async (_name, source) => {
    const dir = await makeWorkflowProject({ files: { [MODULE]: source } });
    const { skipped } = await runOk(dir, NEW_INVOICE);
    const { permissions } = await readJson(dir, CATALOG);

    expect(skipped).toEqual([KEPT_AS_WRITTEN]);
    expect(permissions["invoices.decide-invoice"].description).toBe(
      "Approve or reject: invoice",
    );
  });

  it("names no default roles when the permission has none", async () => {
    const dir = await makeWorkflowProject({
      files: {
        [MODULE]: moduleWith(`    "invoices.decide-invoice": {
      defaultRoles: [],
      labelKey: "permission-decide-invoice",
    },
`),
      },
    });
    await runOk(dir, NEW_INVOICE);
    const { permissions } = await readJson(dir, CATALOG);

    expect(permissions["invoices.decide-invoice"].description).toBe(
      "Approve or reject: invoice",
    );
  });
});

describe("gato new workflow: the first steps", () => {
  it("starts with the migration and the client when the model changes", async () => {
    const { nextSteps } = await runOk(projectDir, NEW_INVOICE);

    expect(nextSteps.slice(0, 2)).toEqual([
      "npx prisma migrate dev --name add-invoice-workflow",
      "npm run db:generate",
    ]);
    expect(nextSteps[2]).toContain("startWorkflow(tx, invoiceWorkflow,");
    expect(nextSteps).toHaveLength(9);
  });

  it("names no migration when the model has every field", async () => {
    const dir = await makeWorkflowProject({
      prisma: INVOICE_WITH_STATUS_BLOCK,
    });
    const { nextSteps } = await runOk(dir, NEW_INVOICE);

    expect(nextSteps[0]).toContain("startWorkflow(tx, invoiceWorkflow,");
    expect(nextSteps).toHaveLength(7);
  });

  it("says where to set the label of a record and how to show its status", async () => {
    const { nextSteps } = await runOk(projectDir, NEW_INVOICE);

    expect(nextSteps).toContain(
      "Set the label and the link of a record in describe in src/features/invoices/workflows.ts; until then the label is the id",
    );
    expect(nextSteps).toContain(
      'Show the status and its buttons on a page with StatusBadge and TransitionActions: skill gato-new-module, "A record with a status"',
    );
  });
});
