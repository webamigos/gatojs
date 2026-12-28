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

import { moduleSubscribers } from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import {
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  statusOf,
  type World,
} from "./requests-fixture";

const INVALID_INPUT = {
  success: false,
  code: "core.invalid-input",
  error: "Invalid data",
};

const received: string[] = [];

function recordAs(id: string) {
  return {
    id,
    run: async ({ name }: AnyDomainEvent) => {
      received.push(name);
    },
  };
}

const recorder = {
  module: "requests",
  value: {
    "requests.request-transitioned": recordAs("requests.record-transitioned"),
    "requests.deleted": recordAs("requests.record-deleted"),
  },
};

let world: World;
let submitted: string;

function cancel(reason: string) {
  return {
    recordId: submitted,
    transition: "cancel",
    from: "submitted",
    reason,
  };
}

async function expectNothingHappened(): Promise<void> {
  expect(await statusOf(submitted)).toBe("submitted");
  expect(await historyOf(submitted)).toEqual([]);
  expect(received).toEqual([]);
}

beforeAll(() => {
  (moduleSubscribers as unknown as object[]).push(recorder);
});

beforeEach(async () => {
  world = await createWorld();
  submitted = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    status: "submitted",
    createdById: world.basia.id,
  });
  await signInAs(world.anna, world.orgA);
  received.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("requests.transition with invalid input", () => {
  it("refuses a reason of 1,001 characters", async () => {
    expect(await transitionRequestCommand(cancel("x".repeat(1001)))).toEqual({
      success: false,
      code: "workflows.reason-too-long",
      error: "The reason can have at most 1,000 characters",
    });
    await expectNothingHappened();
  });

  it("accepts a reason of 1,000 characters and sends the event", async () => {
    expect(
      await transitionRequestCommand(cancel("x".repeat(1000))),
    ).toMatchObject({ success: true });
    expect(await statusOf(submitted)).toBe("cancelled");
    expect(received).toEqual(["requests.request-transitioned"]);
  });

  it("refuses an id that is not a uuid before it looks for the request", async () => {
    expect(
      await transitionRequestCommand({
        recordId: "not-a-uuid",
        transition: "approve",
        from: "submitted",
      }),
    ).toEqual(INVALID_INPUT);
    await expectNothingHappened();
  });
});

describe("requests.delete with invalid input", () => {
  it("refuses an id that is not a uuid", async () => {
    expect(await deleteRequestCommand({ id: "not-a-uuid" })).toEqual(
      INVALID_INPUT,
    );
    await expectNothingHappened();
  });

  it("deletes the same request by its id and sends the event", async () => {
    expect(await deleteRequestCommand({ id: submitted })).toMatchObject({
      success: true,
    });
    expect(await statusOf(submitted)).toBeNull();
    expect(received).toEqual(["requests.deleted"]);
  });
});
