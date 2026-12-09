// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryStorage } from "./in-memory-storage";

const { storage, uploadRows, findMany, logger } = vi.hoisted(() => ({
  storage: { current: null as null | ReturnType<typeof createInMemoryStorage> },
  uploadRows: [] as { organizationId: string; key: string }[],
  findMany: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/features/storage/services/storage", () => ({
  listObjects: (prefix: string, cursor?: string) =>
    storage.current!.listObjects(prefix, cursor),
  listObjectPrefixes: (prefix: string, cursor?: string) =>
    storage.current!.listObjectPrefixes(prefix, cursor),
  deleteObject: (key: string) => storage.current!.deleteObject(key),
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: { upload: { findMany } } }));
vi.mock("@/shared/lib/logger", () => ({ logger }));

import { JobFailure } from "@/shared/lib/jobs";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { deleteOrphanedUploads } from "../delete-orphaned-uploads";

interface FindArgs {
  where: { organizationId?: string; key?: { in: string[] } };
}

const fake = createInMemoryStorage();
storage.current = fake;

const ENQUEUED_AT = new Date("2026-06-02T12:00:00.000Z");
const ORG = "org-a";
const OLD = new Date("2026-06-01T11:00:00.000Z");
const SLIGHTLY_YOUNG = new Date("2026-06-01T13:00:00.000Z");
const EXACTLY_GRACE = new Date("2026-06-01T12:00:00.000Z");
const JUST_OVER_GRACE = new Date("2026-06-01T11:59:59.999Z");

function context(organizationId: string | undefined = ORG) {
  return createTestJobContext({ organizationId, enqueuedAt: ENQUEUED_AT });
}

function run(graceHours = 24, maxObjectsPerRun = 100, organizationId = ORG) {
  return deleteOrphanedUploads(
    { graceHours, maxObjectsPerRun },
    context(organizationId),
  );
}

beforeEach(() => {
  fake.reset();
  uploadRows.length = 0;
  findMany.mockReset();
  findMany.mockImplementation(async (args: FindArgs) =>
    uploadRows
      .filter(
        (row) =>
          args.where.organizationId === undefined ||
          row.organizationId === args.where.organizationId,
      )
      .filter(
        (row) =>
          args.where.key === undefined || args.where.key.in.includes(row.key),
      )
      .map((row) => ({ key: row.key })),
  );
  logger.info.mockReset();
  logger.error.mockReset();
});

describe("deleteOrphanedUploads grace period", () => {
  it("deletes an object without a row that is 25 hours old at grace 24", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, OLD);

    await run(24);

    expect(fake.keys()).toEqual([]);
  });

  it("keeps an object without a row that is 23 hours old at grace 24", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, SLIGHTLY_YOUNG);

    await run(24);

    expect(fake.keys()).toEqual([`orgs/${ORG}/a.txt`]);
  });

  it("keeps an object that is exactly 24 hours old at grace 24", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, EXACTLY_GRACE);

    await run(24);

    expect(fake.keys()).toEqual([`orgs/${ORG}/a.txt`]);
  });

  it("deletes an object that is one millisecond past the grace period", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, JUST_OVER_GRACE);

    await run(24);

    expect(fake.keys()).toEqual([]);
  });

  it("uses the graceHours of the payload", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, OLD);

    await run(48);

    expect(fake.keys()).toEqual([`orgs/${ORG}/a.txt`]);
  });

  it("measures the grace period from enqueuedAt", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, new Date("2026-06-04T11:00:00.000Z"));

    await deleteOrphanedUploads(
      { graceHours: 24, maxObjectsPerRun: 100 },
      createTestJobContext({
        organizationId: ORG,
        enqueuedAt: new Date("2026-06-05T12:00:00.000Z"),
      }),
    );

    expect(fake.keys()).toEqual([]);
  });
});

describe("deleteOrphanedUploads upload rows", () => {
  it("keeps an old object that has an Upload row in the organization", async () => {
    fake.seed(`orgs/${ORG}/kept.txt`, OLD);
    fake.seed(`orgs/${ORG}/orphan.txt`, OLD);
    uploadRows.push({ organizationId: ORG, key: `orgs/${ORG}/kept.txt` });

    await run();

    expect(fake.keys()).toEqual([`orgs/${ORG}/kept.txt`]);
  });

  it("deletes an old object whose key has an Upload row only in another organization", async () => {
    fake.seed(`orgs/${ORG}/shared.txt`, OLD);
    uploadRows.push({
      organizationId: "org-b",
      key: `orgs/${ORG}/shared.txt`,
    });

    await run();

    expect(fake.keys()).toEqual([]);
  });
});

