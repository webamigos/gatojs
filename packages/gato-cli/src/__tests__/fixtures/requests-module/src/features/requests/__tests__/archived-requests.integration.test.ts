import {
  afterAll,
  afterEach,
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

import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { archiveRequestCommand } from "../services/commands/archive-request-command";
import { createRequestCommand } from "../services/commands/create-request-command";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { restoreRequestCommand } from "../services/commands/restore-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { getRequestQuery } from "../services/queries/get-request-query";
import { listRequestsQuery } from "../services/queries/list-requests-query";
import {
  itemArchivers,
  seedArchive,
  seedItem,
  seedItemArchive,
  storedArchive,
  storedItems,
} from "./archive-fixture";
import { jobsInstalled, runAutoSubmit } from "./auto-submit-fixture";
import {
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

let world: World;
let request: string;

async function shown(
  input: unknown,
): Promise<{ numbers: string[]; totalItems: number }> {
  const { items, totalItems } = await listRequestsQuery(input);
  return { numbers: items.map(({ number }) => number), totalItems };
}

async function archive(recordId: string, reason?: string): Promise<void> {
  expect(await archiveRequestCommand({ recordId, reason })).toMatchObject({
    success: true,
  });
}

async function restore(recordId: string): Promise<void> {
  expect(await restoreRequestCommand({ recordId })).toMatchObject({
    success: true,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-05T10:00:00.000Z"),
  });
  world = await createWorld();
  request = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
    title: "Desk",
    createdById: world.anna.id,
  });
  await signInAs(world.anna, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an archived request in the lists", () => {
  it("leaves the list, is in the archived view, and comes back", async () => {
    await archive(request);

    expect(await shown({})).toEqual({ numbers: [], totalItems: 0 });
    expect(await shown({ archived: "true" })).toEqual({
      numbers: ["REQ/1/01/2027"],
      totalItems: 1,
    });

    await restore(request);

    expect(await shown({})).toEqual({
      numbers: ["REQ/1/01/2027"],
      totalItems: 1,
    });
    expect(await shown({ archived: "true" })).toEqual({
      numbers: [],
      totalItems: 0,
    });
  });

  it.each(["1", "false", "", ["true"], { not: null }])(
    "shows active requests for archived=%j",
    async (archived) => {
      const other = await seedRequest({
        organizationId: world.orgA,
        number: "REQ/2/01/2027",
      });
      await archive(other);

      expect(await shown({ archived })).toEqual({
        numbers: ["REQ/1/01/2027"],
        totalItems: 1,
      });
    },
  );

  it("can be opened by its id", async () => {
    await archive(request, "Duplicate");

    expect(await getRequestQuery(request)).toMatchObject({
      id: request,
      archivedAt: new Date("2027-01-05T10:00:00.000Z"),
      archivedById: world.anna.id,
      archiveReason: "Duplicate",
    });
  });

  it("is found by its reason only in the archived view", async () => {
    await seedRequest({
      organizationId: world.orgA,
      number: "REQ/2/01/2027",
      title: "Lamp",
    });
    await archive(request, "Duplicate");

    expect(await shown({ archived: "true", search: "dupl" })).toEqual({
      numbers: ["REQ/1/01/2027"],
      totalItems: 1,
    });
    expect(await shown({ archived: "true", search: "desk" })).toEqual({
      numbers: ["REQ/1/01/2027"],
      totalItems: 1,
    });
    expect(await shown({ archived: "true", search: "lamp" })).toEqual({
      numbers: [],
      totalItems: 0,
    });
    expect(await shown({ search: "dupl" })).toEqual({
      numbers: [],
      totalItems: 0,
    });
  });

  it("leaves no reason that the list of active requests searches", async () => {
    await seedArchive(request, {
      archivedAt: null,
      archivedById: null,
      reason: "Duplicate",
    });

    expect(await shown({ search: "dupl" })).toEqual({
      numbers: [],
      totalItems: 0,
    });
    expect(await shown({ search: "desk" })).toEqual({
      numbers: ["REQ/1/01/2027"],
      totalItems: 1,
    });
  });

  it("is never shown to another organization", async () => {
    const foreign = await seedRequest({
      organizationId: world.orgB,
      number: "REQ/3/01/2027",
    });
    await seedArchive(foreign, {
      archivedAt: "2027-01-04T10:00:00.000Z",
      archivedById: world.celina.id,
      reason: "Duplicate",
    });

    expect(await shown({ archived: "true" })).toEqual({
      numbers: [],
      totalItems: 0,
    });
    expect(await shown({ archived: "true", search: "dupl" })).toEqual({
      numbers: [],
      totalItems: 0,
    });
    expect(await getRequestQuery(foreign)).toBeNull();
  });

  it("is not in a list that a job reads", async () => {
    const active = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/2/01/2027",
    });
    await archive(request);

    expect(
      await runInOrganizationScope(world.orgA, () =>
        runInJobScope(() =>
          prisma.request.findMany({
            where: { organizationId: world.orgA },
            select: { id: true },
          }),
        ),
      ),
    ).toEqual([{ id: active }]);
  });
});

