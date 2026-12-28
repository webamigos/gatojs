import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import { prisma } from "@/shared/lib/prisma";
import {
  DECIDE,
  DEPARTMENT,
  FINANCE,
  invoiceWorkflow,
  withInvoiceApprove,
  withInvoiceNeeds,
} from "../../__tests__/invoice-workflow-fixture";
import {
  announced,
  approvalOf,
  approve,
  changeInvoice,
  createInvoice,
  createInvoiceWorld,
  outcomeOf,
  rejectionOf,
  resultOf,
  roundOf,
  rowsOf,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  inJobOf,
  inRequestOf,
  jobContextOf,
  statusOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import {
  applyTransition,
  auditTransition,
  restartWaiting,
  runSystemTransition,
  runTransition,
  startWorkflow,
} from "../../api";

const RECORDED = "submitted -> submitted";
const APPROVED = "submitted -> approved";

const onTransition = vi.fn(
  async (..._given: unknown[]): Promise<void> => undefined,
);

let world: InvoiceWorld;
let big: RequestRow;
let small: RequestRow;

beforeEach(async () => {
  probe.reset();
  announced.length = 0;
  world = await createInvoiceWorld();
  big = await createInvoice(world.anna, "12000");
  small = await createInvoice(world.anna, "500");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function approvalBy(actorUserId: string | null, ...approvalFor: string[]) {
  return {
    transition: "approve",
    fromStatus: "submitted",
    toStatus: "submitted",
    actorUserId,
    approvalFor,
  };
}

function changeBy(actorUserId: string, ...approvalFor: string[]) {
  return { ...approvalBy(actorUserId, ...approvalFor), toStatus: "approved" };
}

const DEPARTMENT_KEY = "invoices.approve-department";
const FINANCE_KEY = "invoices.approve-finance";

describe("an invoice that needs the head of department and finance", () => {
  it("records the first approval and changes nothing else", async () => {
    const workflow = withInvoiceApprove({ onTransition });
    const round = await roundOf(big, workflow);

    const change = await resultOf(
      world.head,
      await approvalOf(big, workflow),
      workflow,
    );

    const rows = await prisma.statusChange.findMany({
      where: { organizationId: world.orgA },
      omit: { createdAt: true },
    });
    expect(rows).toEqual([
      {
        id: expect.any(String),
        organizationId: world.orgA,
        workflow: "invoices.invoice",
        recordId: big.id,
        transition: "approve",
        fromStatus: "submitted",
        toStatus: "submitted",
        reason: null,
        source: "user",
        actorUserId: world.head.userId,
        serviceMode: false,
        impersonatedBy: null,
        approvalRound: round,
        approvalFor: ["invoices.approve-department"],
        keptValues: null,
        importedAuthor: null,
      },
    ]);
    expect(change).toEqual({
      workflow: "invoices.invoice",
      recordId: big.id,
      statusChangeId: rows[0]?.id,
      transition: "approve",
      from: "submitted",
      to: "submitted",
    });
    expect(await statusOf(big)).toBe("submitted");
    expect(await roundOf(big, workflow)).toBe(round);
    expect(announced).toEqual([]);
    expect(onTransition).not.toHaveBeenCalled();
    expect(probe.audits).toHaveLength(1);
    expect(probe.audits[0]).toMatchObject({
      organizationId: world.orgA,
      actorUserId: world.head.userId,
      action: "workflow.approval_recorded",
      entityType: "invoices.invoice",
      entityId: big.id,
    });
  });

  it("is approved by the second person, with one event and one call of the hook", async () => {
    const draft = await createInvoice(world.anna, "12000", "draft");
    await inRequestOf(world.anna, () =>
      prisma.$transaction((tx) =>
        startWorkflow(tx, invoiceWorkflow, world.anna, draft.id),
      ),
    );
    await resultOf(world.anna, {
      recordId: draft.id,
      transition: "submit",
      from: "draft",
    });
    announced.length = 0;
    probe.audits.length = 0;
    const workflow = withInvoiceApprove({ onTransition });

    expect(await approve(world.head, draft, workflow)).toBe(RECORDED);
    expect(await approve(world.fin, draft, workflow)).toBe(APPROVED);

    expect(await statusOf(draft)).toBe("approved");
    expect(await rowsOf(draft)).toEqual([
      {
        transition: null,
        fromStatus: null,
        toStatus: "draft",
        actorUserId: world.anna.userId,
        approvalFor: [],
      },
      {
        transition: "submit",
        fromStatus: "draft",
        toStatus: "submitted",
        actorUserId: world.anna.userId,
        approvalFor: [],
      },
      approvalBy(world.head.userId, DEPARTMENT_KEY),
      changeBy(world.fin.userId, FINANCE_KEY),
    ]);
    expect(announced).toMatchObject([
      { recordId: draft.id, from: "submitted", to: "approved" },
    ]);
    expect(onTransition).toHaveBeenCalledTimes(1);
    expect(onTransition.mock.calls[0]?.slice(0, 3)).toEqual([
      expect.anything(),
      expect.objectContaining({ from: "submitted", to: "approved" }),
      { organizationId: world.orgA, actorUserId: world.fin.userId },
    ]);
    expect(probe.audits).toMatchObject([
      { action: "workflow.approval_recorded", actorUserId: world.head.userId },
      {
        action: "workflow.status_changed",
        actorUserId: world.fin.userId,
        oldData: { status: "submitted" },
        newData: { status: "approved", transition: "approve" },
      },
    ]);
  });

  it("stores one round in both rows", async () => {
    const round = await roundOf(big);

    await approve(world.head, big);
    await approve(world.fin, big);

    expect(
      await prisma.statusChange.count({
        where: { organizationId: world.orgA, approvalRound: round },
      }),
    ).toBe(2);
  });

  it("is approved in the other order too", async () => {
    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await approve(world.head, big)).toBe(APPROVED);

    expect(await statusOf(big)).toBe("approved");
    expect(await rowsOf(big)).toEqual([
      approvalBy(world.fin.userId, FINANCE_KEY),
      changeBy(world.head.userId, DEPARTMENT_KEY),
    ]);
    expect(announced).toHaveLength(1);
  });

  it("does not count the approval of another invoice", async () => {
    const twin = await createInvoice(world.anna, "12000");

    expect(await approve(world.head, twin)).toBe(RECORDED);
    expect(await approve(world.fin, big)).toBe(RECORDED);

    expect(await statusOf(big)).toBe("submitted");
    expect(await statusOf(twin)).toBe("submitted");
  });

  it("asks needs about the record as it was before the change", async () => {
    const workflow = withInvoiceNeeds(({ status, createdAt }) =>
      status === "submitted" &&
      createdAt.toISOString() === "2027-03-01T10:00:00.000Z"
        ? [DECIDE, DECIDE]
        : [DECIDE],
    );

    expect(await approve(world.head, big, workflow)).toBe(RECORDED);
    expect(await approve(world.fin, big, workflow)).toBe(APPROVED);
  });

  it("keeps the reason of each approval", async () => {
    const workflow = withInvoiceApprove({ reason: "optional" });
    const input = await approvalOf(big, workflow);

    await resultOf(world.head, { ...input, reason: " Agreed " }, workflow);
    await resultOf(world.fin, { ...input, reason: "Budget ok" }, workflow);

    expect(
      await prisma.statusChange.findMany({
        where: { organizationId: world.orgA, recordId: big.id },
        select: { reason: true },
        orderBy: { reason: "asc" },
      }),
    ).toEqual([{ reason: "Agreed" }, { reason: "Budget ok" }]);
  });
});

describe("an invoice that needs one approval", () => {
  it("is approved at once by the head of department", async () => {
    expect(await approve(world.head, small)).toBe(APPROVED);

    expect(await statusOf(small)).toBe("approved");
    expect(await rowsOf(small)).toEqual([
      changeBy(world.head.userId, DEPARTMENT_KEY),
    ]);
    expect(announced).toHaveLength(1);
  });

  it("does not need finance", async () => {
    expect(await approve(world.fin, small)).toBe(
      "workflows.approval-not-needed",
    );

    expect(await statusOf(small)).toBe("submitted");
    expect(await rowsOf(small)).toEqual([]);
    expect(announced).toEqual([]);
  });

  it("is not approved a second time", async () => {
    const input = await approvalOf(small);
    await outcomeOf(world.head, input);

    expect(await outcomeOf(world.head, input)).toBe("workflows.status-changed");
    expect(await rowsOf(small)).toHaveLength(1);
    expect(announced).toHaveLength(1);
  });
});

describe("one person fills one place", () => {
  it("also when the person approves twice", async () => {
    await approve(world.head, big);

    expect(await approve(world.head, big)).toBe("workflows.already-approved");

    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toHaveLength(1);
    expect(announced).toEqual([]);
  });

  it("also when the person holds every needed permission", async () => {
    expect(await approve(world.ola, big)).toBe(RECORDED);
    expect(await approve(world.ola, big)).toBe("workflows.already-approved");

    expect(await statusOf(big)).toBe("submitted");
    const [row, ...others] = await rowsOf(big);
    expect(others).toEqual([]);
    expect(row?.approvalFor.toSorted()).toEqual([
      "invoices.approve-department",
      "invoices.approve-finance",
    ]);
  });

  it("also when the same permission is needed twice", async () => {
    const twoPeople = withInvoiceNeeds(() => [DECIDE, DECIDE]);

    expect(await approve(world.head, small, twoPeople)).toBe(RECORDED);
    expect(await approve(world.head, small, twoPeople)).toBe(
      "workflows.already-approved",
    );
    expect(await statusOf(small)).toBe("submitted");

    expect(await approve(world.head2, small, twoPeople)).toBe(APPROVED);
    expect(await statusOf(small)).toBe("approved");
  });

  it("and the place of a permission is taken once", async () => {
    await approve(world.head, big);

    expect(await approve(world.head2, big)).toBe(
      "workflows.approval-not-needed",
    );

    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toHaveLength(1);
  });

  it.each([
    ["head", DEPARTMENT_KEY],
    ["fin", FINANCE_KEY],
  ] as const)(
    "and the owner, who came first, leaves the place of %s free",
    async (person, permission) => {
      await approve(world.ola, big);

      expect(await approve(world[person], big)).toBe(APPROVED);

      expect(await rowsOf(big)).toEqual([
        expect.objectContaining({ actorUserId: world.ola.userId }),
        changeBy(world[person].userId, permission),
      ]);
    },
  );

  it("and a person without a needed permission fills none", async () => {
    const decider = { ...world.head, memberRole: "decider" };

    expect(await approve(decider, big)).toBe("workflows.approval-not-needed");
    expect(await rowsOf(big)).toEqual([]);
  });
});

describe("the author of an invoice", () => {
  it("is denied as a member", async () => {
    expect(await approve(world.anna, big)).toBe("core.denied");
    expect(await rowsOf(big)).toEqual([]);
  });

  it.each(["first", "last"])(
    "cannot give the %s approval with all permissions",
    async (place) => {
      const own = await createInvoice(world.ola, "12000");
      if (place === "last") {
        await approve(world.head, own);
      }
      const before = await rowsOf(own);

      expect(await approve(world.ola, own)).toBe("invoices.own-invoice");

      expect(await statusOf(own)).toBe("submitted");
      expect(await rowsOf(own)).toEqual(before);
    },
  );
});

describe("a support person who impersonates the approvers", () => {
  const workflow = withInvoiceApprove({ blockedWhenImpersonating: undefined });

  it("cannot fill the places of head and finance one after the other", async () => {
    for (const person of [world.head, world.fin]) {
      const impersonated = { ...person, impersonatedBy: world.support };
      expect(await approve(impersonated, big, workflow)).toBe(
        "core.impersonation-blocked",
      );
    }

    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toEqual([]);
    expect(announced).toEqual([]);
    expect(probe.audits).toEqual([]);
  });

  it("cannot give the only needed approval", async () => {
    const impersonated = { ...world.head, impersonatedBy: world.support };

    expect(await approve(impersonated, small, workflow)).toBe(
      "core.impersonation-blocked",
    );

    expect(await statusOf(small)).toBe("submitted");
    expect(await rowsOf(small)).toEqual([]);
  });

  it("can still reject, when the transition does not block it", async () => {
    const impersonated = { ...world.head, impersonatedBy: world.support };

    expect(await outcomeOf(impersonated, rejectionOf(big), workflow)).toBe(
      "submitted -> rejected",
    );
    expect(await statusOf(big)).toBe("rejected");
  });
});

describe("the approvals of the current round", () => {
  it("start again after the invoice was withdrawn and submitted", async () => {
    const oldRound = await approvalOf(big);
    await approve(world.head, big);
    await resultOf(world.anna, {
      recordId: big.id,
      transition: "withdraw",
      from: "submitted",
    });
    await resultOf(world.anna, {
      recordId: big.id,
      transition: "submit",
      from: "draft",
    });
    announced.length = 0;

    expect(await outcomeOf(world.fin, oldRound)).toBe(
      "workflows.record-changed",
    );
    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
    expect(await approve(world.head, big)).toBe(APPROVED);
    expect(await statusOf(big)).toBe("approved");
    expect(announced).toHaveLength(1);
  });

  it("start again after restartWaiting", async () => {
    const oldRound = await approvalOf(big);
    await approve(world.head, big);
    await inRequestOf(world.anna, () =>
      prisma.$transaction((tx) =>
        restartWaiting(tx, invoiceWorkflow, world.anna, {
          recordId: big.id,
          from: "submitted",
        }),
      ),
    );

    expect(await outcomeOf(world.fin, oldRound)).toBe(
      "workflows.record-changed",
    );
    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
  });

  it.each([
    ["the amount", { role: "13000" }],
    ["the supplier", { email: "other@example.com" }],
  ])("start again after a change of %s", async (_what, change) => {
    await approve(world.head, big);
    await changeInvoice(big, change);

    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
    expect(await approve(world.head, big)).toBe(APPROVED);
    expect(await statusOf(big)).toBe("approved");
  });

  it("start again when an approver becomes the author, if covers has the author", async () => {
    const workflow = withInvoiceApprove({
      approvals: {
        needs: () => [DEPARTMENT, FINANCE],
        covers: ["role", "email", "inviterId"],
      },
    });
    await approve(world.head, big, workflow);
    await changeInvoice(big, { inviterId: world.head.userId });

    expect(await approve(world.fin, big, workflow)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
    expect(await approve(world.head, big, workflow)).toBe(
      "invoices.own-invoice",
    );
    expect(await approve(world.head2, big, workflow)).toBe(APPROVED);
  });

  it("count again when the old amount is back", async () => {
    await approve(world.head, big);
    await changeInvoice(big, { role: "13000" });
    await changeInvoice(big, { role: "12000" });

    expect(await approve(world.fin, big)).toBe(APPROVED);
  });

  it("stay after a change of a field that is not covered", async () => {
    await approve(world.head, big);
    await changeInvoice(big, {
      expiresAt: new Date("2027-06-01T00:00:00.000Z"),
    });

    expect(await approve(world.fin, big)).toBe(APPROVED);
  });

  it("start again when a new release needs other permissions", async () => {
    await approve(world.head, big);
    const changed = withInvoiceNeeds(() => [DEPARTMENT, DECIDE]);

    expect(await approve(world.fin, big, changed)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
  });

  it("do not include a row of another record, workflow or organization with the same round", async () => {
    const approvalRound = await roundOf(big);
    const twin = await createInvoice(world.anna, "12000");
    const foreign = await createInvoice(world.neighbour, "12000");
    const forged = {
      organizationId: world.orgA,
      workflow: "invoices.invoice",
      recordId: big.id,
      transition: "approve",
      fromStatus: "submitted",
      toStatus: "submitted",
      approvalRound,
      approvalFor: [DEPARTMENT_KEY],
    };
    await prisma.statusChange.createMany({
      data: [
        { ...forged, recordId: twin.id, actorUserId: world.head.userId },
        {
          ...forged,
          workflow: "invoices.other",
          actorUserId: world.head2.userId,
        },
        {
          ...forged,
          organizationId: foreign.organizationId,
          actorUserId: world.neighbour.userId,
        },
      ],
    });

    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
  });
});

describe("the round that the person saw", () => {
  it("is refused when the amount is another one now", async () => {
    const seen = await approvalOf(big);
    await approve(world.head, big);
    await changeInvoice(big, { role: "90000" });

    expect(await outcomeOf(world.fin, seen)).toBe("workflows.record-changed");

    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toHaveLength(1);
    expect(announced).toEqual([]);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["made up", "0".repeat(64)],
  ])("is refused when it is %s, also for one approval", async (_how, round) => {
    const forBig = { ...(await approvalOf(big)), round };
    const forSmall = { ...(await approvalOf(small)), round };

    expect(await outcomeOf(world.head, forBig)).toBe(
      "workflows.record-changed",
    );
    expect(await outcomeOf(world.head, forSmall)).toBe(
      "workflows.record-changed",
    );

    expect(await rowsOf(big)).toEqual([]);
    expect(await rowsOf(small)).toEqual([]);
    expect(await statusOf(small)).toBe("submitted");
  });

  it("is refused when it belongs to another invoice with the same content", async () => {
    const twin = await createInvoice(world.anna, "12000");
    const round = await roundOf(twin);

    expect(
      await outcomeOf(world.head, { ...(await approvalOf(big)), round }),
    ).toBe("workflows.record-changed");
    expect(await rowsOf(big)).toEqual([]);
  });
});

describe("a rejection", () => {
  it.each(["head", "fin"] as const)(
    "of %s changes the status at once and keeps the approval in the history",
    async (person) => {
      await approve(world.head, big);

      expect(await outcomeOf(world[person], rejectionOf(big))).toBe(
        "submitted -> rejected",
      );

      expect(await statusOf(big)).toBe("rejected");
      expect(await rowsOf(big)).toEqual([
        approvalBy(world.head.userId, DEPARTMENT_KEY),
        {
          transition: "reject",
          fromStatus: "submitted",
          toStatus: "rejected",
          actorUserId: world[person].userId,
          approvalFor: [],
        },
      ]);
    },
  );

  it("ends the approvals, and a new submission starts from zero", async () => {
    await approve(world.head, big);
    const input = await approvalOf(big);
    await resultOf(world.fin, rejectionOf(big));

    expect(await outcomeOf(world.fin, input)).toBe("workflows.status-changed");

    await resultOf(world.anna, {
      recordId: big.id,
      transition: "submit",
      from: "rejected",
    });
    expect(await approve(world.fin, big)).toBe(RECORDED);
    expect(await statusOf(big)).toBe("submitted");
  });
});

describe("an approval that must not happen", () => {
  it("throws when needs returns an empty list, and changes nothing", async () => {
    const nobody = withInvoiceNeeds(() => []);
    const { round } = await approvalOf(big);

    expect(
      await outcomeOf(
        world.ola,
        {
          recordId: big.id,
          transition: "approve",
          from: "submitted",
          round: await roundOf(big, nobody).catch(() => round),
        },
        nobody,
      ),
    ).toBe(
      "Error: workflow invoices.invoice: approve needs at least one approval",
    );

    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toEqual([]);
    expect(announced).toEqual([]);
  });

  it("throws the error of needs, and changes nothing", async () => {
    const broken = withInvoiceNeeds(() => {
      throw new Error("the rule is broken");
    });
    const input = await approvalOf(big);

    expect(await outcomeOf(world.ola, input, broken)).toBe(
      "Error: the rule is broken",
    );

    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toEqual([]);
    expect(announced).toEqual([]);
  });

  it.each(["nobody", "ola"] as const)(
    "is refused in a job started by %s, also for one approval",
    async (person) => {
      const actorUserId = person === "ola" ? world.ola.userId : null;
      const ctx = jobContextOf(world.orgA, { actorUserId });
      const announce = vi.fn(async () => ({ afterCommit: async () => {} }));

      for (const invoice of [big, small]) {
        const input = await approvalOf(invoice);
        await expect(
          inJobOf(ctx, () =>
            runSystemTransition(invoiceWorkflow, ctx, input, announce),
          ),
        ).rejects.toMatchObject({
          name: "DomainError",
          code: "workflows.transition-not-allowed",
        });
        expect(await statusOf(invoice)).toBe("submitted");
        expect(await rowsOf(invoice)).toEqual([]);
      }
      expect(announce).not.toHaveBeenCalled();
    },
  );

  it("does not find an invoice of another organization", async () => {
    const foreign = await createInvoice(world.neighbour, "500");
    const input = await approvalOf(foreign);

    expect(await outcomeOf(world.ola, input)).toBe(
      "workflows.record-not-found",
    );

    expect(await statusOf(foreign)).toBe("submitted");
    expect(
      await prisma.statusChange.count({
        where: { organizationId: world.orgA },
      }),
    ).toBe(0);
    expect(await rowsOf(foreign)).toEqual([]);
  });
});

describe("the last approval in one transaction", () => {
  async function lastApproval(
    workflow: typeof invoiceWorkflow,
    announce: () => Promise<void>,
  ) {
    const input = await approvalOf(big, workflow);
    return inRequestOf(world.fin, () =>
      runTransition(workflow, world.fin, input, announce),
    );
  }

  async function expectOnlyTheFirstApproval() {
    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toEqual([
      approvalBy(world.head.userId, DEPARTMENT_KEY),
    ]);
    expect(probe.audits).toMatchObject([
      { action: "workflow.approval_recorded" },
    ]);
  }

  it("leaves nothing when the event callback throws", async () => {
    await approve(world.head, big);

    await expect(
      lastApproval(invoiceWorkflow, async () => {
        throw new Error("the event was not stored");
      }),
    ).rejects.toThrow("the event was not stored");

    await expectOnlyTheFirstApproval();
    expect(await approve(world.fin, big)).toBe(APPROVED);
  });

  it("leaves nothing when onTransition throws", async () => {
    const failing = withInvoiceApprove({
      onTransition: async () => {
        throw new Error("the payment was not planned");
      },
    });
    const announce = vi.fn(async () => undefined);
    await approve(world.head, big);

    await expect(lastApproval(failing, announce)).rejects.toThrow(
      "the payment was not planned",
    );

    await expectOnlyTheFirstApproval();
    expect(announce).not.toHaveBeenCalled();
  });

  it("does not run the event callback for the first approval, also a broken one", async () => {
    await expect(
      lastApproval(invoiceWorkflow, async () => {
        throw new Error("the event was not stored");
      }),
    ).resolves.toMatchObject({
      success: true,
      data: { from: "submitted", to: "submitted" },
    });
  });
});

describe("the parts that a project uses in its own transaction", () => {
  it("undo an approval with the transaction, and audit it by its kind", async () => {
    const input = await approvalOf(big);
    await inRequestOf(world.head, async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          await applyTransition(tx, invoiceWorkflow, world.head, input);
          throw new Error("the comment was not saved");
        }),
      ).rejects.toThrow("the comment was not saved");
    });
    expect(await rowsOf(big)).toEqual([]);

    await inRequestOf(world.head, async () => {
      const change = await prisma.$transaction((tx) =>
        applyTransition(tx, invoiceWorkflow, world.head, input),
      );
      expect(change).toMatchObject({ from: "submitted", to: "submitted" });
      await auditTransition(invoiceWorkflow, world.head, change);
    });
    expect(probe.audits).toMatchObject([
      { action: "workflow.approval_recorded", entityId: big.id },
    ]);
  });
});
