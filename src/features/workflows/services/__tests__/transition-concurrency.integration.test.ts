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

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  endOpenTransactions,
  historyOf,
  holdTransaction,
  inRequestOf,
  statusOf,
  untilWaiting,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition, runTransition } from "../../api";
import type { StatusTransition } from "../../contracts/transition.schemas";

let world: World;
let anna: OrgContext;
let request: RequestRow;
let events: StatusTransition[];

beforeEach(async () => {
  world = await createWorld();
  anna = contextOf(world.anna, world.orgA);
  request = await createRequest(world.orgA, world.basia, "submitted");
  events = [];
});

afterEach(async () => {
  await endOpenTransactions();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const inputOf = {
  approve: () => ({
    recordId: request.id,
    transition: "approve",
    from: "submitted",
  }),
  cancel: () => ({
    recordId: request.id,
    transition: "cancel",
    from: "submitted",
    reason: "Duplicate",
  }),
};

async function outcomeOf(
  transition: keyof typeof inputOf,
): Promise<string | undefined> {
  try {
    const { data } = await inRequestOf(anna, () =>
      runTransition(
        requestWorkflow,
        anna,
        inputOf[transition](),
        async (_tx, change) => ({
          afterCommit: async () => {
            events.push(change);
          },
        }),
      ),
    );
    return data?.to;
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

function holdApproval() {
  return holdTransaction((tx) =>
    inRequestOf(anna, () =>
      applyTransition(tx, requestWorkflow, anna, inputOf.approve()),
    ),
  );
}

describe("two transitions of one record at the same time", () => {
  it.each(Array.from({ length: 20 }, (_, index) => index + 1))(
    "lets exactly one of approve and cancel win, round %i",
    async (round) => {
      const row = await holdTransaction((tx) =>
        tx.invitation.update({
          where: { id: request.id },
          data: { email: "locked@example.com" },
        }),
      );
      const approveFirst = round % 2 === 1;
      const first = outcomeOf(approveFirst ? "approve" : "cancel");
      await untilWaiting(1, first);
      const second = outcomeOf(approveFirst ? "cancel" : "approve");
      await untilWaiting(2, Promise.race([first, second]));
      await row.commit();

      const outcomes = await Promise.all([first, second]);

      const status = await statusOf(request);
      expect(["approved", "cancelled"]).toContain(status);
      expect(outcomes.toSorted()).toEqual([status, "workflows.status-changed"]);
      expect(await historyOf(world.orgA)).toMatchObject([
        { fromStatus: "submitted", toStatus: status },
      ]);
      expect(events).toMatchObject([{ from: "submitted", to: status }]);
    },
  );

  it("waits for an open transition and gets status-changed when it commits", async () => {
    const approval = await holdApproval();
    const cancellation = outcomeOf("cancel");
    await approval.untilItWaits(cancellation);
    await approval.commit();

    expect(await cancellation).toBe("workflows.status-changed");
    expect(await statusOf(request)).toBe("approved");
    expect(await historyOf(world.orgA)).toMatchObject([
      { transition: "approve" },
    ]);
    expect(events).toEqual([]);
  });

  it("waits for an open transition and succeeds when it rolls back", async () => {
    const approval = await holdApproval();
    const cancellation = outcomeOf("cancel");
    await approval.untilItWaits(cancellation);
    await approval.rollBack();

    expect(await cancellation).toBe("cancelled");
    expect(await statusOf(request)).toBe("cancelled");
    expect(await historyOf(world.orgA)).toMatchObject([
      { transition: "cancel" },
    ]);
    expect(events).toHaveLength(1);
  });
});

describe("refuse while another transaction changes the record", () => {
  it("sees the author that a parallel transaction saved first", async () => {
    const newAuthor = await holdTransaction((tx) =>
      tx.invitation.update({
        where: { id: request.id },
        data: { inviterId: world.anna },
      }),
    );
    const approval = outcomeOf("approve");
    await newAuthor.untilItWaits(approval);
    await newAuthor.commit();

    expect(await approval).toBe("requests.own-request");
    expect(await statusOf(request)).toBe("submitted");
    expect(await historyOf(world.orgA)).toEqual([]);
    expect(events).toEqual([]);
  });

  it("allows the approval when the new author is not saved", async () => {
    const newAuthor = await holdTransaction((tx) =>
      tx.invitation.update({
        where: { id: request.id },
        data: { inviterId: world.anna },
      }),
    );
    const approval = outcomeOf("approve");
    await newAuthor.untilItWaits(approval);
    await newAuthor.rollBack();

    expect(await approval).toBe("approved");
    expect(await statusOf(request)).toBe("approved");
  });
});
