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

import {
  createInMemoryStorage,
  useInMemoryStorage,
} from "@/features/storage/testing";
import { JobFailure } from "@/shared/lib/jobs";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { dispatchOrphanCleanup } from "../dispatch-orphan-cleanup";

const ALIVE = "01a27925-0900-7000-8000-00000000a001";
const ALIVE_TWO = "01a27925-0900-7000-8000-00000000a002";
const GONE = "01a27925-0900-7000-8000-00000000d001";
const GONE_TWO = "01a27925-0900-7000-8000-00000000d002";
const GONE_THREE = "01a27925-0900-7000-8000-00000000d003";
const LOWER_CASE_V7 = "01a27925-0900-7000-8000-000000000000";
const UPPER_CASE_V7 = "01A27925-0900-7000-8000-000000000001";
const CUID = "clx0d9k2b0000abcd12345678";
const TEST_ID_V8 = "87590a0b-b019-8fe3-a98a-a0a463001a0d";
const UUID_V4 = "3f1c2b4a-9d8e-4c7b-a6f5-0e1d2c3b4a59";
const UUID_THEN_JUNK = "01a27925-0900-7000-8000-000000000000-tail";
const JUNK_THEN_UUID = "_01a27925-0900-7000-8000-000000000000";
const UUID_WITHOUT_HYPHENS = "01a2792509007000800000000000d001";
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
    seedObject(UPPER_CASE_V7);

    await dispatch();

    expect(fake.keys()).toEqual([
      "orgs/01A27925-0900-7000-8000-000000000001/a.txt",
      "orgs/01a27925-0900-7000-8000-00000000a001/a.txt",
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

  it("purges a file that is listed only behind an empty page", async () => {
    const storage = createInMemoryStorage();
    const listAll = storage.list.bind(storage);
    let listings = 0;
    storage.list = async (prefix, options) => {
      listings += 1;
      if (listings > 5) {
        throw new Error("the test stopped an endless loop");
      }
      return options?.cursor === "second"
        ? listAll(prefix)
        : { items: [], cursor: "second" };
    };
    fake.close();
    fake.open(useInMemoryStorage(storage));
    addOrganization(ALIVE);
    seedObject(GONE);

    await dispatch();

    expect(fake.deletedKeys).toEqual([`orgs/${GONE}/a.txt`]);
    expect(fake.keys()).toEqual([]);
  });

  it("treats only lower-case UUID prefixes as organization ids", async () => {
    addOrganization(ALIVE);
    seedObject(LOWER_CASE_V7);
    seedObject(CUID);
    seedObject("not-an-id");
    seedObject(UPPER_CASE_V7);

    await dispatch();

    expect(fake.keys()).toEqual([
      "orgs/01A27925-0900-7000-8000-000000000001/a.txt",
      "orgs/clx0d9k2b0000abcd12345678/a.txt",
      "orgs/not-an-id/a.txt",
    ]);
    expect(fake.deletedKeys).toEqual([
      "orgs/01a27925-0900-7000-8000-000000000000/a.txt",
    ]);
  });

  it("counts exactly one organization id from the mixed listing against the limit", async () => {
    addOrganization(ALIVE);
    seedObject(LOWER_CASE_V7);
    seedObject(CUID);
    seedObject("not-an-id");
    seedObject(UPPER_CASE_V7);

    await dispatch({ maxOrganizationsPerRun: 1 });

    expect(fake.deletedKeys).toEqual([
      "orgs/01a27925-0900-7000-8000-000000000000/a.txt",
    ]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("purges prefixes of any UUID version, including test ids and v4", async () => {
    addOrganization(ALIVE);
    seedObject(TEST_ID_V8);
    seedObject(UUID_V4);

    await dispatch();

    expect(fake.keys()).toEqual([]);
  });

  it("ignores prefixes that only contain a UUID or drop its hyphens", async () => {
    addOrganization(ALIVE);
    seedObject(UUID_THEN_JUNK);
    seedObject(JUNK_THEN_UUID);
    seedObject(UUID_WITHOUT_HYPHENS);

    await dispatch();

    expect(fake.keys()).toEqual([
      "orgs/01a27925-0900-7000-8000-000000000000-tail/a.txt",
      "orgs/01a2792509007000800000000000d001/a.txt",
      "orgs/_01a27925-0900-7000-8000-000000000000/a.txt",
    ]);
    expect(fake.deletedKeys).toEqual([]);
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
    seedObject(UPPER_CASE_V7);
    seedObject(CUID);

    await dispatch({ maxOrganizationsPerRun: 1 });

    expect(fake.keys()).toEqual([
      "orgs/01A27925-0900-7000-8000-000000000001/a.txt",
      "orgs/clx0d9k2b0000abcd12345678/a.txt",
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

    expect(fake.reasons).toContain(
      "uploads: sweep storage of deleted organizations",
    );
    expect(fake.keys()).toEqual([]);
  });

  it("leaves the storage scope only for the unfinished writes when purging is disabled", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);

    await dispatch({ purgeDeletedOrganizations: false });

    expect(fake.reasons).not.toContain(
      "uploads: sweep storage of deleted organizations",
    );
    expect(fake.reasons).toHaveLength(1);
    expect(fake.listPrefixesCalls).toEqual([]);
    expect(fake.deletedKeys).toEqual([]);
    expect(fake.keys()).toEqual([`orgs/${GONE}/a.txt`]);
  });
});

describe("dispatchOrphanCleanup unfinished writes", () => {
  const RUN_AT = new Date("2026-12-25T03:30:00.000Z");
  const A_DAY_BEFORE = new Date("2026-12-24T03:30:00.000Z");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: RUN_AT });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["purging is on", { purgeDeletedOrganizations: true }],
    ["purging is off", { purgeDeletedOrganizations: false }],
    ["objects get one hour of grace", { graceHours: 1 }],
    ["objects get a year of grace", { graceHours: 8760 }],
  ])("removes those older than 24 hours once when %s", async (_, overrides) => {
    addOrganization(ALIVE);
    addOrganization(ALIVE_TWO);

    await dispatch(overrides);

    expect(fake.staleWriteLimits).toEqual([A_DAY_BEFORE]);
  });

  it("removes them without any organization in the database", async () => {
    await dispatch();

    expect(fake.staleWriteLimits).toEqual([A_DAY_BEFORE]);
  });

  it("removes them also when the purge stops at its limit", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);
    seedObject(GONE_TWO);

    await expect(dispatch({ maxOrganizationsPerRun: 1 })).rejects.toThrow(
      JobFailure,
    );

    expect(fake.staleWriteLimits).toEqual([A_DAY_BEFORE]);
    expect(fake.deletedKeys).toEqual([]);
  });

  it("removes them before it looks for deleted organizations", async () => {
    addOrganization(ALIVE);
    seedObject(GONE);
    const removalsBeforeTheListing: number[] = [];
    fake.hooks.afterListPrefixes = () => {
      removalsBeforeTheListing.push(fake.staleWriteLimits.length);
    };

    await dispatch();

    expect(removalsBeforeTheListing[0]).toBe(1);
    expect(fake.staleWriteLimits).toEqual([A_DAY_BEFORE]);
    expect(fake.keys()).toEqual([]);
  });

  const countsLogged = () =>
    logger.info.mock.calls.map(([, details]) =>
      Object.values((details ?? {}) as Record<string, unknown>),
    );

  it.each([1, 3])("logs once that it removed %d", async (removed) => {
    addOrganization(ALIVE);
    fake.staleWrites.removed = removed;

    await dispatch();

    expect(logger.info.mock.calls).toEqual([
      ["Deleted unfinished writes", { deleted: removed }],
    ]);
  });

  it("logs the removed writes also when purging is off", async () => {
    fake.staleWrites.removed = 3;

    await dispatch({ purgeDeletedOrganizations: false });

    expect(countsLogged()).toEqual([[3]]);
  });

  it("logs nothing when it removed none", async () => {
    addOrganization(ALIVE);

    await dispatch();

    expect(logger.info).not.toHaveBeenCalled();
  });

  it("still purges deleted organizations when the removal fails, and then fails with its error", async () => {
    const refused = new Error("the disk refused");
    addOrganization(ALIVE);
    seedObject(ALIVE);
    seedObject(GONE);
    fake.staleWrites.failure = refused;

    const failure = await dispatch().catch((error: unknown) => error);

    expect(failure).toBe(refused);
    expect(fake.keys()).toEqual([`orgs/${ALIVE}/a.txt`]);
    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });

  it("fails with the error of the removal also when the purge stops at its limit", async () => {
    const refused = new Error("the disk refused");
    addOrganization(ALIVE);
    seedObject(GONE);
    seedObject(GONE_TWO);
    fake.staleWrites.failure = refused;

    const failure = await dispatch({ maxOrganizationsPerRun: 1 }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBe(refused);
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ planned: 2, limit: 1 }),
    );
    expect(fake.deletedKeys).toEqual([]);
  });

  it("fails with the error of the removal when purging is off", async () => {
    const refused = new Error("the disk refused");
    fake.staleWrites.failure = refused;

    const failure = await dispatch({ purgeDeletedOrganizations: false }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBe(refused);
  });
});