describe("the status of an archived request", () => {
  const submit = () => ({
    recordId: request,
    transition: "submit",
    from: "draft",
  });

  it("cannot change until the restore", async () => {
    await archive(request);

    expect(await transitionRequestCommand(submit())).toEqual({
      success: false,
      code: "workflows.record-not-found",
      error: "The record was not found",
    });
    expect((await storedArchive(request))?.status).toBe("draft");
    expect(await historyOf(request)).toEqual([]);

    await restore(request);

    expect(await transitionRequestCommand(submit())).toMatchObject({
      success: true,
    });
    expect((await storedArchive(request))?.status).toBe("submitted");
    expect(await historyOf(request)).toHaveLength(1);
  });

  it.skipIf(!jobsInstalled)("is not changed by a job", async () => {
    await archive(request);

    await runAutoSubmit(world.orgA, request);

    expect((await storedArchive(request))?.status).toBe("draft");
    expect(await historyOf(request)).toEqual([]);
  });
});

describe("the number of an archived request", () => {
  it("stays taken, and the next number goes on", async () => {
    const first = await createRequestCommand({
      title: "Chair",
      number: "REQ/7/01/2027",
    });
    await archive(first.data?.id ?? "");

    expect(
      await createRequestCommand({ title: "Lamp", number: "REQ/7/01/2027" }),
    ).toEqual({
      success: false,
      code: "numbering.number-taken",
      error: "This number is already taken",
    });
    expect(await createRequestCommand({ title: "Lamp" })).toMatchObject({
      success: true,
      data: { number: "REQ/8/01/2027" },
    });
  });
});

describe("the items of a request", () => {
  beforeEach(async () => {
    const item = { organizationId: world.orgA, requestId: request };
    await seedItem({ ...item, title: "Cable" });
    await seedItem({ ...item, title: "Lamp" });
    await seedItem({
      ...item,
      title: "Old chair",
      archivedAt: new Date("2027-01-04T10:00:00.000Z"),
      archivedById: world.basia.id,
    });
  });

  it("are archived with it, and only those come back", async () => {
    const neighbour = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/2/01/2027",
    });
    await seedItem({
      organizationId: world.orgA,
      requestId: neighbour,
      title: "Other",
    });

    await archive(request);

    expect(await storedItems(request)).toEqual([
      { title: "Cable", archivedAt: "2027-01-05 10:00:00.000000" },
      { title: "Lamp", archivedAt: "2027-01-05 10:00:00.000000" },
      { title: "Old chair", archivedAt: "2027-01-04 10:00:00.000000" },
    ]);
    expect(await storedItems(neighbour)).toEqual([
      { title: "Other", archivedAt: null },
    ]);

    await restore(request);

    expect(await storedItems(request)).toEqual([
      { title: "Cable", archivedAt: null },
      { title: "Lamp", archivedAt: null },
      { title: "Old chair", archivedAt: "2027-01-04 10:00:00.000000" },
    ]);
  });

  it("have the person who archived them until the restore", async () => {
    await archive(request);

    expect(await itemArchivers(request)).toEqual([
      { title: "Cable", archivedById: world.anna.id },
      { title: "Lamp", archivedById: world.anna.id },
      { title: "Old chair", archivedById: world.basia.id },
    ]);

    await restore(request);

    expect(await itemArchivers(request)).toEqual([
      { title: "Cable", archivedById: null },
      { title: "Lamp", archivedById: null },
      { title: "Old chair", archivedById: world.basia.id },
    ]);
  });

  it("come back when SQL archived them with the request between two milliseconds", async () => {
    const archivedById = world.basia.id;
    const together = {
      archivedAt: "2027-01-04T10:00:00.123456Z",
      archivedById,
    };
    await seedArchive(request, together);
    await seedItemArchive("Cable", together);
    await seedItemArchive("Lamp", {
      archivedAt: "2027-01-04T10:00:00.122999Z",
      archivedById,
    });
    await seedItemArchive("Old chair", {
      archivedAt: "2027-01-04T10:00:00.124000Z",
      archivedById,
    });

    await restore(request);

    expect(await storedItems(request)).toEqual([
      { title: "Cable", archivedAt: null },
      { title: "Lamp", archivedAt: "2027-01-04 10:00:00.122999" },
      { title: "Old chair", archivedAt: "2027-01-04 10:00:00.124000" },
    ]);
  });

  it("cannot belong to a request of another organization", async () => {
    await expect(
      seedItem({
        organizationId: world.orgB,
        requestId: request,
        title: "Foreign",
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    expect((await storedItems(request)).map(({ title }) => title)).toEqual([
      "Cable",
      "Lamp",
      "Old chair",
    ]);
  });

  it("stay archived when they belong to another request archived at the same time", async () => {
    const neighbour = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/2/01/2027",
    });
    await seedItem({
      organizationId: world.orgA,
      requestId: neighbour,
      title: "Other",
    });
    await archive(request);
    await archive(neighbour);

    await restore(request);

    expect(await storedItems(neighbour)).toEqual([
      { title: "Other", archivedAt: "2027-01-05 10:00:00.000000" },
    ]);
  });

  it("are deleted with an archived request and its history", async () => {
    await transitionRequestCommand({
      recordId: request,
      transition: "submit",
      from: "draft",
    });
    expect(await historyOf(request)).toHaveLength(1);
    await archive(request);

    expect(await deleteRequestCommand({ id: request })).toMatchObject({
      success: true,
    });

    expect(await storedArchive(request)).toBeUndefined();
    expect(await storedItems(request)).toEqual([]);
    expect(await historyOf(request)).toEqual([]);
  });
});

describe("requests.delete and the archive of another organization", () => {
  it("does not reach it", async () => {
    await archive(request, "Duplicate");
    await signInAs(world.celina, world.orgB);

    expect(await deleteRequestCommand({ id: request })).toEqual({
      success: false,
      code: "workflows.record-not-found",
      error: "The record was not found",
    });
    expect(await storedArchive(request)).toMatchObject({
      archiveReason: "Duplicate",
    });
  });
});
