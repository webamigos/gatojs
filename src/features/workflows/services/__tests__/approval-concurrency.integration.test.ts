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
  return { default: invoiceConfig };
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

  it("does not stop a transition without approvals", async () => {
    await holdLockOf(big);

    expect(await outcomeOf(world.fin, rejectionOf(big))).toBe(
      "submitted -> rejected",
    );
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
      restartWaiting(tx, invoiceWorkflow, world.anna, big.id),
    );

    expect(await lastApprovalAfter(open)).toBe("workflows.status-changed");
    await expectOnlyHead();
  });

  it("is refused when it withdrew and submitted the invoice again", async () => {
    const open = await hold(
      world.anna,
      { recordId: big.id, transition: "withdraw", from: "submitted" },
      { recordId: big.id, transition: "submit", from: "draft" },
    );

    expect(await lastApprovalAfter(open)).toBe("workflows.status-changed");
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
          restartWaiting(tx, invoiceWorkflow, world.anna, big.id),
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

  it("does not stop a rejection", async () => {
    const rejection = await hold(world.fin, rejectionOf(big));
    expect(await outcomeOf(world.head, input)).toBe(RECORDED);
    await rejection.commit();

    expect(await statusOf(big)).toBe("rejected");
    expect(await outcomeOf(world.fin, input)).toBe("workflows.status-changed");
  });
});
