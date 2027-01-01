import { Client } from "pg";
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
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("../../__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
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
import {
  TenantScopeError,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  approve,
  changeInvoice,
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import {
  DECIDE,
  invoiceWorkflow,
  withInvoiceApprove,
  withInvoiceNeeds,
} from "../../__tests__/invoice-workflow-fixture";
import { orderWorkflow } from "../../__tests__/order-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  invoices,
  orders,
  registerEverything,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "../../__tests__/waiting-rows-fixture";
import {
  contextOf,
  inJobOf,
  inRequestOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { waitingRecords } from "../waiting-records";

const RECORDED = "submitted -> submitted";
const NOBODY = "00000000-0000-4000-8000-0000000000ff";

let world: InvoiceWorld;

beforeEach(async () => {
  probe.reset();
  registerEverything();
  world = await createInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function waitingFor(person: OrgContext, limit = 50) {
  return inRequestOf(person, () => waitingRecords(person, { limit }));
}

async function labelsFor(person: OrgContext, limit = 50): Promise<string[]> {
  const { rows } = await waitingFor(person, limit);
  return rows.map(({ label }) => label);
}

function seedBig(author = world.anna): Promise<RequestRow> {
  return seedRecord(author, {
    amount: "12000",
    since: "2027-03-01T10:00:00.000Z",
  });
}

function seedSmall(author = world.anna): Promise<RequestRow> {
  return seedRecord(author, {
    amount: "500",
    since: "2027-03-01T11:00:00.000Z",
  });
}

async function sqlOf(work: () => Promise<unknown>): Promise<string[]> {
  const query = vi.spyOn(Client.prototype, "query");
  try {
    await work();
    return query.mock.calls.map(([statement]) => JSON.stringify(statement));
  } finally {
    query.mockRestore();
  }
}

function readsOf(table: string, sql: string[]): number {
  return sql.filter((statement) => statement.includes(table)).length;
}

describe("the records that wait for a person", () => {
  it("are the ones the person can approve, with their link, date and count", async () => {
    const big = await seedBig();
    const small = await seedSmall();

    expect(await waitingFor(world.head)).toStrictEqual({
      rows: [
        {
          workflow: "invoices.invoice",
          recordId: big.id,
          status: "submitted",
          since: new Date("2027-03-01T10:00:00.000Z"),
          label: "FV 12000",
          href: `/invoices/${big.id}`,
          progress: { given: 0, needed: 2 },
        },
        {
          workflow: "invoices.invoice",
          recordId: small.id,
          status: "submitted",
          since: new Date("2027-03-01T11:00:00.000Z"),
          label: "FV 500",
          href: `/invoices/${small.id}`,
          progress: null,
        },
      ],
      limited: false,
      incomplete: false,
    });
  });

  it("are other ones for finance, the owner and the author", async () => {
    await seedBig();
    await seedSmall();

    expect(await labelsFor(world.fin)).toEqual(["FV 12000"]);
    expect(await labelsFor(world.ola)).toEqual(["FV 12000", "FV 500"]);
    expect(await waitingFor(world.anna)).toStrictEqual({
      rows: [],
      limited: false,
      incomplete: false,
    });
  });

  it("no longer include a record that the person approved or whose place is filled", async () => {
    const big = await seedBig();
    await seedSmall();
    expect(await approve(world.head, big)).toBe(RECORDED);

    expect(await labelsFor(world.head)).toEqual(["FV 500"]);
    expect(await labelsFor(world.head2)).toEqual(["FV 500"]);
    expect((await waitingFor(world.fin)).rows).toMatchObject([
      { label: "FV 12000", progress: { given: 1, needed: 2 } },
    ]);
  });

  it("include an approved record again when its content changed", async () => {
    const big = await seedBig();
    expect(await approve(world.head, big)).toBe(RECORDED);

    await changeInvoice(big, { role: "13000" });

    expect((await waitingFor(world.head)).rows).toMatchObject([
      { label: "FV 13000", progress: { given: 0, needed: 2 } },
    ]);
  });

  it("do not include an own record of the person", async () => {
    await seedSmall(world.head);

    expect(await labelsFor(world.head)).toEqual([]);
    expect(await labelsFor(world.head2)).toEqual(["FV 500"]);
  });

  it("do not include a record that the person can only reject, when it waits for approvals", async () => {
    await seedBig();

    expect(await labelsFor({ ...world.head2, memberRole: "decider" })).toEqual(
      [],
    );
  });

  it("are the same for a custom role with the permissions of finance", async () => {
    await seedBig();
    await seedSmall();

    expect(
      await labelsFor({ ...world.head2, memberRole: "controller" }),
    ).toEqual(["FV 12000"]);
  });

  it("do not include an approval while somebody impersonates the person", async () => {
    await seedBig();

    expect(
      await labelsFor({ ...world.fin, impersonatedBy: world.support }),
    ).toEqual([]);
  });

  it("follow a status that was written directly with Prisma", async () => {
    const small = await seedSmall();
    await changeInvoice(small, { status: "approved" });
    expect(await labelsFor(world.head)).toEqual([]);

    await changeInvoice(small, { status: "submitted" });
    expect(await labelsFor(world.head)).toEqual(["FV 500"]);
  });

  it("can be read in a job of the organization too", async () => {
    await seedSmall();

    const { rows } = await inJobOf(world.head, () =>
      waitingRecords(world.head, { limit: 50 }),
    );

    expect(rows.map(({ label }) => label)).toEqual(["FV 500"]);
  });
});

describe("a transition that is neither a decision nor has approvals", () => {
  it("puts nothing in the list, also when the person can make it", async () => {
    await seedRecord(world.anna, {
      amount: "1",
      since: "2027-03-01T10:00:00.000Z",
      status: "draft",
    });
    await seedRecord(world.anna, {
      amount: "2",
      since: "2027-03-01T10:00:00.000Z",
      status: "planned",
    });

    expect(await labelsFor(world.ola)).toEqual([]);
  });

  it("does not hide the decision next to it", async () => {
    await seedRecord(world.anna, {
      amount: "3",
      since: "2027-03-01T10:00:00.000Z",
      status: "open",
    });

    expect((await waitingFor(world.ola)).rows).toMatchObject([
      {
        workflow: "requests.order",
        status: "open",
        label: "PO 3",
        progress: null,
      },
    ]);
  });
});

describe("a decision in another status than the one with approvals", () => {
  it("puts its records in the list", async () => {
    registerOnly({
      invoices: [
        invoices({
          workflow: {
            ...invoiceWorkflow,
            transitions: {
              ...invoiceWorkflow.transitions,
              reopen: {
                from: ["rejected"],
                to: "submitted",
                permission: DECIDE,
                labelKey: "transition-submit",
                decision: true,
              },
            },
          },
        }),
      ],
    });
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-03-01T10:00:00.000Z",
      status: "rejected",
    });

    expect(await labelsFor(world.head)).toEqual(["FV 500"]);
  });
});

describe("a record that only a person from outside can move on", () => {
  it("does not wait for the owner, and the others stay", async () => {
    const { place, accept } = orderWorkflow.transitions;
    registerOnly({
      invoices: [invoices()],
      requests: [
        orders({
          workflow: {
            ...orderWorkflow,
            transitions: {
              place,
              accept: { ...accept, decision: undefined, external: true },
            },
          },
        }),
      ],
    });
    await seedSmall();
    await seedRecord(world.anna, {
      amount: "7",
      since: "2027-03-01T10:00:00.000Z",
      status: "open",
    });

    expect(await waitingFor(world.ola)).toMatchObject({
      rows: [{ label: "FV 500" }],
      limited: false,
      incomplete: false,
    });
  });
});

describe("a workflow of a module that the project does not have", () => {
  it("is left out, also for an owner, and the others stay", async () => {
    registerOnly({
      invoices: [invoices()],
      removed: [
        orders({
          workflow: {
            ...orderWorkflow,
            key: "removed.order",
            module: "removed",
          },
        }),
      ],
    });
    await seedSmall();
    await seedRecord(world.anna, {
      amount: "7",
      since: "2027-03-01T10:00:00.000Z",
      status: "open",
    });

    expect(await waitingFor(world.ola)).toMatchObject({
      rows: [{ label: "FV 500" }],
      limited: false,
    });
  });
});

describe("the records of several workflows", () => {
  beforeEach(async () => {
    await seedRecord(world.anna, {
      amount: "2",
      since: "2027-03-02T10:00:00.000Z",
      status: "open",
    });
    await seedRecord(world.anna, {
      amount: "300",
      since: "2027-03-03T10:00:00.000Z",
    });
    await seedRecord(world.anna, {
      amount: "100",
      since: "2027-03-01T10:00:00.000Z",
    });
  });

  it("are one list, the oldest first", async () => {
    expect(await labelsFor(world.ola)).toEqual(["FV 100", "PO 2", "FV 300"]);
  });

  it("are cut together, so the oldest ones stay", async () => {
    const { rows, limited } = await waitingFor(world.ola, 2);

    expect(rows.map(({ label }) => label)).toEqual(["FV 100", "PO 2"]);
    expect(limited).toBe(true);
  });

  it("leave out a module that the person cannot open, without reading its records", async () => {
    const describe = vi.fn(() => ({ label: "Secret", href: "/orders" }));
    registerOnly({ requests: [orders({ describe })] });

    const sql = await sqlOf(async () =>
      expect(await waitingFor(world.head)).toStrictEqual({
        rows: [],
        limited: false,
        incomplete: false,
      }),
    );

    expect(describe).not.toHaveBeenCalled();
    expect(readsOf("invitations", sql)).toBe(0);
  });
});

describe("records that wait since the same moment", () => {
  it("are in the order of their ids, also across workflows", async () => {
    const since = "2027-03-01T10:00:00.000Z";
    await seedRecord(world.anna, {
      id: "00000000-0000-4000-8000-000000000003",
      amount: "3",
      since,
    });
    await seedRecord(world.anna, {
      id: "00000000-0000-4000-8000-000000000002",
      amount: "2",
      since,
      status: "open",
    });
    await seedRecord(world.anna, {
      id: "00000000-0000-4000-8000-000000000001",
      amount: "1",
      since,
    });

    expect(await labelsFor(world.ola)).toEqual(["FV 1", "PO 2", "FV 3"]);
  });

  it("are the ones with the lowest ids when there are more than the limit", async () => {
    await seedMany(world.anna, 300, (index) => {
      const number = 300 - index;
      return {
        id: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
        amount: String(number),
        since: "2027-03-01T10:00:00.000Z",
      };
    });

    const { rows } = await waitingFor(world.head);

    expect(rows).toHaveLength(50);
    expect(rows[0]?.label).toBe("FV 1");
    expect(rows[49]?.label).toBe("FV 50");
  });

  it("are neither skipped nor repeated when they are read in several blocks", async () => {
    registerOnly({
      invoices: [
        invoices({
          workflow: withInvoiceApprove({
            refuse: ({ email }) =>
              email === "shown@example.com" ? null : "invoices.hidden",
          }),
        }),
      ],
    });
    await seedMany(world.anna, 250, (index) => {
      const number = 250 - index;
      return {
        id: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
        amount: String(number),
        since: "2027-03-01T10:00:00.000Z",
        email: [1, 100, 101, 200, 201, 250].includes(number)
          ? "shown@example.com"
          : "hidden@example.com",
      };
    });

    expect(await waitingFor(world.head)).toMatchObject({
      rows: [
        { label: "FV 1" },
        { label: "FV 100" },
        { label: "FV 101" },
        { label: "FV 200" },
        { label: "FV 201" },
        { label: "FV 250" },
      ],
      limited: false,
    });
  });
});

describe("a person in two organizations", () => {
  let headInBeta: OrgContext;

  beforeEach(async () => {
    const { userId } = world.head;
    await prisma.member.create({
      data: { organizationId: world.orgB, userId, role: "head" },
    });
    headInBeta = contextOf(userId, world.orgB, {
      orgRole: "member",
      memberRole: "head",
    });
  });

  it("sees only the records of the active one", async () => {
    await seedSmall();
    await seedRecord(world.neighbour, {
      amount: "900",
      since: "2027-02-01T10:00:00.000Z",
    });

    expect(await labelsFor(world.head)).toEqual(["FV 500"]);
    expect(await labelsFor(headInBeta)).toEqual(["FV 900"]);
  });

  it("does not lose records behind many older ones of the other organization", async () => {
    await seedSmall();
    await seedMany(world.neighbour, 500, (index) => ({
      amount: "900",
      since: minuteOf("2027-02-01", index),
    }));

    expect(await waitingFor(world.head)).toMatchObject({
      rows: [{ label: "FV 500" }],
      limited: false,
    });
  });

  it("is refused by the tenant guard when a registration names another organization", async () => {
    await seedSmall();
    registerOnly({
      invoices: [invoices({ where: () => ({ organizationId: world.orgB }) })],
    });

    await expect(waitingFor(world.head)).rejects.toBeInstanceOf(
      TenantScopeError,
    );
  });
});

describe("the where of a registration", () => {
  it("narrows the list, also when it names the field of the status", async () => {
    await seedSmall();
    registerOnly({
      invoices: [invoices({ where: () => ({ status: "approved" }) })],
    });

    expect(await labelsFor(world.head)).toEqual([]);
  });
});

describe("the limit", () => {
  async function seedThree(): Promise<void> {
    await seedMany(world.anna, 3, (index) => ({
      amount: String(index + 1),
      since: minuteOf("2027-03-01", index),
    }));
  }

  it("keeps the oldest rows and says that there are more", async () => {
    await seedThree();

    const { rows, limited } = await waitingFor(world.head, 2);

    expect(rows.map(({ label }) => label)).toEqual(["FV 1", "FV 2"]);
    expect(limited).toBe(true);
  });

  it("is not reported when the last record still fits", async () => {
    await seedThree();

    expect(await waitingFor(world.head, 3)).toMatchObject({
      rows: [{ label: "FV 1" }, { label: "FV 2" }, { label: "FV 3" }],
      limited: false,
    });
  });
});

describe("the reading of many records", () => {
  const seen = new Set<string>();

  function hidingOwn(where?: Parameters<typeof invoices>[0]): void {
    registerOnly({
      invoices: [
        invoices({
          workflow: withInvoiceApprove({
            refuse: ({ id, inviterId }, { userId }) => {
              seen.add(id);
              return inviterId === userId ? "invoices.own-invoice" : null;
            },
          }),
          ...where,
        }),
      ],
    });
  }

  function seedHidden(count: number): Promise<void> {
    return seedMany(world.head, count, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
    }));
  }

  beforeEach(() => {
    seen.clear();
    hidingOwn();
  });

  it("stops after 500 records of a workflow and says that there may be more", async () => {
    await seedHidden(700);
    await seedRecord(world.anna, {
      amount: "777",
      since: "2027-03-05T10:00:00.000Z",
    });

    expect(await waitingFor(world.head)).toStrictEqual({
      rows: [],
      limited: true,
      incomplete: false,
    });
    expect(seen.size).toBe(500);
  });

  it("finds the one record when the registration has a where for the person", async () => {
    await seedHidden(700);
    await seedRecord(world.anna, {
      amount: "777",
      since: "2027-03-05T10:00:00.000Z",
    });
    hidingOwn({
      where: ({ userId }) => ({ inviterId: { not: userId ?? NOBODY } }),
    });

    expect(await waitingFor(world.head)).toMatchObject({
      rows: [{ label: "FV 777" }],
      limited: false,
    });
    expect(seen.size).toBe(1);
  });

  it("still reads the record at place 500, and not the one at place 501", async () => {
    await seedHidden(499);
    await seedRecord(world.anna, {
      amount: "777",
      since: "2027-03-05T10:00:00.000Z",
    });
    expect(await waitingFor(world.head)).toMatchObject({
      rows: [{ label: "FV 777" }],
      limited: true,
    });

    await seedRecord(world.head, {
      amount: "500",
      since: "2027-02-01T10:00:00.000Z",
    });
    expect(await waitingFor(world.head)).toMatchObject({
      rows: [],
      limited: true,
    });
  });

  it("is not reported as limited after 499 records", async () => {
    await seedHidden(499);

    expect(await waitingFor(world.head)).toStrictEqual({
      rows: [],
      limited: false,
      incomplete: false,
    });
  });

  it("does not take the place of another workflow, and is still reported", async () => {
    registerOnly({
      invoices: [invoices()],
      requests: [orders()],
    });
    await seedMany(world.ola, 500, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
    }));
    await seedRecord(world.anna, {
      amount: "7",
      since: "2027-03-05T10:00:00.000Z",
      status: "open",
    });

    expect(await waitingFor(world.ola)).toMatchObject({
      rows: [{ label: "PO 7" }],
      limited: true,
    });
  });

  it("stops at the first block of 100 when it already has enough", async () => {
    await seedMany(world.anna, 300, (index) => ({
      amount: String(index + 1),
      since: minuteOf("2027-03-01", index),
    }));

    const { rows, limited } = await waitingFor(world.head);

    expect(rows).toHaveLength(50);
    expect(rows[0]?.label).toBe("FV 1");
    expect(rows[49]?.label).toBe("FV 50");
    expect(limited).toBe(true);
    expect(seen.size).toBe(100);
  });

  it("still finds the one record too many in the next block when the first one fills the list", async () => {
    registerOnly({
      invoices: [
        invoices({
          workflow: withInvoiceApprove({
            refuse: ({ email }) =>
              email === "shown@example.com" ? null : "invoices.hidden",
          }),
        }),
      ],
    });
    await seedMany(world.anna, 101, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
      email:
        index < 50 || index === 100
          ? "shown@example.com"
          : "hidden@example.com",
    }));

    const { rows, limited } = await waitingFor(world.head);

    expect(rows).toHaveLength(50);
    expect(limited).toBe(true);
  });

  it("asks in each block only for the records of this block", async () => {
    await seedHidden(250);
    const query = vi.spyOn(Client.prototype, "query");

    await waitingFor(world.head);
    const idsInReads = query.mock.calls
      .map((call) => JSON.stringify(call))
      .filter((call) => call.includes("invitations"))
      .map((call) => new Set(call.match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)).size);
    query.mockRestore();

    expect(idsInReads).toEqual([1, 101, 101, 51]);
  });

  it("asks only for the ids when no record waits", async () => {
    const sql = await sqlOf(() => waitingFor(world.head));

    expect(readsOf("invitations", sql)).toBe(1);
  });

  it("asks once for the ids, once for the records and once for the approvals of a block", async () => {
    await seedMany(world.anna, 60, (index) => ({
      amount: "12000",
      since: minuteOf("2027-03-01", index),
    }));

    const sql = await sqlOf(() => waitingFor(world.head));

    expect(readsOf("invitations", sql)).toBe(2);
    expect(readsOf("status_changes", sql)).toBe(1);
  });

  it("asks once for the ids of all blocks, and once for the records of each block", async () => {
    await seedHidden(250);

    const sql = await sqlOf(() => waitingFor(world.head));

    expect(seen.size).toBe(250);
    expect(readsOf("invitations", sql)).toBe(4);
  });

  it("reads no content of a record together with the ids", async () => {
    await seedHidden(1);

    const sql = await sqlOf(() => waitingFor(world.head));
    const selected = sql
      .filter((statement) => statement.includes("invitations"))
      .map((statement) => statement.split(" FROM ")[0]);

    expect(selected).toHaveLength(2);
    expect(selected[0]).not.toContain("email");
    expect(selected[1]).toContain("email");
  });

  it("does not ask for the records of a later block when it already has enough", async () => {
    await seedMany(world.anna, 300, (index) => ({
      amount: "500",
      since: minuteOf("2027-03-01", index),
    }));

    const sql = await sqlOf(() => waitingFor(world.head));

    expect(readsOf("invitations", sql)).toBe(2);
  });

  it("does not ask for records when the person decides about nothing", async () => {
    await seedBig();

    const sql = await sqlOf(() => waitingFor(world.anna));

    expect(readsOf("invitations", sql)).toBe(0);
  });

  it("does not ask for records when no workflow is registered", async () => {
    registerOnly({});
    await seedBig();

    const sql = await sqlOf(async () =>
      expect(await waitingFor(world.ola)).toStrictEqual({
        rows: [],
        limited: false,
        incomplete: false,
      }),
    );

    expect(readsOf("invitations", sql)).toBe(0);
  });
});

