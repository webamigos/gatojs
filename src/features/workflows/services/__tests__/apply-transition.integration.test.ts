import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  historyOf,
  inJobOf,
  inRequestOf,
  jobContextOf,
  statusOf,
  withApprove,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";
import type { Workflow } from "../../define-workflow";

const MISSING_ID = "01a27925-0900-7000-8000-00000000dead";

let world: World;
let anna: OrgContext;
let submitted: RequestRow;
let neighbour: RequestRow;
let foreign: RequestRow;

beforeEach(async () => {
  world = await createWorld();
  anna = contextOf(world.anna, world.orgA);
  submitted = await createRequest(world.orgA, world.basia, "submitted");
  neighbour = await createRequest(world.orgA, world.basia, "submitted");
  foreign = await createRequest(world.orgB, world.celina, "submitted");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function apply(
  input: TransitionInput,
  {
    workflow = requestWorkflow,
    context = anna,
  }: { workflow?: Workflow; context?: OrgContext } = {},
) {
  return inRequestOf(context, () =>
    prisma.$transaction((tx) => applyTransition(tx, workflow, context, input)),
  );
}

function approve(record: { id: string } = submitted): TransitionInput {
  return { recordId: record.id, transition: "approve", from: "submitted" };
}

async function expectNothingChanged() {
  expect(await statusOf(submitted)).toBe("submitted");
  expect(await statusOf(neighbour)).toBe("submitted");
  expect(await statusOf(foreign)).toBe("submitted");
  expect(await historyOf(world.orgA)).toEqual([]);
  expect(await historyOf(world.orgB)).toEqual([]);
}

describe("applyTransition", () => {
  it("changes only this record, writes one row and returns the change", async () => {
    const change = await apply(approve());

    const history = await historyOf(world.orgA);
    expect(history).toEqual([
      {
        id: expect.any(String),
        workflow: "requests.sample",
        recordId: submitted.id,
        transition: "approve",
        fromStatus: "submitted",
        toStatus: "approved",
        reason: null,
        source: "user",
        actorUserId: world.anna,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    expect(change).toEqual({
      workflow: "requests.sample",
      recordId: submitted.id,
      statusChangeId: history[0]?.id,
      transition: "approve",
      from: "submitted",
      to: "approved",
    });
    expect(await statusOf(submitted)).toBe("approved");
    expect(await statusOf(neighbour)).toBe("submitted");
    expect(await statusOf(foreign)).toBe("submitted");
    expect(await historyOf(world.orgB)).toEqual([]);
  });

  it("stores the reason in the history and leaves it out of the change", async () => {
    const change = await apply({
      recordId: submitted.id,
      transition: "cancel",
      from: "submitted",
      reason: "Duplicate",
    });

    expect(await historyOf(world.orgA)).toMatchObject([
      { toStatus: "cancelled", reason: "Duplicate" },
    ]);
    expect(change).toEqual({
      workflow: "requests.sample",
      recordId: submitted.id,
      statusChangeId: expect.any(String),
      transition: "cancel",
      from: "submitted",
      to: "cancelled",
    });
  });

  it.each([
    ["Looks good", "Looks good"],
    ["", null],
    [undefined, null],
    ["\u200b\u2060", null],
    [" \u200b ", null],
    ["Dupli\u200bcate", "Dupli\u200bcate"],
    ["\u200bDuplicate\u2060", "\u200bDuplicate\u2060"],
  ])("stores the optional reason %j as %j", async (reason, stored) => {
    await apply(
      { ...approve(), reason },
      { workflow: withApprove({ reason: "optional" }) },
    );

    expect(await historyOf(world.orgA)).toMatchObject([
      { toStatus: "approved", reason: stored },
    ]);
  });

  it.each(["\u200b\u2060", "\u200b", " \u200b ", "\u00ad"])(
    "refuses the invisible %j as a required reason and changes nothing",
    async (reason) => {
      await expect(
        apply(
          { ...approve(), reason },
          { workflow: withApprove({ reason: "required" }) },
        ),
      ).rejects.toMatchObject({ code: "workflows.reason-required" });
      await expectNothingChanged();
    },
  );

  it("drops a reason that the transition does not declare", async () => {
    expect(await apply({ ...approve(), reason: "Duplicate" })).toMatchObject({
      to: "approved",
    });

    expect(await historyOf(world.orgA)).toMatchObject([
      { transition: "approve", toStatus: "approved", reason: null },
    ]);
    expect(await statusOf(submitted)).toBe("approved");
  });

  it("stores the service mode and the person behind an impersonated session", async () => {
    await apply(approve(), {
      context: contextOf(world.anna, world.orgA, {
        serviceMode: true,
        impersonatedBy: world.support,
      }),
    });

    expect(await historyOf(world.orgA)).toMatchObject([
      {
        source: "user",
        actorUserId: world.anna,
        serviceMode: true,
        impersonatedBy: world.support,
      },
    ]);
  });
});

describe("applyTransition with the context of a job", () => {
  function applyAsJob() {
    const ctx = jobContextOf(world.orgA, { actorUserId: world.basia });
    return prisma.$transaction((tx) =>
      applyTransition(tx, requestWorkflow, ctx, approve()),
    );
  }

  it("works inside a job", async () => {
    const change = await inJobOf({ organizationId: world.orgA }, applyAsJob);

    const history = await historyOf(world.orgA);
    expect(history).toMatchObject([
      { source: "system", actorUserId: world.basia, toStatus: "approved" },
    ]);
    expect(change).toStrictEqual({
      workflow: "requests.sample",
      recordId: submitted.id,
      statusChangeId: history[0]?.id,
      transition: "approve",
      from: "submitted",
      to: "approved",
    });
  });

  it.each([
    ["in a request", (fn: () => Promise<unknown>) => inRequestOf(anna, fn)],
    [
      "in the organization of a job, but not in the job",
      (fn: () => Promise<unknown>) => runInOrganizationScope(world.orgA, fn),
    ],
    ["in no scope", (fn: () => Promise<unknown>) => fn()],
  ])("is refused %s and changes nothing", async (_where, runIn) => {
    await expect(runIn(applyAsJob)).rejects.toThrow(
      /applyTransition.*only inside a job/,
    );
    await expectNothingChanged();
  });
});

describe("applyTransition on a record that is not as the caller thinks", () => {
  it("refuses a status that changed, also when the new one allows the transition", async () => {
    const approved = await createRequest(world.orgA, world.basia, "approved");

    await expect(
      apply({
        recordId: approved.id,
        transition: "cancel",
        from: "submitted",
        reason: "Duplicate",
      }),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.status-changed",
    });

    expect(await statusOf(approved)).toBe("approved");
    await expectNothingChanged();
  });

  it.each([
    ["in the expected status", "submitted"],
    ["in another status", "draft"],
  ])(
    "does not find a record of another organization %s",
    async (_status, from) => {
      const input = {
        recordId: foreign.id,
        transition: "cancel",
        from,
        reason: "Duplicate",
      };

      await expect(apply(input)).rejects.toMatchObject({
        name: "DomainError",
        code: "workflows.record-not-found",
      });
      await expectNothingChanged();
    },
  );

  it("does not find an id that does not exist", async () => {
    await expect(apply(approve({ id: MISSING_ID }))).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });
    await expectNothingChanged();
  });
});

describe("refuse", () => {
  it("rolls back the transition with its own code", async () => {
    const own = await createRequest(world.orgA, world.anna, "submitted");

    await expect(apply(approve(own))).rejects.toMatchObject({
      name: "DomainError",
      message: "requests.own-request",
      code: "requests.own-request",
    });

    expect(await statusOf(own)).toBe("submitted");
    await expectNothingChanged();
  });

  it("gets the whole record as it was and the person who acts", async () => {
    const before = await prisma.invitation.findUniqueOrThrow({
      where: { id: submitted.id },
    });
    const refuse = vi.fn(() => null);

    await apply(approve(), { workflow: withApprove({ refuse }) });

    expect(before.status).toBe("submitted");
    expect(refuse.mock.calls).toEqual([[before, { userId: world.anna }]]);
  });

  it("is not asked about a record that was not updated", async () => {
    const refuse = vi.fn(() => "requests.own-request");
    const workflow = withApprove({ refuse });

    await expect(apply(approve(foreign), { workflow })).rejects.toMatchObject({
      code: "workflows.record-not-found",
    });
    expect(refuse).not.toHaveBeenCalled();
  });
});

describe("onTransition", () => {
  it("writes in the transaction of the change and sees its history row", async () => {
    const seen: unknown[] = [];
    const change = await apply(approve(), {
      workflow: withApprove({
        onTransition: async (tx, given) => {
          const { organizationId } = submitted;
          seen.push(
            given,
            await tx.statusChange.count({
              where: { id: given.statusChangeId, organizationId },
            }),
            await statusOf(submitted),
          );
          await tx.invitation.updateMany({
            where: { id: neighbour.id, organizationId },
            data: { email: "changed@example.com" },
          });
        },
      }),
    });

    expect(seen).toEqual([change, 1, "submitted"]);
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: neighbour.id },
        select: { email: true },
      }),
    ).toEqual({ email: "changed@example.com" });
  });

  it("gets the organization and the person who made the change", async () => {
    const actors: unknown[] = [];

    await apply(approve(), {
      workflow: withApprove({
        onTransition: async (_tx, _change, actor) => {
          actors.push(actor);
        },
      }),
      context: contextOf(world.anna, world.orgA, {
        impersonatedBy: world.support,
      }),
    });

    expect(actors).toEqual([
      { organizationId: world.orgA, actorUserId: world.anna },
    ]);
  });

  it("undoes the status, the history and its own write when it throws", async () => {
    const workflow = withApprove({
      onTransition: async (tx) => {
        await tx.invitation.updateMany({
          where: { id: neighbour.id, organizationId: world.orgA },
          data: { status: "approved" },
        });
        throw new Error("the budget is used up");
      },
    });

    await expect(apply(approve(), { workflow })).rejects.toThrow(
      "the budget is used up",
    );
    await expectNothingChanged();
  });

  it("does not run after a refusal", async () => {
    const onTransition = vi.fn(async () => undefined);
    const workflow = withApprove({
      refuse: () => "requests.own-request",
      onTransition,
    });

    await expect(apply(approve(), { workflow })).rejects.toMatchObject({
      code: "requests.own-request",
    });
    expect(onTransition).not.toHaveBeenCalled();
  });
});
