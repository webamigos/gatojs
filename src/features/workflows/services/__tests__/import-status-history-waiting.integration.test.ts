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
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () =>
  (await import("../../__tests__/expiry-registry-fixture")).expiryRegistry(),
);
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next-intl/server", () => {
  throw new Error("the worker has no next-intl/server");
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { mailQueue } from "../../__tests__/digest-registry-fixture";
import { runDigest } from "../../__tests__/digest-world-fixture";
import { withExpiry } from "../../__tests__/expiring-workflow-fixture";
import {
  expiringInvoices,
  runExpiry,
  statusesIn,
} from "../../__tests__/expiry-world-fixture";
import {
  importInJob,
  oldChange,
  stepsOf,
  type OldChange,
} from "../../__tests__/imported-history-fixture";
import { invoiceWorkflow } from "../../__tests__/invoice-workflow-fixture";
import {
  approve,
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { takeMails } from "../../__tests__/queued-mails-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import type { RequestRow } from "../../__tests__/transition-world-fixture";
import {
  invoices,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import {
  seedRecord,
  type SeededRecord,
} from "../../__tests__/waiting-rows-fixture";
import type { Workflow } from "../../define-workflow";
import { waitingRecords } from "../waiting-records";

const NOW = "2027-03-10T10:00:00.000Z";
const MARCH_1 = "2027-03-01T10:00:00.000Z";

const SUBMITTED_IN_2020 = [
  oldChange(null, "draft", "2020-01-02", { author: "J. Smith" }),
  oldChange("draft", "submitted", "2020-01-03", { transition: "submit" }),
];

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  probe.reset();
  mailQueue.reset();
  registerOnly({ invoices: [invoices()] });
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function importInvoice(
  record: SeededRecord,
  {
    author = world.anna,
    actor = world.ola,
    workflow = invoiceWorkflow,
    changes = SUBMITTED_IN_2020,
  }: {
    author?: OrgContext;
    actor?: OrgContext;
    workflow?: Workflow;
    changes?: readonly OldChange[];
  } = {},
): Promise<RequestRow> {
  const invoice = await seedRecord(author, record);
  await importInJob(invoice, {
    workflow,
    changes,
    actorUserId: actor.userId,
  });
  return invoice;
}

async function waitingFor(person: OrgContext) {
  const { rows } = await waitingRecords(person, { limit: 50 });
  return rows.map(({ label, since, progress }) => ({
    label,
    since: since.toISOString(),
    progress,
  }));
}

describe("an imported record that waits for a decision", () => {
  it("waits since the moment that the import wrote to the record, not since its last old change", async () => {
    await importInvoice({ amount: "12000", since: MARCH_1 });
    await importInvoice(
      { amount: "13000", since: MARCH_1 },
      { author: world.neighbour, actor: world.neighbour },
    );

    expect(await waitingFor(world.head)).toEqual([
      {
        label: "FV 12000",
        since: "2027-03-01T10:00:00.000Z",
        progress: { given: 0, needed: 2 },
      },
    ]);
  });

  it("still needs both approvals, also of the person who ran the import", async () => {
    const big = await importInvoice(
      { amount: "12000", since: MARCH_1 },
      {
        actor: world.head,
        changes: [
          oldChange(null, "submitted", "2020-01-02"),
          oldChange("submitted", "approved", "2020-01-03", {
            transition: "approve",
            author: "head",
          }),
          oldChange("approved", "submitted", "2020-01-04"),
        ],
      },
    );

    expect(await approve(world.head, big)).toBe("submitted -> submitted");
    expect(await approve(world.fin, big)).toBe("submitted -> approved");
    expect(await stepsOf(big)).toEqual([
      "import: null -> submitted",
      "import: submitted -> approved",
      "import: approved -> submitted",
      "user: submitted -> submitted",
      "user: submitted -> approved",
    ]);
  });

  it("is imported whatever the where of the registration says, and listed only when it fits", async () => {
    registerOnly({
      invoices: [invoices({ where: () => ({ email: "listed@example.com" }) })],
    });
    const listed = await importInvoice({
      amount: "100",
      since: MARCH_1,
      email: "listed@example.com",
    });
    const hidden = await importInvoice({
      amount: "200",
      since: MARCH_1,
      email: "hidden@example.com",
    });

    expect(await stepsOf(listed)).toHaveLength(2);
    expect(await stepsOf(hidden)).toHaveLength(2);
    expect(await waitingFor(world.head)).toMatchObject([{ label: "FV 100" }]);
  });

  it("is in the first digest with the days since that moment", async () => {
    await importInvoice({ amount: "500", since: MARCH_1 });
    expect(await takeMails()).toEqual([]);

    await runDigest({
      organizationId: world.orgA,
      at: "2027-03-11T07:00:00.000Z",
    });

    const mail = (await takeMails()).find(
      ({ to }) => to === "head@example.com",
    );
    expect(mail?.subject).toBe("1 rekord czeka na Ciebie");
    expect(mail?.text).toContain("od 10 dni");
  });
});

describe("the automatic transition of an imported record", () => {
  it("counts its days from the record, not from the old changes", async () => {
    const workflow = withExpiry();
    registerOnly({ invoices: [expiringInvoices(workflow)] });
    const overdue = await importInvoice(
      { amount: "1", since: "2020-01-03T00:00:00.000Z" },
      { workflow },
    );
    await importInvoice({ amount: "2", since: MARCH_1 }, { workflow });

    expect(
      await runExpiry({
        organizationId: world.orgA,
        at: "2027-03-10T22:20:00.000Z",
      }),
    ).toEqual({ expired: 1, refused: 0 });

    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "submitted",
    });
    expect(await stepsOf(overdue)).toEqual([
      "import: null -> draft",
      "import: draft -> submitted",
      "system: submitted -> expired",
    ]);
  });
});
