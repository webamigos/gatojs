import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import {
  approvalOf,
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  statusOf,
  type World,
} from "./requests-fixture";

const NOT_FOUND = {
  success: false,
  code: "workflows.record-not-found",
  error: "The record was not found",
};

const STATUS_CHANGED = {
  success: false,
  code: "workflows.status-changed",
  error: "The status has changed in the meantime. Check it and try again",
};

const CONFIRMATION_REQUIRED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};

const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";

let world: World;
let draft: string;
let submitted: string;
let foreign: string;

function submit(recordId: string) {
  return { recordId, transition: "submit", from: "draft" };
}

function approve(recordId: string) {
  return { recordId, transition: "approve", from: "submitted" };
}

function cancel(recordId: string, from: string, reason?: string) {
  return { recordId, transition: "cancel", from, reason };
}

async function expectNothingChanged(): Promise<void> {
  expect(await statusOf(draft)).toBe("draft");
  expect(await statusOf(submitted)).toBe("submitted");
  expect(await statusOf(foreign)).toBe("submitted");
  expect(await historyOf(draft)).toEqual([]);
  expect(await historyOf(submitted)).toEqual([]);
  expect(await historyOf(foreign)).toEqual([]);
}

beforeEach(async () => {
  world = await createWorld();
  draft = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    createdById: world.basia.id,
  });
  submitted = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/2/01/2027",
    status: "submitted",
    createdById: world.basia.id,
  });
  foreign = await seedRequest({
    organizationId: world.orgB,
    number: "REQ/2/01/2027",
    status: "submitted",
    createdById: world.celina.id,
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("requests.transition", () => {
  it("submits a draft for a member and writes one row of history", async () => {
    await signInAs(world.basia, world.orgA);

    expect(await transitionRequestCommand(submit(draft))).toEqual({
      success: true,
      data: {
        workflow: "requests.request",
        recordId: draft,
        statusChangeId: expect.any(String),
        transition: "submit",
        from: "draft",
        to: "submitted",
      },
    });
    expect(await statusOf(draft)).toBe("submitted");
    expect(await historyOf(draft)).toEqual([
      {
        organizationId: world.orgA,
        workflow: "requests.request",
        transition: "submit",
        fromStatus: "draft",
        toStatus: "submitted",
        reason: null,
        source: "user",
        actorUserId: world.basia.id,
        serviceMode: false,
      },
    ]);
  });

  it("does not let a member approve", async () => {
    await signInAs(world.basia, world.orgA);

    expect(await transitionRequestCommand(approve(submitted))).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    await expectNothingChanged();
  });

  it("does not let an owner approve an own request", async () => {
    const own = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/3/01/2027",
      status: "submitted",
      createdById: world.anna.id,
    });
    await signInAs(world.anna, world.orgA);

    expect(await transitionRequestCommand(approve(own))).toEqual({
      success: false,
      code: "requests.own-request",
      error: "You cannot approve your own request",
    });
    expect(await statusOf(own)).toBe("submitted");
    expect(await historyOf(own)).toEqual([]);
  });

  it.each([undefined, "   "])(
    "does not cancel with the reason %j",
    async (reason) => {
      await signInAs(world.anna, world.orgA);

      expect(
        await transitionRequestCommand(cancel(submitted, "submitted", reason)),
      ).toEqual({
        success: false,
        code: "workflows.reason-required",
        error: "Enter a reason",
      });
      await expectNothingChanged();
    },
  );

  it("cancels with a reason and keeps the reason in the history", async () => {
    await signInAs(world.basia, world.orgA);

    const result = await transitionRequestCommand(
      cancel(submitted, "submitted", " Duplicate "),
    );

    expect(result.success).toBe(true);
    expect(await statusOf(submitted)).toBe("cancelled");
    expect(await historyOf(submitted)).toMatchObject([
      { transition: "cancel", toStatus: "cancelled", reason: "Duplicate" },
    ]);
  });

  it("refuses the second of two equal calls", async () => {
    await signInAs(world.anna, world.orgA);
    const input = await approvalOf(submitted);

    const first = await transitionRequestCommand(input);
    const second = await transitionRequestCommand(input);

    expect(first.success).toBe(true);
    expect(second).toEqual(STATUS_CHANGED);
    expect(await historyOf(submitted)).toHaveLength(1);
  });

  it("refuses a cancel by a person who still sees the old status", async () => {
    await signInAs(world.anna, world.orgA);
    await transitionRequestCommand(await approvalOf(submitted));

    expect(
      await transitionRequestCommand(
        cancel(submitted, "submitted", "Duplicate"),
      ),
    ).toEqual(STATUS_CHANGED);
    expect(await statusOf(submitted)).toBe("approved");
  });
});