describe("a change between the reading of two blocks", () => {
  const original = Client.prototype.query as (...args: unknown[]) => unknown;
  const read: string[] = [];
  let firstBlockRead = false;

  function invoiceAt(place: number): RequestRow {
    return {
      id: `00000000-0000-4000-8000-${String(1_000 - place).padStart(12, "0")}`,
      organizationId: world.orgA,
    };
  }

  function seedPlaces(count: number, shown: readonly number[]): Promise<void> {
    return seedMany(world.anna, count, (index) => ({
      id: invoiceAt(index + 1).id,
      amount: String(index + 1),
      since: minuteOf("2027-03-01", index),
      email: shown.includes(index + 1)
        ? "shown@example.com"
        : "hidden@example.com",
    }));
  }

  async function waitingWhile(
    change: () => Promise<unknown>,
  ): Promise<{ labels: string[]; limited: boolean; changes: number }> {
    let changes = 0;
    let failure: unknown;
    const query = vi
      .spyOn(Client.prototype, "query")
      .mockImplementation(async function (this: Client, ...args: unknown[]) {
        if (
          firstBlockRead &&
          changes === 0 &&
          JSON.stringify(args[0]).includes("invitations")
        ) {
          changes += 1;
          await change().catch((error: unknown) => {
            failure = error;
          });
        }
        return original.apply(this, args);
      } as never);
    try {
      const { rows, limited } = await waitingFor(world.head);
      expect(failure).toBeUndefined();
      return { labels: rows.map(({ label }) => label), limited, changes };
    } finally {
      query.mockRestore();
    }
  }

  function remove({ id, organizationId }: RequestRow) {
    return prisma.invitation.deleteMany({ where: { id, organizationId } });
  }

  beforeEach(() => {
    read.length = 0;
    firstBlockRead = false;
    registerOnly({
      invoices: [
        invoices({
          where: () => ({ expiresAt: null }),
          workflow: withInvoiceApprove({
            refuse: ({ role, email }) => {
              read.push(role);
              firstBlockRead ||= role === "100";
              return email === "shown@example.com" ? null : "invoices.hidden";
            },
          }),
        }),
      ],
    });
  });

  it.each([
    ["is deleted", () => remove(invoiceAt(100))],
    [
      "gets another status",
      () => changeInvoice(invoiceAt(100), { status: "approved" }),
    ],
  ])(
    "loses no other record when the last one of the first block %s",
    async (_name, change) => {
      await seedPlaces(250, [1, 99, 101, 102, 200, 201, 250]);

      expect(await waitingWhile(change)).toStrictEqual({
        labels: [
          "FV 1",
          "FV 99",
          "FV 101",
          "FV 102",
          "FV 200",
          "FV 201",
          "FV 250",
        ],
        limited: false,
        changes: 1,
      });
      expect(new Set(read).size).toBe(250);
    },
  );

  it.each([
    ["is deleted", () => remove(invoiceAt(150))],
    [
      "gets another status",
      () => changeInvoice(invoiceAt(150), { status: "approved" }),
    ],
    [
      "leaves the where of the registration",
      () =>
        changeInvoice(invoiceAt(150), {
          expiresAt: new Date("2027-04-01T00:00:00.000Z"),
        }),
    ],
    [
      "moves to another organization",
      () =>
        withoutTenantScope("a record moves to another organization", () =>
          changeInvoice(invoiceAt(150), { organizationId: world.orgB }),
        ),
    ],
  ])(
    "leaves out only the record of the next block that %s",
    async (_name, change) => {
      await seedPlaces(250, [149, 150, 151, 201]);

      expect(await waitingWhile(change)).toStrictEqual({
        labels: ["FV 149", "FV 151", "FV 201"],
        limited: false,
        changes: 1,
      });
    },
  );

  it("still reads the third block when nothing is left of the second one", async () => {
    await seedPlaces(250, [101, 200, 201, 250]);

    expect(
      await waitingWhile(() =>
        prisma.invitation.deleteMany({
          where: {
            organizationId: world.orgA,
            createdAt: {
              gte: new Date("2027-03-01T01:40:00.000Z"),
              lt: new Date("2027-03-01T03:20:00.000Z"),
            },
          },
        }),
      ),
    ).toStrictEqual({
      labels: ["FV 201", "FV 250"],
      limited: false,
      changes: 1,
    });
  });

  it("still says that there may be more after 500 ids, when a record of them is gone", async () => {
    await seedPlaces(501, [500, 501]);

    expect(await waitingWhile(() => remove(invoiceAt(150)))).toStrictEqual({
      labels: ["FV 500"],
      limited: true,
      changes: 1,
    });
    expect(new Set(read).size).toBe(499);
  });

  it("does not say that there may be more after 499 ids", async () => {
    await seedPlaces(499, [499]);

    expect(await waitingWhile(() => remove(invoiceAt(150)))).toStrictEqual({
      labels: ["FV 499"],
      limited: false,
      changes: 1,
    });
  });
});

