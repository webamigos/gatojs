import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import {
  moduleCommandHooks,
  moduleSubscribers,
} from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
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

const otherModule = {
  refusal: null as Error | null,
  asked: [] as unknown[],
  received: [] as { event: AnyDomainEvent; status: string | null }[],
};

const hookOfOrganizations = {
  module: "organizations",
  command: "requests.transition",
  hook: {
    id: "organizations.closed-month",
    before: async (input: unknown) => {
      otherModule.asked.push(input);
      if (otherModule.refusal !== null) {
        throw otherModule.refusal;
      }
    },
  },
};

const recorder = {
  module: "requests",
  value: {
    "requests.request-transitioned": {
      id: "requests.record-transitioned",
      run: async (event: AnyDomainEvent) => {
        const { recordId } = event.payload as { recordId: string };
        otherModule.received.push({ event, status: await statusOf(recordId) });
      },
    },
  },
};

let world: World;
let submitted: string;

beforeAll(() => {
  (moduleCommandHooks as unknown as object[]).push(hookOfOrganizations);
  (moduleSubscribers as unknown as object[]).push(recorder);
});

beforeEach(async () => {
  otherModule.refusal = null;
  otherModule.asked.length = 0;
  otherModule.received.length = 0;
  world = await createWorld();
  submitted = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    status: "submitted",
    createdById: world.basia.id,
  });
  await signInAs(world.anna, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a hook of another module before requests.transition", () => {
  it.each([
    [
      "a refusal",
      new DomainError("The month is closed"),
      { success: false, error: "The month is closed" },
    ],
    [
      "a failure",
      new Error("connection lost"),
      {
        success: false,
        code: "requests.transition-failed",
        error: "The status could not be changed",
      },
    ],
  ])("stops the change with %s", async (_kind, refusal, answer) => {
    otherModule.refusal = refusal;

    expect(await transitionRequestCommand(await approvalOf(submitted))).toEqual(
      answer,
    );
    expect(await statusOf(submitted)).toBe("submitted");
    expect(await historyOf(submitted)).toEqual([]);
    expect(otherModule.received).toEqual([]);
  });

  it("sees the input and lets the change happen", async () => {
    const result = await transitionRequestCommand(await approvalOf(submitted));

    expect(result.success).toBe(true);
    expect(otherModule.asked).toEqual([
      {
        recordId: submitted,
        transition: "approve",
        from: "submitted",
        round: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    ]);
    expect(await statusOf(submitted)).toBe("approved");
  });
});

describe("the event requests.request-transitioned", () => {
  it("is sent once, after the status is saved", async () => {
    const result = await transitionRequestCommand(await approvalOf(submitted));

    expect(otherModule.received).toEqual([
      {
        status: "approved",
        event: expect.objectContaining({
          name: "requests.request-transitioned",
          organizationId: world.orgA,
          actorUserId: world.anna.id,
          payload: {
            workflow: "requests.request",
            recordId: submitted,
            statusChangeId: result.data?.statusChangeId,
            transition: "approve",
            from: "submitted",
            to: "approved",
          },
        }),
      },
    ]);
  });

  it("does not carry the reason", async () => {
    await transitionRequestCommand({
      recordId: submitted,
      transition: "cancel",
      from: "submitted",
      reason: "Duplicate",
    });

    expect(otherModule.received).toHaveLength(1);
    expect(JSON.stringify(otherModule.received)).not.toContain("Duplicate");
  });
});
