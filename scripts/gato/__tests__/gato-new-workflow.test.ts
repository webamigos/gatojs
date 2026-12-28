// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readFile, realpath, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ESLint } from "eslint";
import * as prettier from "prettier";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Workflow } from "@/features/workflows/define-workflow";
import type { RegisteredWorkflow } from "@/features/workflows/register";
import {
  removeTempDirs,
  snapshotDir,
} from "../../../packages/gato-cli/src/__tests__/helpers";
import {
  CREDIT_NOTE_BLOCK,
  INVOICE_BLOCK,
  makeWorkflowProject,
  type WorkflowProjectOptions,
} from "../../../packages/gato-cli/src/scaffold/__tests__/workflow-project";
import { runNew } from "../../../packages/gato-cli/src/scaffold/index";
import { SCAFFOLD_KINDS } from "../../../packages/gato-cli/src/scaffold/kinds/index";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const FEATURE_DIR = "src/features/invoices";

const RECORD = {
  id: "0190a000-0000-7000-8000-000000000001",
  organizationId: "0190a000-0000-7000-8000-0000000000aa",
  status: "submitted",
  statusSince: new Date("2027-01-06T10:00:00.000Z"),
  createdAt: new Date("2027-01-05T10:00:00.000Z"),
  updatedAt: new Date("2027-01-06T10:00:00.000Z"),
};

async function scaffold(
  options: WorkflowProjectOptions,
  commands: string[][],
): Promise<string> {
  const projectDir = await realpath(await makeWorkflowProject(options));
  for (const command of commands) {
    const outcome = await runNew({
      argv: ["workflow", ...command],
      projectDir,
      kinds: SCAFFOLD_KINDS,
      runGenerate: async () => {},
    });
    expect(outcome.stderr).toBe("");
  }
  await symlink(
    path.join(repoRoot, "node_modules"),
    path.join(projectDir, "node_modules"),
  );
  return projectDir;
}

function scaffoldTwo(locales: string[]): Promise<string> {
  return scaffold(
    { locales, prisma: `${INVOICE_BLOCK}\n${CREDIT_NOTE_BLOCK}` },
    [
      ["invoices", "invoice", "--model", "Invoice"],
      ["invoices", "credit-note", "--model", "CreditNote"],
    ],
  );
}

