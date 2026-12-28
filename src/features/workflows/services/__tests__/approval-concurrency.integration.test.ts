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
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { invoiceModules } =
    await import("../../__tests__/invoice-modules-fixture");
  return { modules: invoiceModules };
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { invoiceWorkflow } from "../../__tests__/invoice-workflow-fixture";
import {
  announced,
  approvalOf,
  approve,
  createInvoice,
  createInvoiceWorld,
  outcomeOf,
  rejectionOf,
  resultOf,
  rowsOf,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  endOpenTransactions,
  holdTransaction,
  inRequestOf,
  statusOf,
  untilWaiting,
  type OpenTransaction,
  type RequestRow,
  type Tx,
} from "../../__tests__/transition-world-fixture";
import { applyTransition, restartWaiting } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";

const RECORDED = "submitted -> submitted";
const APPROVED = "submitted -> approved";

let world: InvoiceWorld;
let big: RequestRow;
let input: TransitionInput;

beforeEach(async () => {
  probe.reset();
  announced.length = 0;
  world = await createInvoiceWorld();
  big = await createInvoice(world.anna, "12000");
  input = await approvalOf(big);
});

afterEach(async () => {
  await endOpenTransactions();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function hold(
  actor: OrgContext,
  ...inputs: TransitionInput[]
): Promise<OpenTransaction> {
  return holdTransaction((tx) =>
    inRequestOf(actor, async () => {
      for (const next of inputs) {
        await applyTransition(tx, invoiceWorkflow, actor, next);
      }
    }),
  );
}

function holdLockOf({ id }: RequestRow): Promise<OpenTransaction> {
  return holdTransaction((tx) =>
    lockForOrganization(tx, world.orgA, `workflow:invoices.invoice:${id}`),
  );
}

function holdUpdate(
  data: Parameters<Tx["invitation"]["update"]>[0]["data"],
): Promise<OpenTransaction> {
  return holdTransaction((tx) =>
    tx.invitation.update({ where: { id: big.id }, data }),
  );
}

async function withinSeconds<T>(
  seconds: number,
  started: Promise<T>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`still waiting after ${seconds} s`)),
      seconds * 1000,
    );
  });
  try {
    return await Promise.race([started, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function peopleInHistory(): Promise<(string | null)[]> {
  return (await rowsOf(big)).map(({ actorUserId }) => actorUserId);
}

describe("the head of department and finance at the same moment", () => {
  it.each(Array.from({ length: 20 }, (_, index) => index + 1))(
    "approve the invoice once, round %i",
    async (round) => {
      const lock = await holdLockOf(big);
      const [one, other] =
        round % 2 === 1 ? [world.head, world.fin] : [world.fin, world.head];
      const first = outcomeOf(one, input);
      await untilWaiting(1, first);
      const second = outcomeOf(other, input);
      await untilWaiting(2, Promise.race([first, second]));
      await lock.commit();

      expect((await Promise.all([first, second])).toSorted()).toEqual([
        APPROVED,
        RECORDED,
      ]);
      expect(await statusOf(big)).toBe("approved");
      expect((await rowsOf(big)).map(({ toStatus }) => toStatus)).toEqual([
        "submitted",
        "approved",
      ]);
      expect(announced).toMatchObject([{ from: "submitted", to: "approved" }]);
    },
  );
});

describe("an approval that waits for an open approval of the same invoice", () => {
  it("counts it after the commit", async () => {
    const open = await hold(world.head, input);
    const second = outcomeOf(world.fin, input);
    await open.untilItWaits(second);
    await open.commit();

    expect(await second).toBe(APPROVED);
    expect(await statusOf(big)).toBe("approved");
  });

  it("does not count it after a rollback", async () => {
    const open = await hold(world.head, input);
    const second = outcomeOf(world.fin, input);
    await open.untilItWaits(second);
    await open.rollBack();

    expect(await second).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
    expect(await peopleInHistory()).toEqual([world.fin.userId]);
  });

  it.each([
    ["head", "workflows.already-approved"],
    ["head2", "workflows.approval-not-needed"],
  ] as const)(
    "of %s does not take the same place again",
    async (person, code) => {
      const open = await hold(world.head, input);
      const second = outcomeOf(world[person], input);
      await open.untilItWaits(second);
      await open.commit();

      expect(await second).toBe(code);
      expect(await statusOf(big)).toBe("submitted");
      expect(await peopleInHistory()).toEqual([world.head.userId]);
    },
  );

  it("finds the new status when the last place was taken meanwhile", async () => {
    await approve(world.head, big);
    const last = await hold(world.fin, input);
    const late = outcomeOf(world.ola, input);
    await last.untilItWaits(late);
    await last.commit();

    expect(await late).toBe("workflows.status-changed");
    expect(await statusOf(big)).toBe("approved");
    expect(await peopleInHistory()).toEqual([
      world.head.userId,
      world.fin.userId,
    ]);
    expect(announced).toEqual([]);
  });

  it("is about one record: another invoice does not wait", async () => {
    const small = await createInvoice(world.anna, "500");
    await holdLockOf(big);

    expect(await approve(world.head, small)).toBe(APPROVED);
  });
});

describe("a transition without approvals and another transaction on an invoice", () => {
  it("waits for the lock of the same invoice and goes on after the commit", async () => {
    const lock = await holdLockOf(big);
    const rejection = outcomeOf(world.fin, rejectionOf(big));
    await lock.untilItWaits(rejection);
    await lock.commit();

    expect(await rejection).toBe("submitted -> rejected");
    expect(await statusOf(big)).toBe("rejected");
  });

  it("waits for a withdrawal of the same invoice and is refused after its commit", async () => {
    const open = await hold(world.anna, {
      recordId: big.id,
      transition: "withdraw",
      from: "submitted",
    });
    const rejection = outcomeOf(world.fin, rejectionOf(big));
    await open.untilItWaits(rejection);
    await open.commit();

    expect(await rejection).toBe("workflows.status-changed");
    expect(await statusOf(big)).toBe("draft");
    expect(await peopleInHistory()).toEqual([world.anna.userId]);
  });

  it("does not wait for a transaction that holds another invoice of the same organization", async () => {
    const small = await createInvoice(world.anna, "500");
    await hold(world.head2, rejectionOf(big));

    expect(
      await withinSeconds(5, outcomeOf(world.fin, rejectionOf(small))),
    ).toBe("submitted -> rejected");
    expect(await statusOf(small)).toBe("rejected");
  });
});

describe("the last approval while another transaction changes the record", () => {
  beforeEach(async () => {
    expect(await approve(world.head, big)).toBe(RECORDED);
  });

  async function lastApprovalAfter(open: OpenTransaction): Promise<string> {
    const last = outcomeOf(world.fin, input);
    await open.untilItWaits(last);
    await open.commit();
    return last;
  }

  async function expectOnlyHead(status = "submitted") {
    expect(await statusOf(big)).toBe(status);
    expect(
      await prisma.statusChange.count({
        where: { organizationId: world.orgA, actorUserId: world.fin.userId },
      }),
    ).toBe(0);
    expect(announced).toEqual([]);
  }

  it.each([
    ["the amount", { role: "90000" }],
    ["the needed people", { role: "500" }],
    ["the supplier", { email: "other@example.com" }],
  ])("is refused when it changed %s", async (_what, data) => {
    expect(await lastApprovalAfter(await holdUpdate(data))).toBe(
      "workflows.record-changed",
    );
    await expectOnlyHead();
  });

  it("is refused when the approver became the author", async () => {
    const open = await holdUpdate({ inviterId: world.fin.userId });

    expect(await lastApprovalAfter(open)).toBe("invoices.own-invoice");
    await expectOnlyHead();
  });

  it("works when it changed a field that is not covered", async () => {
    const open = await holdUpdate({
      expiresAt: new Date("2027-06-01T00:00:00.000Z"),
    });

    expect(await lastApprovalAfter(open)).toBe(APPROVED);
    expect(await statusOf(big)).toBe("approved");
  });

  it("works when the new amount is rolled back", async () => {
    const open = await holdUpdate({ role: "90000" });
    const last = outcomeOf(world.fin, input);
    await open.untilItWaits(last);
    await open.rollBack();

    expect(await last).toBe(APPROVED);
  });

  it("is refused when it ran restartWaiting", async () => {
    const open = await holdTransaction((tx) =>
      restartWaiting(tx, invoiceWorkflow, world.anna, {
        recordId: big.id,
        from: "submitted",
      }),
    );

    expect(await lastApprovalAfter(open)).toBe("workflows.status-changed");
    await expectOnlyHead();
  });

  it("is refused as a new round when it withdrew and submitted the invoice again", async () => {
    const open = await hold(
      world.anna,
      { recordId: big.id, transition: "withdraw", from: "submitted" },
      { recordId: big.id, transition: "submit", from: "draft" },
    );

    expect(await lastApprovalAfter(open)).toBe("workflows.record-changed");
    await expectOnlyHead();
  });

  it("is refused when it rejected the invoice", async () => {
    const open = await hold(world.head2, rejectionOf(big));

    expect(await lastApprovalAfter(open)).toBe("workflows.status-changed");
    await expectOnlyHead("rejected");
  });

  it("wins over a rejection that comes after it", async () => {
    const last = await hold(world.fin, input);
    const rejection = outcomeOf(world.head2, rejectionOf(big));
    await last.untilItWaits(rejection);
    await last.commit();

    expect(await rejection).toBe("workflows.status-changed");
    expect(await statusOf(big)).toBe("approved");
    expect(await peopleInHistory()).toEqual([
      world.head.userId,
      world.fin.userId,
    ]);
  });
});

describe("the first approval while another transaction changes the record", () => {
  it.each([
    ["the amount", () => holdUpdate({ role: "13000" })],
    [
      "the start of the waiting",
      () =>
        holdTransaction((tx) =>
          restartWaiting(tx, invoiceWorkflow, world.anna, {
            recordId: big.id,
            from: "submitted",
          }),
        ),
    ],
  ])("does not count after a change of %s", async (_what, start) => {
    const open = await start();
    expect(await outcomeOf(world.head, input)).toBe(RECORDED);
    await open.commit();

    expect(await outcomeOf(world.fin, input)).toBe("workflows.record-changed");
    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
  });

  it("waits for a rejection of the same invoice and is refused after its commit", async () => {
    const rejection = await hold(world.fin, rejectionOf(big));
    const first = outcomeOf(world.head, input);
    await rejection.untilItWaits(first);
    await rejection.commit();

    expect(await first).toBe("workflows.status-changed");
    expect(await statusOf(big)).toBe("rejected");
    expect(await peopleInHistory()).toEqual([world.fin.userId]);
  });

  it("waits for a rejection of the same invoice and counts after its rollback", async () => {
    const rejection = await hold(world.fin, rejectionOf(big));
    const first = outcomeOf(world.head, input);
    await rejection.untilItWaits(first);
    await rejection.rollBack();

    expect(await first).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
    expect(await peopleInHistory()).toEqual([world.head.userId]);
  });
});

describe("approvals of one invoice with its id in upper and lower case", () => {
  let upper: TransitionInput;

  beforeEach(() => {
    upper = { ...input, recordId: big.id.toUpperCase() };
    expect(upper.recordId).not.toBe(big.id);
  });

  it.each([
    ["the second", () => [input, upper]],
    ["the first", () => [upper, input]],
    ["both", () => [upper, upper]],
  ])(
    "count together at the same moment when %s is upper case",
    async (_which, inputs) => {
      const [headInput, finInput] = inputs();
      const lock = await holdLockOf(big);
      const first = outcomeOf(world.head, headInput);
      await untilWaiting(1, first);
      const second = outcomeOf(world.fin, finInput);
      await untilWaiting(2, Promise.race([first, second]));
      await lock.commit();

      expect((await Promise.all([first, second])).toSorted()).toEqual([
        APPROVED,
        RECORDED,
      ]);
      expect(await statusOf(big)).toBe("approved");
      expect((await rowsOf(big)).map(({ toStatus }) => toStatus)).toEqual([
        "submitted",
        "approved",
      ]);
      expect(announced).toMatchObject([{ from: "submitted", to: "approved" }]);
    },
  );

  it("wait for each other in applyTransition", async () => {
    const open = await hold(world.head, input);
    const second = inRequestOf(world.fin, () =>
      prisma.$transaction((tx) =>
        applyTransition(tx, invoiceWorkflow, world.fin, upper),
      ),
    );
    await open.untilItWaits(second);
    await open.commit();

    await expect(second).resolves.toMatchObject({
      from: "submitted",
      to: "approved",
    });
    expect(await statusOf(big)).toBe("approved");
  });

  it.each([
    ["upper case after lower case", () => [input, upper]],
    ["lower case after upper case", () => [upper, input]],
  ])("of the same person count once, %s", async (_order, inputs) => {
    const [firstInput, secondInput] = inputs();
    const open = await hold(world.head, firstInput);
    const second = outcomeOf(world.head, secondInput);
    await open.untilItWaits(second);
    await open.commit();

    expect(await second).toBe("workflows.already-approved");
    expect(await statusOf(big)).toBe("submitted");
    expect(await peopleInHistory()).toEqual([world.head.userId]);
  });

  it("name the record in the result, the event and the audit log as with lower case", async () => {
    await approve(world.head, big);

    const change = await resultOf(world.fin, upper);

    expect(change?.recordId).toBe(big.id);
    expect(announced.map(({ recordId }) => recordId)).toEqual([big.id]);
    expect(probe.audits).toMatchObject([
      { entityId: big.id },
      { entityId: big.id },
    ]);
  });
});

describe("an edit of the invoice lines and the last approval", () => {
  let line: RequestRow;

  beforeEach(async () => {
    line = await createInvoice(world.anna, "10", "draft");
    expect(await approve(world.head, big)).toBe(RECORDED);
  });

  async function editLines(tx: Tx): Promise<void> {
    await tx.invitation.updateMany({
      where: { id: line.id, organizationId: world.orgA },
      data: { role: "90000" },
    });
    await restartWaiting(tx, invoiceWorkflow, world.anna, {
      recordId: big.id,
      from: "submitted",
    });
  }

  function startEdit(): Promise<string> {
    return inRequestOf(world.anna, () =>
      prisma.$transaction((tx) => editLines(tx)),
    ).then(
      () => "edited",
      (error: { code?: string }) => error.code ?? String(error),
    );
  }

  async function stored() {
    const [invoice, { role }] = await Promise.all(
      [big, line].map(({ id, organizationId }) =>
        prisma.invitation.findFirstOrThrow({ where: { id, organizationId } }),
      ),
    );
    return { status: invoice.status, line: role };
  }

  it("is undone when the approval commits while the edit waits for it", async () => {
    const last = await hold(world.fin, input);
    const edit = startEdit();
    await last.untilItWaits(edit);
    await last.commit();

    expect(await edit).toBe("workflows.status-changed");
    expect(await stored()).toEqual({ status: "approved", line: "10" });
  });

  it("is undone when the approval was committed after the edit read the status", async () => {
    expect(await outcomeOf(world.fin, input)).toBe(APPROVED);

    expect(await startEdit()).toBe("workflows.status-changed");
    expect(await stored()).toEqual({ status: "approved", line: "10" });
  });

  it("is saved when the approval rolls back, and the approvals start again", async () => {
    const last = await hold(world.fin, input);
    const edit = startEdit();
    await last.untilItWaits(edit);
    await last.rollBack();

    expect(await edit).toBe("edited");
    expect(await stored()).toEqual({ status: "submitted", line: "90000" });
    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
  });

  it("refuses the approval when the edit was first", async () => {
    const edit = await holdTransaction((tx) =>
      inRequestOf(world.anna, () => editLines(tx)),
    );
    const last = outcomeOf(world.fin, input);
    await edit.untilItWaits(last);
    await edit.commit();

    expect(await last).toBe("workflows.status-changed");
    expect(await stored()).toEqual({ status: "submitted", line: "90000" });
    expect(announced).toEqual([]);
    expect(await outcomeOf(world.fin, input)).toBe("workflows.record-changed");
    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await approve(world.head, big)).toBe(APPROVED);
  });
});
