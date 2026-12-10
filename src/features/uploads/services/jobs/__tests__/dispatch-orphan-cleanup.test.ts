// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { fake, organizations, events, enqueueJob, logger } = await vi.hoisted(
  async () => ({
    fake: (await import("./storage-recorder")).createStorageRecorder(),
    organizations: [] as { id: string; createdAt: Date }[],
    events: [] as string[],
    enqueueJob: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  }),
);

vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/modules.data.generated", () => ({
  modules: [
    { key: "storage", nav: [], routePrefixes: [] },
    { key: "uploads", nav: [], routePrefixes: [] },
  ],
}));
vi.mock("@/features/storage/api", async (importOriginal) =>
  fake.storageApi(
    await importOriginal<typeof import("@/features/storage/api")>(),
  ),
);
vi.mock("@/shared/lib/prisma", () => {
  type Args = {
    where?: { id?: { in: string[] } };
    orderBy?: { createdAt?: string };
  };
  const rows = (args?: Args) => {
    const ids = args?.where?.id?.in;
    const matching = organizations.filter(
      (row) => ids === undefined || ids.includes(row.id),
    );
    return args?.orderBy?.createdAt === "asc"
      ? [...matching].sort(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
        )
      : matching;
  };
  return {
    prisma: {
      organization: {
        findMany: async (args?: Args) => {
          events.push(args?.where === undefined ? "findAll" : "findExisting");
          return rows(args).map((row) => ({ id: row.id }));
        },
        count: async () => organizations.length,
        findFirst: async () =>
          organizations[0] === undefined ? null : { id: organizations[0].id },
      },
    },
  };
});
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob }));
vi.mock("@/shared/lib/logger", () => ({ logger }));

import { useInMemoryStorage } from "@/features/storage/testing";
import { JobFailure } from "@/shared/lib/jobs";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { dispatchOrphanCleanup } from "../dispatch-orphan-cleanup";

const ALIVE = "aliveorg000000000000001";
const ALIVE_TWO = "aliveorg000000000000002";
const GONE = "goneorg0000000000000001";
const GONE_TWO = "goneorg0000000000000002";
const GONE_THREE = "goneorg0000000000000003";
const LONG_ENOUGH_20 = "aaaaaaaaaaaaaaaaaaaa";
const TOO_SHORT_19 = "aaaaaaaaaaaaaaaaaaa";
const LONG_ENOUGH_32 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TOO_LONG_33 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const UPPER_CASE = "ABCDEFGHIJKLMNOPQRSTUVWXY";
const VALID_THEN_JUNK = "cccccccccccccccccccc-tail";
const JUNK_THEN_VALID = "_cccccccccccccccccccc";
const WITH_HYPHENS = "goneorg-0000000000000001";
const OLD = new Date("2026-01-01T00:00:00.000Z");

const settings = {
  graceHours: 48,
  maxObjectsPerRun: 500,
  maxOrganizationsPerRun: 20,
  purgeDeletedOrganizations: true,
};

function addOrganization(id: string, createdAt = OLD): void {
  organizations.push({ id, createdAt });
}

function seedObject(id: string, name = "a.txt"): void {
  fake.seed(`orgs/${id}/${name}`, OLD);
}

function dispatch(overrides: Partial<typeof settings> = {}) {
  return dispatchOrphanCleanup(
    { ...settings, ...overrides },
    createTestJobContext(),
  );
}

beforeEach(() => {
  fake.open(useInMemoryStorage());
  organizations.length = 0;
  events.length = 0;
  fake.hooks.afterListPrefixes = () => {
    events.push("listPrefixes");
  };
  enqueueJob.mockReset();
  enqueueJob.mockResolvedValue({ outboxId: "outbox-1", duplicate: false });
  logger.info.mockReset();
  logger.error.mockReset();
});

afterEach(() => {
  fake.close();
});