describe("deleteOrphanedUploads scope", () => {
  it("lists only the organization prefix with a trailing slash", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, OLD);
    fake.seed("orgs/org-ab/b.txt", OLD);
    fake.seed("orgs/org-b/c.txt", OLD);

    await run();

    expect(fake.keys()).toEqual(["orgs/org-ab/b.txt", "orgs/org-b/c.txt"]);
    expect([...new Set(fake.listCalls.map((call) => call.prefix))]).toEqual([
      "orgs/org-a/",
    ]);
  });

  it("walks every page of the listing", async () => {
    for (const name of ["1", "2", "3", "4", "5"]) {
      fake.seed(`orgs/${ORG}/${name}.txt`, OLD);
    }
    uploadRows.push({ organizationId: ORG, key: `orgs/${ORG}/3.txt` });

    await run();

    expect(fake.keys()).toEqual([`orgs/${ORG}/3.txt`]);
  });

  it("throws and touches nothing without an organization in the context", async () => {
    fake.seed(`orgs/${ORG}/a.txt`, OLD);

    await expect(
      deleteOrphanedUploads(
        { graceHours: 24, maxObjectsPerRun: 100 },
        createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
      ),
    ).rejects.toThrow();

    expect(fake.listCalls).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
    expect(fake.keys()).toEqual([`orgs/${ORG}/a.txt`]);
  });
});

describe("deleteOrphanedUploads circuit breaker", () => {
  it("deletes nothing and fails without retry when planned deletions exceed the limit", async () => {
    fake.seed(`orgs/${ORG}/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/2.txt`, OLD);
    fake.seed(`orgs/${ORG}/3.txt`, OLD);

    const failure = await run(24, 2).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(JobFailure);
    expect((failure as JobFailure).retryable).toBe(false);
    expect(fake.keys()).toEqual([
      `orgs/${ORG}/1.txt`,
      `orgs/${ORG}/2.txt`,
      `orgs/${ORG}/3.txt`,
    ]);
    expect(fake.deletedKeys).toEqual([]);
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ organizationId: ORG, planned: 3, limit: 2 }),
    );
  });

  it("deletes nothing when the planned deletions spread over several pages exceed the limit", async () => {
    fake.seed(`orgs/${ORG}/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/2.txt`, SLIGHTLY_YOUNG);
    fake.seed(`orgs/${ORG}/3.txt`, OLD);
    fake.seed(`orgs/${ORG}/4.txt`, SLIGHTLY_YOUNG);
    fake.seed(`orgs/${ORG}/5.txt`, OLD);

    await expect(run(24, 2)).rejects.toBeInstanceOf(JobFailure);

    expect(fake.deletedKeys).toEqual([]);
    expect(fake.keys()).toHaveLength(5);
  });

  it("deletes everything when the planned deletions equal the limit", async () => {
    fake.seed(`orgs/${ORG}/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/2.txt`, OLD);

    await run(24, 2);

    expect(fake.keys()).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("does not count kept objects against the limit", async () => {
    fake.seed(`orgs/${ORG}/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/2.txt`, SLIGHTLY_YOUNG);
    fake.seed(`orgs/${ORG}/3.txt`, EXACTLY_GRACE);
    fake.seed(`orgs/${ORG}/4.txt`, OLD);
    uploadRows.push({ organizationId: ORG, key: `orgs/${ORG}/4.txt` });

    await run(24, 1);

    expect(fake.keys()).toEqual([
      `orgs/${ORG}/2.txt`,
      `orgs/${ORG}/3.txt`,
      `orgs/${ORG}/4.txt`,
    ]);
  });
});

describe("deleteOrphanedUploads logging", () => {
  it("logs the organization and the number of deleted objects", async () => {
    fake.seed(`orgs/${ORG}/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/2.txt`, OLD);

    await run();

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(expect.any(String), {
      organizationId: "org-a",
      deleted: 2,
    });
  });

  it("logs no info entry when nothing was deleted", async () => {
    fake.seed(`orgs/${ORG}/1.txt`, SLIGHTLY_YOUNG);

    await run();

    expect(logger.info).not.toHaveBeenCalled();
  });
});

describe("deleteOrphanedUploads cancellation", () => {
  it("deletes nothing and rejects when the signal is already aborted", async () => {
    fake.seed(`orgs/${ORG}/1.txt`, OLD);
    const controller = new AbortController();
    controller.abort();
    const ctx = {
      ...createTestJobContext({
        organizationId: ORG,
        enqueuedAt: ENQUEUED_AT,
      }),
      signal: controller.signal,
    };

    await expect(
      deleteOrphanedUploads({ graceHours: 24, maxObjectsPerRun: 100 }, ctx),
    ).rejects.toThrow();

    expect(fake.keys()).toEqual([`orgs/${ORG}/1.txt`]);
  });
});