describe("the definition and the registration gato new workflow writes", () => {
  let invoiceWorkflow: Workflow;
  let workflows: readonly RegisteredWorkflow[];
  let texts: Record<string, unknown>;

  beforeAll(async () => {
    const projectDir = await scaffoldTwo(["en"]);
    const load = (file: string) =>
      import(path.join(projectDir, FEATURE_DIR, file));
    ({ invoiceWorkflow } = (await load("invoice-workflow.ts")) as {
      invoiceWorkflow: Workflow;
    });
    ({ workflows } = (await load("workflows.ts")) as {
      workflows: readonly RegisteredWorkflow[];
    });
    texts = JSON.parse(
      await readFile(
        path.join(projectDir, FEATURE_DIR, "i18n/en.json"),
        "utf8",
      ),
    );
  }, 60_000);

  it("is accepted by defineWorkflow", () => {
    expect(invoiceWorkflow).toMatchObject({
      key: "invoices.invoice",
      module: "invoices",
      model: "Invoice",
      field: "status",
      since: "statusSince",
      initial: "draft",
    });
  });

  it("has four statuses with a label", () => {
    expect(invoiceWorkflow.statuses).toEqual({
      draft: expect.objectContaining({ labelKey: "status-draft" }),
      submitted: expect.objectContaining({ labelKey: "status-submitted" }),
      approved: expect.objectContaining({ labelKey: "status-approved" }),
      rejected: expect.objectContaining({ labelKey: "status-rejected" }),
    });
  });

  it("lets the author submit and withdraw, and the approver approve and reject", () => {
    expect(invoiceWorkflow.transitions).toEqual({
      submit: expect.objectContaining({
        from: expect.arrayContaining(["draft"]),
        to: "submitted",
        permission: "invoices.submit-invoice",
        labelKey: "transition-submit",
      }),
      approve: expect.objectContaining({
        from: ["submitted"],
        to: "approved",
        permission: "invoices.decide-invoice",
        labelKey: "transition-approve",
        decision: true,
      }),
      reject: expect.objectContaining({
        from: ["submitted"],
        to: "rejected",
        permission: "invoices.decide-invoice",
        labelKey: "transition-reject",
        decision: true,
      }),
      withdraw: expect.objectContaining({
        from: ["submitted"],
        to: "draft",
        permission: "invoices.submit-invoice",
        labelKey: "transition-withdraw",
      }),
    });
  });

  it("makes only approve and reject wait for a person, and nothing happens by itself", () => {
    const { submit, approve, reject, withdraw } = invoiceWorkflow.transitions;

    expect(submit.decision).toBeUndefined();
    expect(withdraw.decision).toBeUndefined();
    for (const transition of [submit, approve, reject, withdraw]) {
      expect(transition.approvals).toBeUndefined();
      expect(transition.afterDays).toBeUndefined();
    }
  });

  it("registers both workflows with their events, in the order they were made", () => {
    expect(
      workflows.map(({ workflow, event }) => [workflow.key, event]),
    ).toEqual([
      ["invoices.invoice", "invoices.invoice-transitioned"],
      ["invoices.credit-note", "invoices.credit-note-transitioned"],
    ]);
  });

  it("gives each kind of record a text, and each record a label and a link in the feature", () => {
    for (const { labelKey, describe: describeRecord } of workflows) {
      expect(texts[labelKey]).toEqual(expect.stringMatching(/\S/));
      expect(describeRecord(RECORD as never)).toEqual({
        label: expect.stringMatching(/\S/),
        href: expect.stringMatching(/^\/invoices(\/|$)/),
      });
    }
  });
});

const VITEST_CONFIG = `export default {
  resolve: {
    alias: [
      { find: /^@\\/features\\/invoices\\//, replacement: process.env.FEATURE_ROOT + "/" },
      { find: /^@\\//, replacement: process.env.REPOSITORY_SRC + "/" },
    ],
  },
  test: { include: ["src/features/invoices/__tests__/*.test.ts"] },
};
`;

async function runWrittenTests(
  projectDir: string,
): Promise<{ status: number | null; output: string }> {
  await writeFile(path.join(projectDir, "vitest.config.mjs"), VITEST_CONFIG);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("VITEST")),
  );
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      path.join(repoRoot, "node_modules/vitest/vitest.mjs"),
      "run",
      "--root",
      projectDir,
      "--maxWorkers=1",
      "--reporter=verbose",
    ],
    {
      cwd: projectDir,
      encoding: "utf8",
      env: {
        ...env,
        NO_COLOR: "1",
        FEATURE_ROOT: path.join(projectDir, FEATURE_DIR),
        REPOSITORY_SRC: path.join(repoRoot, "src"),
      } as unknown as NodeJS.ProcessEnv,
      timeout: 60_000,
    },
  );
  return { status, output: `${stdout}${stderr}` };
}

async function removeText(
  projectDir: string,
  locale: string,
  key: string,
): Promise<() => Promise<void>> {
  const file = path.join(projectDir, FEATURE_DIR, `i18n/${locale}.json`);
  const before = await readFile(file, "utf8");
  const texts = JSON.parse(before);
  expect(texts).toHaveProperty(key);
  delete texts[key];
  await writeFile(file, JSON.stringify(texts));
  return () => writeFile(file, before);
}