describe("dispatchOrphanCleanup per-organization jobs", () => {
  it("enqueues uploads.orphans for each organization, oldest first, with the payload limits", async () => {
    addOrganization("org-late", new Date("2026-03-01T00:00:00.000Z"));
    addOrganization("org-early", new Date("2026-01-01T00:00:00.000Z"));
    addOrganization("org-middle", new Date("2026-02-01T00:00:00.000Z"));

    await dispatch({ purgeDeletedOrganizations: false });

    expect(enqueueJob.mock.calls).toEqual([
      [
        { organizationId: "org-early", actorUserId: null, serviceMode: false },
        "uploads.orphans",
        { graceHours: 48, maxObjectsPerRun: 500 },
      ],
      [
        {
          organizationId: "org-middle",
          actorUserId: null,
          serviceMode: false,
        },
        "uploads.orphans",
        { graceHours: 48, maxObjectsPerRun: 500 },
      ],
      [
        { organizationId: "org-late", actorUserId: null, serviceMode: false },
        "uploads.orphans",
        { graceHours: 48, maxObjectsPerRun: 500 },
      ],
    ]);
  });

  it("enqueues nothing without organizations", async () => {
    await dispatch({ purgeDeletedOrganizations: false });

    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it("rejects and enqueues nothing when the signal is already aborted", async () => {
    addOrganization(ALIVE);
    const controller = new AbortController();
    controller.abort();
    const ctx = { ...createTestJobContext(), signal: controller.signal };

    await expect(dispatchOrphanCleanup(settings, ctx)).rejects.toThrow();

    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it("stops before the next organization when the signal aborts mid-way", async () => {
    addOrganization(ALIVE, new Date("2026-01-01T00:00:00.000Z"));
    addOrganization(ALIVE_TWO, new Date("2026-02-01T00:00:00.000Z"));
    const controller = new AbortController();
    enqueueJob.mockImplementationOnce(async () => {
      controller.abort();
      return { outboxId: "outbox-1", duplicate: false };
    });
    const ctx = { ...createTestJobContext(), signal: controller.signal };

    await expect(dispatchOrphanCleanup(settings, ctx)).rejects.toThrow();

    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });
});

describe("dispatchOrphanCleanup purge of deleted organizations", () => {
  it("removes only the objects of organizations that no longer exist", async () => {
    addOrganization(ALIVE);
    seedObject(ALIVE);
    seedObject(GONE);
    seedObject(GONE, "sub/b.txt");
    seedObject("not-an-id");
    seedObject(UPPER_CASE);

    await dispatch();

    expect(fake.keys()).toEqual([
      `orgs/${UPPER_CASE}/a.txt`,
      `orgs/${ALIVE}/a.txt`,
      "orgs/not-an-id/a.txt",
    ]);
  });

  it("purges every page of prefixes and of objects", async () => {
    addOrganization(ALIVE);
    for (const id of [GONE, GONE_TWO, GONE_THREE]) {
      for (const name of ["1.txt", "2.txt", "3.txt", "4.txt", "5.txt"]) {
        seedObject(id, name);
      }
    }

    await dispatch();

    expect(fake.keys()).toEqual([]);
  });

  it("considers ids of 20 and 32 characters and ignores 19 and 33", async () => {
    addOrganization(ALIVE);
    seedObject(TOO_SHORT_19);
    seedObject(LONG_ENOUGH_20);
    seedObject(LONG_ENOUGH_32);
    seedObject(TOO_LONG_33);

    await dispatch();

    expect(fake.keys()).toEqual([
      `orgs/${TOO_SHORT_19}/a.txt`,
      `orgs/${TOO_LONG_33}/a.txt`,
    ]);
  });

  it("ignores ids with characters outside lowercase letters and digits", async () => {
    addOrganization(ALIVE);
    seedObject(VALID_THEN_JUNK);
    seedObject(JUNK_THEN_VALID);
    seedObject(WITH_HYPHENS);
    seedObject(UPPER_CASE);

    await dispatch();

    expect(fake.keys()).toEqual([
      `orgs/${UPPER_CASE}/a.txt`,
      `orgs/${JUNK_THEN_VALID}/a.txt`,
      `orgs/${VALID_THEN_JUNK}/a.txt`,
      `orgs/${WITH_HYPHENS}/a.txt`,
    ]);
  });

  it("leaves the objects of a deleted organization when purging is disabled but still enqueues jobs", async () => {
    addOrganization(ALIVE);
    addOrganization(ALIVE_TWO);
    seedObject(GONE);

    await dispatch({ purgeDeletedOrganizations: false });

    expect(fake.keys()).toEqual([`orgs/${GONE}/a.txt`]);
    expect(enqueueJob).toHaveBeenCalledTimes(2);
    expect(fake.listPrefixesCalls).toEqual([]);
  });

  it("purges nothing when the Organization table is empty", async () => {
    seedObject(GONE);
    seedObject(GONE_TWO);

    await dispatch();

    expect(fake.keys()).toEqual([
      `orgs/${GONE}/a.txt`,
      `orgs/${GONE_TWO}/a.txt`,
    ]);
    expect(fake.deletedKeys).toEqual([]);
  });

  it("does nothing when there are no prefixes under orgs/", async () => {
    addOrganization(ALIVE);

    await dispatch();

    expect(fake.deletedKeys).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("reads which organizations exist only after listing the prefixes", async () => {
    addOrganization(ALIVE);
    seedObject(ALIVE);
    seedObject(GONE);
    seedObject(ALIVE_TWO);
    fake.hooks.afterListPrefixes = () => {
      events.push("listPrefixes");
      if (!organizations.some((row) => row.id === ALIVE_TWO)) {
        addOrganization(ALIVE_TWO, new Date("2026-12-01T00:00:00.000Z"));
      }
    };

    await dispatch();

    expect(fake.keys()).toEqual([
      `orgs/${ALIVE}/a.txt`,
      `orgs/${ALIVE_TWO}/a.txt`,
    ]);
    const lastListing = events.lastIndexOf("listPrefixes");
    const existenceRead = events.lastIndexOf("findExisting");
    expect(lastListing).toBeGreaterThanOrEqual(0);
    expect(existenceRead).toBeGreaterThan(lastListing);
  });

  it("logs the purged organization and object counts", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);
    seedObject(GONE, "b.txt");
    seedObject(GONE_TWO);

    await dispatch();

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(expect.any(String), {
      organizations: 2,
      objects: 3,
    });
  });

  it("logs nothing when there is nothing to purge", async () => {
    addOrganization(ALIVE);
    seedObject(ALIVE);

    await dispatch();

    expect(logger.info).not.toHaveBeenCalled();
  });

  it("purges no prefix when the signal aborts after the jobs were enqueued", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);
    seedObject(GONE_TWO);
    const controller = new AbortController();
    enqueueJob.mockImplementationOnce(async () => {
      controller.abort();
      return { outboxId: "outbox-1", duplicate: false };
    });
    const ctx = { ...createTestJobContext(), signal: controller.signal };

    await expect(dispatchOrphanCleanup(settings, ctx)).rejects.toThrow();

    expect(fake.deletedKeys).toEqual([]);
  });
});

describe("dispatchOrphanCleanup circuit breaker", () => {
  it("deletes nothing and fails without retry when deleted prefixes exceed the limit", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);
    seedObject(GONE_TWO);
    seedObject(GONE_THREE);

    const failure = await dispatch({ maxOrganizationsPerRun: 2 }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(JobFailure);
    expect((failure as JobFailure).retryable).toBe(false);
    expect(fake.deletedKeys).toEqual([]);
    expect(fake.keys()).toHaveLength(3);
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ planned: 3, limit: 2 }),
    );
  });

  it("purges all deleted prefixes when their count equals the limit", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);
    seedObject(GONE_TWO);

    await dispatch({ maxOrganizationsPerRun: 2 });

    expect(fake.keys()).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("does not count ignored prefixes against the limit", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);
    seedObject("not-an-id");
    seedObject(UPPER_CASE);

    await dispatch({ maxOrganizationsPerRun: 1 });

    expect(fake.keys()).toEqual([
      `orgs/${UPPER_CASE}/a.txt`,
      "orgs/not-an-id/a.txt",
    ]);
  });
});

