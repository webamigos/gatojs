import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  importHistory,
  importOutcome,
  OLD_CHANGES,
  stepsOf,
} from "../../__tests__/imported-history-fixture";
import { paidInvoiceWorkflow } from "../../__tests__/paid-invoice-workflow-fixture";
import { codeOf } from "../../__tests__/paid-invoice-world-fixture";
import {
  createRequest,
  createWorld,
  endOpenTransactions,
  holdTransaction,
  inJobOf,
  jobContextOf,
  type RequestRow,
  type Tx,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";

let world: World;
let record: RequestRow;

beforeEach(async () => {
  world = await createWorld();
  record = await createRequest(world.orgA, world.anna, "approved");
});

afterEach(async () => {
  await endOpenTransactions();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function holdImport() {
  const ctx = jobContextOf(record.organizationId);
  return holdTransaction((tx) =>
    inJobOf(ctx, () =>
      importHistory(tx, paidInvoiceWorkflow, ctx, record.id, OLD_CHANGES),
    ),
  );
}

const THREE_IMPORTED_ROWS = [
  "import: null -> draft",
  "import: draft -> submitted",
  "import: submitted -> approved",
];

describe("two imports of one history at the same moment", () => {
  it("save it once, also when the second one writes the id in upper case", async () => {
    const first = await holdImport();
    const second = importOutcome({ ...record, id: record.id.toUpperCase() });
    await first.untilItWaits(second);
    await first.commit();

    expect(await second).toBe("workflows.history-exists");
    expect(await stepsOf(record)).toEqual(THREE_IMPORTED_ROWS);
  });

  it("save the second one when the first one is rolled back", async () => {
    const first = await holdImport();
    const second = importOutcome(record);
    await first.untilItWaits(second);
    await first.rollBack();

    expect(await second).toBe("done");
    expect(await stepsOf(record)).toEqual(THREE_IMPORTED_ROWS);
  });
});

function payment({ id }: RequestRow): TransitionInput {
  return {
    recordId: id,
    transition: "mark-paid",
    from: "approved",
    values: { paidOn: "2027-03-01", method: "transfer" },
  } as TransitionInput;
}

function pay(tx: Tx, row: RequestRow) {
  const ctx = jobContextOf(row.organizationId);
  return inJobOf(ctx, () =>
    applyTransition(tx, paidInvoiceWorkflow, ctx, payment(row)),
  );
}

function paymentOutcome(row: RequestRow): Promise<string> {
  return codeOf(prisma.$transaction((tx) => pay(tx, row)));
}

function holdPayment(row: RequestRow) {
  return holdTransaction((tx) => pay(tx, row));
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

const NATIVE_PAYMENT = "system: approved -> paid";

async function datesOf({ id, organizationId }: RequestRow): Promise<Date[]> {
  const rows = await prisma.statusChange.findMany({
    where: { organizationId, recordId: id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(({ createdAt }) => createdAt);
}

async function expectImportedRowsBeforeThePayment(): Promise<void> {
  expect(await stepsOf(record)).toEqual([
    "import: null -> draft",
    "import: draft -> submitted",
    "import: submitted -> approved",
    NATIVE_PAYMENT,
  ]);
  const [first, second, third, native] = await datesOf(record);
  expect([first, second, third]).toEqual([
    new Date("2020-01-02T00:00:00.000Z"),
    new Date("2020-01-03T00:00:00.000Z"),
    new Date("2020-01-05T00:00:00.000Z"),
  ]);
  expect(native!.getTime()).toBeGreaterThan(
    new Date("2020-01-05T00:00:00.000Z").getTime(),
  );
}

describe("an ordinary transition of a record whose history is being imported", () => {
  it("does not wait for the import and its row comes after the imported ones", async () => {
    const running = await holdImport();

    expect(await settledWithin(paymentOutcome(record))).toBe("done");
    await running.commit();

    await expectImportedRowsBeforeThePayment();
  });

  it("does not wait for the import and keeps only its own row when the import is rolled back", async () => {
    const running = await holdImport();

    expect(await settledWithin(paymentOutcome(record))).toBe("done");
    await running.rollBack();

    expect(await stepsOf(record)).toEqual([NATIVE_PAYMENT]);
  });
});

describe("an import of a record whose ordinary transition runs at the same moment", () => {
  it("is refused with history-exists after the transition committed", async () => {
    expect(await paymentOutcome(record)).toBe("done");

    expect(await importOutcome(record)).toBe("workflows.history-exists");
    expect(await stepsOf(record)).toEqual([NATIVE_PAYMENT]);
  });

  it("does not wait for an open transition and its rows come before the transition's row", async () => {
    const payingNow = await holdPayment(record);

    expect(await settledWithin(importOutcome(record))).toBe("done");
    await payingNow.commit();

    await expectImportedRowsBeforeThePayment();
  });

  it("does not wait for an open transition and keeps only its rows when the transition is rolled back", async () => {
    const payingNow = await holdPayment(record);

    expect(await settledWithin(importOutcome(record))).toBe("done");
    await payingNow.rollBack();

    expect(await stepsOf(record)).toEqual(THREE_IMPORTED_ROWS);
  });
});

describe("an import that holds one record", () => {
  it("lets another record of the same organization change and import meanwhile", async () => {
    const other = await createRequest(world.orgA, world.anna, "approved");
    const third = await createRequest(world.orgA, world.anna, "approved");
    const running = await holdImport();

    expect(await settledWithin(paymentOutcome(other))).toBe("done");
    expect(await settledWithin(importOutcome(third))).toBe("done");
    await running.commit();

    expect(await stepsOf(other)).toEqual([NATIVE_PAYMENT]);
    expect(await stepsOf(third)).toEqual(THREE_IMPORTED_ROWS);
    expect(await stepsOf(record)).toEqual(THREE_IMPORTED_ROWS);
  });

  it("lets a record of another organization change and import meanwhile", async () => {
    const foreignPaid = await createRequest(
      world.orgB,
      world.celina,
      "approved",
    );
    const foreignImported = await createRequest(
      world.orgB,
      world.celina,
      "approved",
    );
    const running = await holdImport();

    expect(await settledWithin(paymentOutcome(foreignPaid))).toBe("done");
    expect(await settledWithin(importOutcome(foreignImported))).toBe("done");
    await running.commit();

    expect(await stepsOf(foreignPaid)).toEqual([NATIVE_PAYMENT]);
    expect(await stepsOf(foreignImported)).toEqual(THREE_IMPORTED_ROWS);
    expect(await stepsOf(record)).toEqual(THREE_IMPORTED_ROWS);
  });
});
