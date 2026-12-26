import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  historyOf,
  inRequestOf,
  statusOf,
  withApprove,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { runTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";

let world: World;
let anna: OrgContext;
let draft: RequestRow;
let foreign: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  anna = contextOf(world.anna, world.orgA);
  draft = await createRequest(world.orgA, world.basia, "draft");
  foreign = await createRequest(world.orgB, world.celina, "draft");
});

afterAll(async () => {
  await prisma.$disconnect();
});

type Announce = Parameters<typeof runTransition>[3];

const submit = (record: RequestRow = draft): TransitionInput => ({
  recordId: record.id,
  transition: "submit",
  from: "draft",
});

function run(
  input: TransitionInput,
  {
    announce = async () => undefined,
    context = anna,
    workflow = requestWorkflow,
  }: {
    announce?: Announce;
    context?: OrgContext;
    workflow?: typeof requestWorkflow;
  } = {},
) {
  return inRequestOf(context, () =>
    runTransition(workflow, context, input, announce),
  );
}

describe("runTransition", () => {
  it("answers with the change that it announced", async () => {
    const announced: unknown[] = [];

    const result = await run(submit(), {
      announce: async (_tx, change) => {
        announced.push(change);
      },
    });

    const [row] = await historyOf(world.orgA);
    const change = {
      workflow: "requests.request",
      recordId: draft.id,
      statusChangeId: row?.id,
      transition: "submit",
      from: "draft",
      to: "submitted",
    };
    expect(row).toMatchObject({ fromStatus: "draft", toStatus: "submitted" });
    expect(result).toEqual({ success: true, data: change });
    expect(announced).toEqual([change]);
    expect(await statusOf(draft)).toBe("submitted");
    expect(await statusOf(foreign)).toBe("draft");
  });

  it("announces inside the transaction and calls afterCommit after it", async () => {
    const seen: [string, string | undefined][] = [];

    await run(submit(), {
      announce: async (tx) => {
        const inside = await tx.invitation.findFirst({
          where: { id: draft.id, organizationId: world.orgA },
        });
        seen.push(
          ["inside the transaction", inside?.status],
          ["outside, before the commit", await statusOf(draft)],
        );
        return {
          afterCommit: async () => {
            seen.push(["afterCommit", await statusOf(draft)]);
          },
        };
      },
    });

    expect(seen).toEqual([
      ["inside the transaction", "submitted"],
      ["outside, before the commit", "draft"],
      ["afterCommit", "submitted"],
    ]);
  });

  it("rolls back and writes no audit row when the announcement fails", async () => {
    await expect(
      run(submit(), {
        announce: async () => {
          throw new Error("the queue is down");
        },
      }),
    ).rejects.toThrow("the queue is down");

    expect(await statusOf(draft)).toBe("draft");
    expect(await historyOf(world.orgA)).toEqual([]);
    expect(probe.audits).toEqual([]);
  });

  it("refuses the same transition the second time", async () => {
    await run(submit());

    await expect(run(submit())).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.status-changed",
    });

    expect(await historyOf(world.orgA)).toHaveLength(1);
    expect(probe.audits).toHaveLength(1);
  });

  it("does not announce a refused transition or a record of another organization", async () => {
    const announce = vi.fn(async () => undefined);
    const own = await createRequest(world.orgA, world.anna, "submitted");

    await expect(
      run(
        { recordId: own.id, transition: "approve", from: "submitted" },
        { announce },
      ),
    ).rejects.toMatchObject({ code: "requests.own-request" });
    await expect(run(submit(foreign), { announce })).rejects.toMatchObject({
      code: "workflows.record-not-found",
    });

    expect(announce).not.toHaveBeenCalled();
    expect(probe.audits).toEqual([]);
    expect(await statusOf(own)).toBe("submitted");
    expect(await statusOf(foreign)).toBe("draft");
  });

  it("does not announce when onTransition throws", async () => {
    const announce = vi.fn(async () => undefined);
    const submitted = await createRequest(world.orgA, world.basia, "submitted");

    await expect(
      run(
        { recordId: submitted.id, transition: "approve", from: "submitted" },
        {
          announce,
          workflow: withApprove({
            onTransition: async () => {
              throw new Error("the budget is used up");
            },
          }),
        },
      ),
    ).rejects.toThrow("the budget is used up");

    expect(announce).not.toHaveBeenCalled();
    expect(probe.audits).toEqual([]);
    expect(await statusOf(submitted)).toBe("submitted");
    expect(await historyOf(world.orgA)).toEqual([]);
  });
});

describe("the audit row of a transition", () => {
  it("names the record and both statuses", async () => {
    await run(submit());

    expect(probe.audits).toEqual([
      {
        organizationId: world.orgA,
        actorUserId: world.anna,
        serviceMode: false,
        impersonatedBy: null,
        action: "workflow.status_changed",
        entityType: "requests.request",
        entityId: draft.id,
        oldData: { status: "draft" },
        newData: { status: "submitted", transition: "submit" },
      },
    ]);
  });

  it("is written after the commit", async () => {
    const seen: string[] = [];
    probe.onAudit = async () => {
      seen.push(await statusOf(draft));
    };

    await run(submit());

    expect(seen).toEqual(["submitted"]);
  });

  it("names the support person and the service mode, and not the reason", async () => {
    await run(
      {
        recordId: draft.id,
        transition: "cancel",
        from: "draft",
        reason: "Duplicate",
      },
      {
        context: contextOf(world.anna, world.orgA, {
          serviceMode: true,
          impersonatedBy: world.support,
        }),
      },
    );

    expect(probe.audits).toEqual([
      {
        organizationId: world.orgA,
        actorUserId: world.anna,
        serviceMode: true,
        impersonatedBy: world.support,
        action: "workflow.status_changed",
        entityType: "requests.request",
        entityId: draft.id,
        oldData: { status: "draft" },
        newData: { status: "cancelled", transition: "cancel" },
      },
    ]);
  });
});
