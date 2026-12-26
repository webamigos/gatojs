import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      approver: {
        base: "member",
        label: { en: "Approver", pl: "Akceptujący" },
        permissions: ["organizations.manage-settings"],
      },
    },
  },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { modules } =
    await importOriginal<typeof import("@/modules.data.generated")>();
  const { requestsModule } =
    await import("../../__tests__/requests-module-fixture");
  const others = modules.filter(({ key }) => key !== requestsModule.key);
  return { modules: [...others, requestsModule] };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import { prisma } from "@/shared/lib/prisma";
import { captureLogs } from "@/test/logs";
import {
  signIn,
  transitionRequestCommand,
} from "../../__tests__/requests-command-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  createRequest,
  createWorld,
  historyOf,
  statusOf,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";

let world: World;
let draft: RequestRow;
let submitted: RequestRow;
let foreign: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  draft = await createRequest(world.orgA, world.basia, "draft");
  submitted = await createRequest(world.orgA, world.basia, "submitted");
  foreign = await createRequest(world.orgB, world.celina, "submitted");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function submit(record = draft) {
  return { recordId: record.id, transition: "submit", from: "draft" };
}

function approve(record = submitted) {
  return { recordId: record.id, transition: "approve", from: "submitted" };
}

async function expectNothingHappened() {
  expect(await statusOf(draft)).toBe("draft");
  expect(await statusOf(submitted)).toBe("submitted");
  expect(await statusOf(foreign)).toBe("submitted");
  expect(await historyOf(world.orgA)).toEqual([]);
  expect(await historyOf(world.orgB)).toEqual([]);
  expect(probe.events).toEqual([]);
  expect(probe.jobs).toEqual([]);
  expect(probe.audits).toEqual([]);
}