describe("requests.transition in two organizations", () => {
  it("does not find a request of the other organization", async () => {
    await signInAs(world.anna, world.orgA);

    expect(await transitionRequestCommand(approve(foreign))).toEqual(NOT_FOUND);
    await expectNothingChanged();
  });

  it("gives the same answer for a request that does not exist", async () => {
    await signInAs(world.anna, world.orgA);

    expect(await transitionRequestCommand(approve(UNKNOWN_ID))).toEqual(
      NOT_FOUND,
    );
  });

  it("leaves the request with the same number in the other organization alone", async () => {
    await signInAs(world.anna, world.orgA);

    const result = await transitionRequestCommand(await approvalOf(submitted));

    expect(result.success).toBe(true);
    expect(await statusOf(submitted)).toBe("approved");
    expect(await statusOf(foreign)).toBe("submitted");
    expect(await historyOf(foreign)).toEqual([]);
  });

  it("lets exactly one of an approve and a cancel at once win, 20 times", async () => {
    await signInAs(world.anna, world.orgA);

    for (let round = 1; round <= 20; round += 1) {
      const request = await seedRequest({
        organizationId: world.orgA,
        number: `RACE-${round}`,
        status: "submitted",
        createdById: world.basia.id,
      });
      const approval = await approvalOf(request);

      const [approved, cancelled] = await Promise.all([
        transitionRequestCommand(approval),
        transitionRequestCommand(cancel(request, "submitted", "Duplicate")),
      ]);

      const outcome = {
        status: await statusOf(request),
        history: (await historyOf(request)).map(({ toStatus }) => toStatus),
        refusals: [approved, cancelled].filter(({ success }) => !success),
      };
      expect(outcome).toEqual(
        approved.success
          ? {
              status: "approved",
              history: ["approved"],
              refusals: [STATUS_CHANGED],
            }
          : {
              status: "cancelled",
              history: ["cancelled"],
              refusals: [STATUS_CHANGED],
            },
      );
    }
  });
});

describe("requests.transition in service mode", () => {
  beforeEach(async () => {
    await signInAs(world.support, world.orgA);
  });

  it.each([
    ["no confirmation", () => undefined],
    [
      "the confirmation of another organization",
      () => ({ serviceModeConfirmed: true, organizationId: world.orgB }),
    ],
  ])("refuses %s", async (_kind, confirmation) => {
    expect(
      await transitionRequestCommand(
        await approvalOf(submitted),
        confirmation(),
      ),
    ).toEqual(CONFIRMATION_REQUIRED);
    await expectNothingChanged();
  });

  it("approves with the confirmation and marks the row of history", async () => {
    const result = await transitionRequestCommand(await approvalOf(submitted), {
      serviceModeConfirmed: true,
      organizationId: world.orgA,
    });

    expect(result.success).toBe(true);
    expect(await historyOf(submitted)).toMatchObject([
      {
        toStatus: "approved",
        actorUserId: world.support.id,
        serviceMode: true,
      },
    ]);
  });
});

describe("requests.transition with a bad call", () => {
  it.each([
    ["nothing", () => null],
    ["no transition", () => ({ recordId: draft, from: "draft" })],
    ["no status", () => ({ recordId: draft, transition: "submit" })],
    ["an id that is not an id", () => submit("1")],
  ])("refuses %s", async (_problem, input) => {
    await signInAs(world.anna, world.orgA);

    expect((await transitionRequestCommand(input())).success).toBe(false);
    await expectNothingChanged();
  });

  it.each(["nope", "constructor"])(
    "refuses the transition %s",
    async (transition) => {
      await signInAs(world.anna, world.orgA);

      expect(
        await transitionRequestCommand({ ...submit(draft), transition }),
      ).toEqual({
        success: false,
        code: "workflows.transition-not-allowed",
        error: "This change is not possible in the current status",
      });
      await expectNothingChanged();
    },
  );

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(transitionRequestCommand(submit(draft))).rejects.toMatchObject(
      {
        digest: "NEXT_REDIRECT;replace;/sign-in;307;",
      },
    );
    await expectNothingChanged();
  });
});
