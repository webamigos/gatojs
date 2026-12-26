import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});

import { emitEvent } from "@/shared/lib/events";
import type {
  EventName,
  EventPayload,
  OrganizationEventOrigin,
  OriginOf,
} from "@/shared/lib/events/define-events";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  createRequest,
  createWorld,
  historyOf,
  inJobOf,
  jobContextOf,
  statusOf,
  withApprove,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { runSystemTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";

let world: World;
let submitted: RequestRow;
let foreign: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  submitted = await createRequest(world.orgA, world.basia, "submitted");
  foreign = await createRequest(world.orgB, world.celina, "submitted");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function approve(record: RequestRow = submitted): TransitionInput {
  return { recordId: record.id, transition: "approve", from: "submitted" };
}

function run(
  input: TransitionInput,
  ctx: OrganizationJobContext,
  workflow = requestWorkflow,
) {
  const origin: OrganizationEventOrigin = {
    organizationId: ctx.organizationId,
    actorUserId: ctx.actorUserId,
    serviceMode: ctx.serviceMode,
  };
  return inJobOf(ctx, () =>
    runSystemTransition(workflow, ctx, input, (tx, change) =>
      emitEvent(
        origin as OriginOf<EventName>,
        "requests.request-transitioned" as EventName,
        change as unknown as EventPayload<EventName>,
        { tx },
      ),
    ),
  );
}

describe("runSystemTransition", () => {
  it("approves for a job that a member started, without a permission", async () => {
    const ctx = jobContextOf(world.orgA, { actorUserId: world.basia });

    const result = await run(approve(), ctx);

    const history = await historyOf(world.orgA);
    expect(history).toEqual([
      {
        id: expect.any(String),
        workflow: "requests.request",
        recordId: submitted.id,
        transition: "approve",
        fromStatus: "submitted",
        toStatus: "approved",
        reason: null,
        source: "system",
        actorUserId: world.basia,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    const change = {
      workflow: "requests.request",
      recordId: submitted.id,
      statusChangeId: history[0]?.id,
      transition: "approve",
      from: "submitted",
      to: "approved",
    };
    expect(result).toEqual({ success: true, data: change });
    expect(probe.events).toMatchObject([
      { organizationId: world.orgA, payload: change },
    ]);
    expect(await statusOf(submitted)).toBe("approved");
    expect(await statusOf(foreign)).toBe("submitted");
  });

  it("writes one audit row in the channel SYSTEM", async () => {
    await run(
      approve(),
      jobContextOf(world.orgA, {
        actorUserId: world.basia,
        serviceMode: true,
      }),
    );

    expect(probe.audits).toHaveLength(1);
    expect(probe.audits[0]).toMatchObject({
      organizationId: world.orgA,
      actorUserId: world.basia,
      serviceMode: true,
      channel: "SYSTEM",
      action: "workflow.status_changed",
      entityType: "requests.request",
      entityId: submitted.id,
      oldData: { status: "submitted" },
      newData: { status: "approved", transition: "approve" },
    });
  });

  it("writes the audit row and delivers the event after the commit", async () => {
    const seen: string[] = [];
    probe.onAudit = async () => {
      seen.push(await statusOf(submitted));
    };
    probe.onEvent = probe.onAudit;

    await run(approve(), jobContextOf(world.orgA));

    expect(seen).toEqual(["approved", "approved"]);
  });

  it("stores no actor for a job that nobody started, and the service mode of the job", async () => {
    await run(approve(), jobContextOf(world.orgA, { serviceMode: true }));

    expect(await historyOf(world.orgA)).toMatchObject([
      { source: "system", actorUserId: null, serviceMode: true },
    ]);
  });

  it("asks refuse with nobody as the person", async () => {
    const refuse = vi.fn((): string | null => "requests.not-by-a-job");

    await expect(
      run(
        approve(),
        jobContextOf(world.orgA, { actorUserId: world.basia }),
        withApprove({ refuse }),
      ),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "requests.not-by-a-job",
    });

    expect(refuse.mock.calls).toEqual([
      [
        expect.objectContaining({ id: submitted.id, status: "submitted" }),
        { userId: null },
      ],
    ]);
    expect(await statusOf(submitted)).toBe("submitted");
    expect(await historyOf(world.orgA)).toEqual([]);
    expect(probe.audits).toEqual([]);
    expect(probe.events).toEqual([]);
  });

  it("does not find a record of another organization", async () => {
    await expect(
      run(approve(foreign), jobContextOf(world.orgA)),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });

    expect(await statusOf(foreign)).toBe("submitted");
    expect(await historyOf(world.orgB)).toEqual([]);
    expect(probe.audits).toEqual([]);
  });

  it("rolls back when the job of a queued subscriber cannot be enqueued", async () => {
    probe.queueIsDown = true;

    await expect(run(approve(), jobContextOf(world.orgA))).rejects.toThrow(
      "the queue is down",
    );

    expect(await statusOf(submitted)).toBe("submitted");
    expect(await historyOf(world.orgA)).toEqual([]);
    expect(probe.audits).toEqual([]);
    expect(probe.events).toEqual([]);
  });
});