describe("the test gato new workflow writes", () => {
  let german: string;
  let regional: string;

  beforeAll(async () => {
    german = await scaffoldTwo(["de", "en"]);
    regional = await scaffold({ locales: ["it", "pt-BR"] }, [
      ["invoices", "invoice"],
    ]);
  }, 60_000);

  it("passes for both workflows of a new project in German and English", async () => {
    const { status, output } = await runWrittenTests(german);

    expect(output).toContain("invoice-workflow.test.ts");
    expect(output).toContain("credit-note-workflow.test.ts");
    expect(status).toBe(0);
  }, 90_000);

  it.each([
    ["de", "status-approved"],
    ["en", "transition-withdraw"],
    ["en", "workflow-invoice"],
    ["de", "workflow-credit-note"],
    ["de", "permission-submit-credit-note"],
    ["en", "permission-decide-invoice"],
  ])(
    "fails when the text of %s for %s is removed, and names the key",
    async (locale, key) => {
      const restore = await removeText(german, locale, key);
      const { status, output } = await runWrittenTests(german);
      await restore();

      expect(status).toBe(1);
      expect(output).toContain(key);
    },
    90_000,
  );

  it("passes in a project without English, in Italian and Brazilian Portuguese", async () => {
    const { status, output } = await runWrittenTests(regional);

    expect(output).toContain("invoice-workflow.test.ts");
    expect(status).toBe(0);
  }, 90_000);

  it.each(["it", "pt-BR"])(
    "fails when a text of %s is removed",
    async (locale) => {
      const restore = await removeText(regional, locale, "status-rejected");
      const { status, output } = await runWrittenTests(regional);
      await restore();

      expect(status).toBe(1);
      expect(output).toContain("status-rejected");
    },
    90_000,
  );
});

describe("the files gato new workflow writes, checked by the project's tools", () => {
  function isSource(file: string): boolean {
    return /\.(ts|json)$/.test(file) && file.startsWith("src/");
  }

  async function sourcesOf(projectDir: string): Promise<[string, string][]> {
    return Object.entries(
      await snapshotDir(projectDir, ["node_modules"]),
    ).filter(([file]) => isSource(file));
  }

  async function expectFormatted(projectDir: string): Promise<void> {
    const sources = await sourcesOf(projectDir);
    expect(sources.length).toBeGreaterThanOrEqual(8);
    for (const [file, source] of sources) {
      expect(await prettier.format(source, { filepath: file }), file).toBe(
        source,
      );
    }
  }

  it("pass Prettier with one and with two workflows", async () => {
    await expectFormatted(await scaffold({}, [["invoices", "invoice"]]));
    await expectFormatted(await scaffoldTwo(["de", "en"]));
  });

  it.each([
    ["invoices", "abcdefghij-klmnop"],
    ["invoices", "abcdefghij-klmnopqrst-uvwx"],
    ["invoices", "abcdefghij-klmnopqrst-uvwxyzabcd"],
    ["invoices", "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopqrstu"],
    ["incoming-supplier-invoices", "invoice"],
    ["incoming-supplier-invoices", "abcdefghij-klmnop"],
    [
      "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopqrstu",
      "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopqrstu",
    ],
  ])(
    "pass Prettier in the feature %s with the workflow %s",
    async (feature, name) => {
      await expectFormatted(await scaffold({ feature }, [[feature, name]]));
    },
  );

  it("pass Prettier when the long workflow comes second", async () => {
    await expectFormatted(
      await scaffold({ prisma: `${INVOICE_BLOCK}\n${CREDIT_NOTE_BLOCK}` }, [
        ["invoices", "invoice", "--model", "Invoice"],
        [
          "invoices",
          "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopqrstu",
          "--model",
          "CreditNote",
        ],
      ]),
    );
  });

  it("pass ESLint and have no comment", async () => {
    const eslint = new ESLint({ cwd: repoRoot });
    const sources = (await sourcesOf(await scaffoldTwo(["de", "en"]))).filter(
      ([file]) => file.endsWith(".ts"),
    );
    expect(sources).toHaveLength(9);
    for (const [file, source] of sources) {
      const [{ messages }] = await eslint.lintText(source, {
        filePath: path.join(repoRoot, file),
      });
      expect(messages, file).toEqual([]);
      expect(source, file).not.toMatch(/^\s*(\/\/|\/\*)/m);
    }
  }, 60_000);
});

afterAll(async () => {
  await removeTempDirs();
});