describe("dispatchOrphanCleanup storage scope", () => {
  it("purges every namespace of a deleted organization and leaves existing organizations, global objects and foreign prefixes", async () => {
    addOrganization(ALIVE);
    fake.seed(`orgs/${GONE}/editor-image/a.png`, OLD);
    fake.seed(`orgs/${GONE}/exports/r.csv`, OLD);
    fake.seed(`orgs/${ALIVE}/editor-image/a.png`, OLD);
    fake.seed("global/avatars/u1.png", OLD);
    fake.seed("orgs/not-an-id/editor-image/a.png", OLD);

    await dispatch();

    expect(fake.keys()).toEqual([
      "global/avatars/u1.png",
      `orgs/${ALIVE}/editor-image/a.png`,
      "orgs/not-an-id/editor-image/a.png",
    ]);
  });

  it("runs the sweep of deleted organizations inside withoutStorageScope with a reason", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);

    await dispatch();

    expect([...new Set(fake.reasons)]).toEqual([
      "uploads: sweep storage of deleted organizations",
    ]);
  });

  it("does not leave the storage scope at all when purging is disabled", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);

    await dispatch({ purgeDeletedOrganizations: false });

    expect(fake.reasons).toEqual([]);
    expect(fake.keys()).toEqual([`orgs/${GONE}/a.txt`]);
  });
});