describe("a project command that runs a transition", () => {
  it("lets ANNA submit the draft of BASIA with one history row and one event", async () => {
    signIn(world.anna, world);

    const result = await transitionRequestCommand(submit());

    const history = await historyOf(world.orgA);
    expect(history).toEqual([
      {
        id: expect.any(String),
        workflow: "requests.request",
        recordId: draft.id,
        transition: "submit",
        fromStatus: "draft",
        toStatus: "submitted",
        reason: null,
        source: "user",
        actorUserId: world.anna,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    const change = {
      workflow: "requests.request",
      recordId: draft.id,
      statusChangeId: history[0]?.id,
      transition: "submit",
      from: "draft",
      to: "submitted",
    };
    expect(result).toEqual({ success: true, data: change });
    expect(probe.events).toEqual([
      expect.objectContaining({
        name: "requests.request-transitioned",
        organizationId: world.orgA,
        actorUserId: world.anna,
        serviceMode: false,
        impersonatedBy: null,
        payload: change,
      }),
    ]);
    expect(probe.jobs).toMatchObject([
      {
        job: "requests.notify",
        organizationId: world.orgA,
        envelope: { payload: { recordId: draft.id } },
      },
    ]);
    expect(probe.audits).toHaveLength(1);
    expect(await statusOf(draft)).toBe("submitted");
  });

  it("delivers the event to a normal subscriber after the commit", async () => {
    signIn(world.anna, world);
    const seen: string[] = [];
    probe.onEvent = async () => {
      seen.push(await statusOf(draft));
    };

    await transitionRequestCommand(submit());

    expect(seen).toEqual(["submitted"]);
  });

  it("keeps the reason out of the event", async () => {
    signIn(world.anna, world);

    await transitionRequestCommand({
      recordId: draft.id,
      transition: "cancel",
      from: "draft",
      reason: "  Duplicate ",
    });

    const [row] = await historyOf(world.orgA);
    expect(row?.reason).toBe("Duplicate");
    expect(probe.events.map(({ payload }) => payload)).toEqual([
      {
        workflow: "requests.request",
        recordId: draft.id,
        statusChangeId: row?.id,
        transition: "cancel",
        from: "draft",
        to: "cancelled",
      },
    ]);
  });

  it("denies the approval to BASIA, who is a member", async () => {
    signIn(world.basia, world);

    expect(await transitionRequestCommand(approve())).toMatchObject({
      success: false,
      code: "core.denied",
    });
    await expectNothingHappened();
  });

  it("lets a member with a project role that has the permission approve", async () => {
    await prisma.member.updateMany({
      where: { organizationId: world.orgA, userId: world.basia },
      data: { role: "approver" },
    });
    signIn(world.basia, world);
    const byAnna = await createRequest(world.orgA, world.anna, "submitted");

    expect(await transitionRequestCommand(approve(byAnna))).toMatchObject({
      success: true,
      data: { to: "approved" },
    });
    expect(await statusOf(byAnna)).toBe("approved");
  });

  it("lets BASIA use a transition with the permission null", async () => {
    signIn(world.basia, world);

    expect(await transitionRequestCommand(submit())).toMatchObject({
      success: true,
      data: { to: "submitted" },
    });
    expect(await historyOf(world.orgA)).toMatchObject([
      { actorUserId: world.basia },
    ]);
  });

  it("does not let ANNA approve her own request", async () => {
    signIn(world.anna, world);
    const own = await createRequest(world.orgA, world.anna, "submitted");

    expect(await transitionRequestCommand(approve(own))).toMatchObject({
      success: false,
      code: "requests.own-request",
    });
    expect(await statusOf(own)).toBe("submitted");
    await expectNothingHappened();
  });

  it("does not find a record of another organization", async () => {
    signIn(world.anna, world);

    expect(await transitionRequestCommand(approve(foreign))).toMatchObject({
      success: false,
      code: "workflows.record-not-found",
    });
    await expectNothingHappened();
  });
});

describe("the subscribers of a transition", () => {
  it("roll the transition back when a queued one cannot be enqueued", async () => {
    signIn(world.anna, world);
    probe.queueIsDown = true;

    expect(await transitionRequestCommand(submit())).toMatchObject({
      success: false,
      code: "requests.transition-failed",
    });
    await expectNothingHappened();
  });

  it("leave the transition when a normal one throws, and the error is in the log", async () => {
    signIn(world.anna, world);
    probe.onEvent = async () => {
      throw new Error("the subscriber is broken");
    };

    const logs = captureLogs({ level: "error" });
    const result = await transitionRequestCommand(submit()).finally(
      logs.restore,
    );

    expect(result).toMatchObject({ success: true });

    expect(await statusOf(draft)).toBe("submitted");
    expect(await historyOf(world.orgA)).toHaveLength(1);
    expect(
      logs.records.filter(
        ({ message }) => message === "Event subscriber failed",
      ),
    ).toHaveLength(1);
  });
});

describe("a transition by the support team", () => {
  it("is refused in service mode without the confirmation", async () => {
    signIn(world.support, world, { role: "superadmin" });

    expect(await transitionRequestCommand(approve())).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    await expectNothingHappened();
  });

  it("is marked in the history, the event and the audit row with the confirmation", async () => {
    signIn(world.support, world, { role: "superadmin" });

    expect(
      await transitionRequestCommand(approve(), {
        serviceModeConfirmed: true,
        organizationId: world.orgA,
      }),
    ).toMatchObject({ success: true });

    const marked = { actorUserId: world.support, serviceMode: true };
    expect(await historyOf(world.orgA)).toMatchObject([marked]);
    expect(probe.events).toMatchObject([marked]);
    expect(probe.audits).toMatchObject([marked]);
  });

  it("names the support person behind an impersonated session", async () => {
    signIn(world.anna, world, { impersonatedBy: world.support });

    expect(await transitionRequestCommand(approve())).toMatchObject({
      success: true,
    });

    const marked = {
      actorUserId: world.anna,
      impersonatedBy: world.support,
    };
    expect(await historyOf(world.orgA)).toMatchObject([marked]);
    expect(probe.events).toMatchObject([marked]);
    expect(probe.audits).toMatchObject([marked]);
  });
});
