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
import { prisma } from "@/shared/lib/prisma";
import { createRequestCommand } from "../services/commands/create-request-command";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { updateRequestCommand } from "../services/commands/update-request-command";
import { jobsInstalled, runAutoSubmit } from "./auto-submit-fixture";
import {
  countersOf,
  createWorld,
  historyOf,
  savedNumbers,
  seedRequest,
  signInAs,
  statusOf,
  type World,
} from "./requests-fixture";

const asked: string[] = [];

function subscriberOfTheBrokenQueue(event: string) {
  return {
    id: `requests.queue-${event}`,
    queued: {
      job: "requests.auto-submit",
      payload: () => {
        asked.push(event);
        throw new Error("the queue is down");
      },
    },
  };
}

const brokenQueue = {
  module: "requests",
  value: {
    "requests.created": subscriberOfTheBrokenQueue("created"),
    "requests.updated": subscriberOfTheBrokenQueue("updated"),
    "requests.request-transitioned": subscriberOfTheBrokenQueue("transitioned"),
    "requests.deleted": subscriberOfTheBrokenQueue("deleted"),
  },
};

let world: World;
let draft: string;

beforeAll(() => {
  (moduleSubscribers as unknown as object[]).push(brokenQueue);
});

beforeEach(async () => {
  asked.length = 0;
  world = await createWorld();
  draft = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    createdById: world.basia.id,
  });
  await signInAs(world.anna, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a command whose event cannot be put into the queue", () => {
  it("does not change the status", async () => {
    expect(
      await transitionRequestCommand({
        recordId: draft,
        transition: "submit",
        from: "draft",
      }),
    ).toEqual({
      success: false,
      code: "requests.transition-failed",
      error: "The status could not be changed",
    });
    expect(asked).toEqual(["transitioned"]);
    expect(await statusOf(draft)).toBe("draft");
    expect(await historyOf(draft)).toEqual([]);
  });

  it("does not create a request, a number or a history", async () => {
    expect(await createRequestCommand({ title: "Desk" })).toEqual({
      success: false,
      code: "requests.create-failed",
      error: "The request could not be saved",
    });
    expect(asked).toEqual(["created"]);
    expect(await savedNumbers(world.orgA)).toEqual(["REQ/1/01/2027"]);
    expect(await countersOf(world.orgA)).toEqual([]);
    expect(
      await prisma.statusChange.count({
        where: { organizationId: world.orgA },
      }),
    ).toBe(0);
  });

  it("does not change the title", async () => {
    const { updatedAt } = await prisma.request.findFirstOrThrow({
      where: { id: draft, organizationId: world.orgA },
    });

    expect(
      await updateRequestCommand({
        id: draft,
        title: "First",
        version: updatedAt.toISOString(),
      }),
    ).toEqual({
      success: false,
      code: "requests.update-failed",
      error: "The changes could not be saved",
    });
    expect(asked).toEqual(["updated"]);
    expect(
      await prisma.request.findFirst({
        where: { id: draft, organizationId: world.orgA },
        select: { title: true, updatedAt: true },
      }),
    ).toEqual({ title: "Seeded", updatedAt });
  });

  it("does not delete the request or its history", async () => {
    await prisma.statusChange.create({
      data: {
        organizationId: world.orgA,
        workflow: "requests.request",
        recordId: draft,
        toStatus: "draft",
      },
    });

    expect(await deleteRequestCommand({ id: draft })).toEqual({
      success: false,
      code: "requests.delete-failed",
      error: "The request could not be deleted",
    });
    expect(asked).toEqual(["deleted"]);
    expect(await statusOf(draft)).toBe("draft");
    expect(await historyOf(draft)).toHaveLength(1);
  });
});

describe.skipIf(!jobsInstalled)(
  "the job requests.auto-submit when its event cannot be put into the queue",
  () => {
    it("fails and leaves the draft as it is", async () => {
      expect(await runAutoSubmit(world.orgA, draft)).toMatchObject([
        { job: "requests.auto-submit", status: "failed" },
      ]);
      expect(asked).toContain("transitioned");
      expect(await statusOf(draft)).toBe("draft");
      expect(await historyOf(draft)).toEqual([]);
    });
  },
);
