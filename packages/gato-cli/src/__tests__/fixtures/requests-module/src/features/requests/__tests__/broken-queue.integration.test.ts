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
import { archiveRequestCommand } from "../services/commands/archive-request-command";
import { createRequestCommand } from "../services/commands/create-request-command";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { restoreRequestCommand } from "../services/commands/restore-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { updateRequestCommand } from "../services/commands/update-request-command";
import {
  audits,
  forgetArchiveTraces,
  itemArchivers,
  recordArchiveTraces,
  seedArchive,
  seedItem,
  storedArchive,
  storedItems,
} from "./archive-fixture";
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
    "requests.archived": subscriberOfTheBrokenQueue("archived"),
    "requests.restored": subscriberOfTheBrokenQueue("restored"),
  },
};

let world: World;
let draft: string;

beforeAll(() => {
  recordArchiveTraces();
  (moduleSubscribers as unknown as object[]).push(brokenQueue);
});

beforeEach(async () => {
  asked.length = 0;
  forgetArchiveTraces();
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

describe("an archive whose event cannot be put into the queue", () => {
  beforeEach(async () => {
    await seedItem({
      organizationId: world.orgA,
      requestId: draft,
      title: "Lamp",
    });
  });

  it("does not archive the request or its items", async () => {
    expect(
      await archiveRequestCommand({ recordId: draft, reason: "Duplicate" }),
    ).toEqual({
      success: false,
      code: "requests.archive-failed",
      error: "The request could not be archived",
    });
    expect(asked).toEqual(["archived"]);
    expect(await storedArchive(draft)).toMatchObject({
      archivedAt: null,
      archivedById: null,
      archiveReason: null,
    });
    expect(await storedItems(draft)).toEqual([
      { title: "Lamp", archivedAt: null },
    ]);
    expect(audits).toEqual([]);
  });

  it("does not restore the request or its items", async () => {
    await seedItem({
      organizationId: world.orgA,
      requestId: draft,
      title: "Cable",
      archivedAt: new Date("2027-01-04T10:00:00.000Z"),
      archivedById: world.basia.id,
    });
    await seedArchive(draft, {
      archivedAt: "2027-01-04T10:00:00.000Z",
      archivedById: world.basia.id,
      reason: "Duplicate",
    });

    expect(await restoreRequestCommand({ recordId: draft })).toEqual({
      success: false,
      code: "requests.restore-failed",
      error: "The request could not be restored",
    });
    expect(asked).toEqual(["restored"]);
    expect(await storedArchive(draft)).toMatchObject({
      archivedAt: "2027-01-04 10:00:00.000000",
      archivedById: world.basia.id,
      archiveReason: "Duplicate",
    });
    expect(await storedItems(draft)).toEqual([
      { title: "Cable", archivedAt: "2027-01-04 10:00:00.000000" },
      { title: "Lamp", archivedAt: null },
    ]);
    expect(await itemArchivers(draft)).toEqual([
      { title: "Cable", archivedById: world.basia.id },
      { title: "Lamp", archivedById: null },
    ]);
    expect(audits).toEqual([]);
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
