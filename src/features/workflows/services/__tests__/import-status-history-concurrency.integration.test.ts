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
import {
  createRequest,
  createWorld,
  endOpenTransactions,
  holdTransaction,
  inJobOf,
  jobContextOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";

let record: RequestRow;

beforeEach(async () => {
  const { orgA, anna } = await createWorld();
  record = await createRequest(orgA, anna, "approved");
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