describe("a record whose registration or definition fails", () => {
  let logs: LogCapture;

  beforeEach(() => {
    logs = captureLogs();
  });

  afterEach(() => {
    logs.restore();
  });

  function describeAllBut500({ id, role }: { id: string; role: string }) {
    if (role === "500") {
      throw new RangeError("supplier Kowalski has no number");
    }
    return { label: `FV ${role}`, href: `/invoices/${id}` };
  }

  it("is left out and logged when describe throws, and the others stay", async () => {
    registerOnly({ invoices: [invoices({ describe: describeAllBut500 })] });
    await seedBig();
    const small = await seedSmall();

    expect(await labelsFor(world.head)).toEqual(["FV 12000"]);
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "error",
      attributes: {
        code: "WORKFLOW_DESCRIBE_FAILED",
        workflow: "invoices.invoice",
        recordId: small.id,
        err: "RangeError",
      },
    });
    expect(JSON.stringify(logs.records)).not.toContain("Kowalski");
  });

  it("does not take the place of another record", async () => {
    registerOnly({ invoices: [invoices({ describe: describeAllBut500 })] });
    await seedRecord(world.anna, {
      amount: "500",
      since: "2027-02-01T10:00:00.000Z",
    });
    await seedRecord(world.anna, {
      amount: "600",
      since: "2027-02-02T10:00:00.000Z",
    });
    await seedRecord(world.anna, {
      amount: "700",
      since: "2027-02-03T10:00:00.000Z",
    });

    expect(await waitingFor(world.head, 2)).toMatchObject({
      rows: [{ label: "FV 600" }, { label: "FV 700" }],
      limited: false,
    });
  });

  it("is left out when the needs of its approval throws, and the others stay", async () => {
    registerOnly({
      invoices: [
        invoices({
          workflow: withInvoiceNeeds(({ role }) => {
            if (role === "500") {
              throw new RangeError("no budget");
            }
            return ["invoices.approve-department" as never];
          }),
        }),
      ],
    });
    await seedBig();
    await seedSmall();

    expect(await labelsFor(world.head)).toEqual(["FV 12000"]);
  });
});
