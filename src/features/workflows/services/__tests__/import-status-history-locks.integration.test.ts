import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { invoiceConfig } =
    await import("../../__tests__/invoice-access-fixture");
  return {
    default: { ...invoiceConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return {
    ...requestsRegistry(),
    ...(await import("@/test/message-registry")).messageRegistry(),
  };
});
vi.mock("@/modules.data.generated", async () => {
  const { invoiceModules } =
    await import("../../__tests__/invoice-modules-fixture");
  return { modules: invoiceModules };
});

import { z } from "zod";
import {
  defineImport,
  defineImportStep,
} from "@/shared/lib/import/define-import";
import { runImport, type ImportReport } from "@/shared/lib/import/run-import";
import { prisma } from "@/shared/lib/prisma";
import {
  importHistory,
  importOutcome,
  oldChange,
  stepsOf,
} from "../../__tests__/imported-history-fixture";
import { invoiceWorkflow } from "../../__tests__/invoice-workflow-fixture";
import {
  approvalOf,
  approve,
  createInvoice,
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  endOpenTransactions,
  holdTransaction,
  inJobOf,
  inRequestOf,
  jobContextOf,
  untilWaiting,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { applyTransition } from "../../api";

const SUBMITTED_HISTORY = [
  oldChange(null, "draft", "2020-01-02", { author: "J. Smith" }),
  oldChange("draft", "submitted", "2020-01-03", { transition: "submit" }),
];

const IMPORTED_ROWS = ["import: null -> draft", "import: draft -> submitted"];
const NATIVE_APPROVAL = "user: submitted -> approved";

let world: InvoiceWorld;
let invoice: RequestRow;
const releases: (() => void)[] = [];

beforeEach(async () => {
  probe.reset();
  world = await createInvoiceWorld();
  invoice = await createInvoice(world.anna, "500");
});

afterEach(async () => {
  for (const release of releases.splice(0)) {
    release();
  }
  await endOpenTransactions();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function importOfInvoice(): Promise<string> {
  return importOutcome(invoice, {
    changes: SUBMITTED_HISTORY,
    workflow: invoiceWorkflow,
  });
}

function holdImport() {
  const ctx = jobContextOf(invoice.organizationId);
  return holdTransaction((tx) =>
    inJobOf(ctx, () =>
      importHistory(tx, invoiceWorkflow, ctx, invoice.id, SUBMITTED_HISTORY),
    ),
  );
}

async function holdApproval() {
  const input = await approvalOf(invoice);
  return holdTransaction((tx) =>
    inRequestOf(world.head, () =>
      applyTransition(tx, invoiceWorkflow, world.head, input),
    ),
  );
}

async function settledWithin(started: Promise<string>): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve("still waiting"), 5_000);
  });
  try {
    return await Promise.race([started, bound]);
  } finally {
    clearTimeout(timer);
  }
}

describe("an import and an approval of the same record", () => {
  it("the import waits for an open approval and is refused with history-exists when it commits", async () => {
    const approving = await holdApproval();
    const imported = importOfInvoice();
    await approving.untilItWaits(imported);
    await approving.commit();

    expect(await imported).toBe("workflows.history-exists");
    expect(await stepsOf(invoice)).toEqual([NATIVE_APPROVAL]);
  });

  it("the import waits for an open approval and saves the history when it is rolled back", async () => {
    const approving = await holdApproval();
    const imported = importOfInvoice();
    await approving.untilItWaits(imported);
    await approving.rollBack();

    expect(await imported).toBe("done");
    expect(await stepsOf(invoice)).toEqual(IMPORTED_ROWS);
  });

  it("the approval waits for an open import and saves its row after the imported ones", async () => {
    const running = await holdImport();
    const approved = approve(world.head, invoice);
    await running.untilItWaits(approved);
    await running.commit();

    expect(await approved).toBe("submitted -> approved");
    expect(await stepsOf(invoice)).toEqual([
      "import: null -> draft",
      "import: draft -> submitted",
      NATIVE_APPROVAL,
    ]);
  });

  it("the approval waits for an open import and saves only its row when the import is rolled back", async () => {
    const running = await holdImport();
    const approved = approve(world.head, invoice);
    await running.untilItWaits(approved);
    await running.rollBack();

    expect(await approved).toBe("submitted -> approved");
    expect(await stepsOf(invoice)).toEqual([NATIVE_APPROVAL]);
  });
});

interface HeldRun {
  report: Promise<ImportReport>;
  release(): void;
}

async function holdRunImport(dryRun: boolean): Promise<HeldRun> {
  const inside = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const definition = defineImport({
    key: "old-app",
    steps: [
      defineImportStep({
        name: "invoices",
        row: z.object({ id: z.string() }),
        write: async (tx, _row, { job }) => {
          await importHistory(
            tx,
            invoiceWorkflow,
            job,
            invoice.id,
            SUBMITTED_HISTORY,
          );
          inside.resolve();
          await gate.promise;
          return "created";
        },
      }),
    ],
  });
  const report = runImport(definition, {
    organizationId: invoice.organizationId,
    actorUserId: world.ola.userId,
    rows: { invoices: [{ id: "17" }] },
    dryRun,
    timeoutMs: 30_000,
  });
  releases.push(gate.resolve);
  await Promise.race([
    inside.promise,
    report.then((ended) => {
      throw new Error(`the import ended early: ${JSON.stringify(ended)}`);
    }),
  ]);
  return { report, release: gate.resolve };
}

describe("a dry run of an import over an existing record", () => {
  it("does not make a real import of the record wait", async () => {
    const rehearsal = await holdRunImport(true);

    expect(await settledWithin(importOfInvoice())).toBe("done");
    rehearsal.release();

    expect(await rehearsal.report).toMatchObject({
      dryRun: true,
      created: 1,
      failure: null,
    });
    expect(await stepsOf(invoice)).toEqual(IMPORTED_ROWS);
  });

  it("does not make an approval of the record wait", async () => {
    const rehearsal = await holdRunImport(true);

    expect(await settledWithin(approve(world.head, invoice))).toBe(
      "submitted -> approved",
    );
    rehearsal.release();

    expect(await rehearsal.report).toMatchObject({
      dryRun: true,
      created: 1,
      failure: null,
    });
    expect(await stepsOf(invoice)).toEqual([NATIVE_APPROVAL]);
  });
});

describe("an import that is not a dry run over an existing record", () => {
  it("makes a second import of the record wait and refuses it with history-exists", async () => {
    const running = await holdRunImport(false);
    const second = importOfInvoice();
    await untilWaiting(1, second);
    running.release();

    expect(await running.report).toMatchObject({
      dryRun: false,
      created: 1,
      failure: null,
    });
    expect(await second).toBe("workflows.history-exists");
    expect(await stepsOf(invoice)).toEqual(IMPORTED_ROWS);
  });
});
