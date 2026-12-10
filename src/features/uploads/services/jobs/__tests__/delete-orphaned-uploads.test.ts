// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { fake, uploadRows, findMany, logger, registry } = await vi.hoisted(
  async () => ({
    fake: (await import("./storage-recorder")).createStorageRecorder(),
    uploadRows: [] as { organizationId: string; key: string }[],
    findMany: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    registry: {
      modules: [] as {
        key: string;
        nav: never[];
        routePrefixes: never[];
        uploadPurposes?: {
          key: string;
          mimeTypes: string[];
          maxBytes: number;
          visibility: "public" | "organization";
        }[];
      }[],
    },
  }),
);

vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/modules.data.generated", () => ({ modules: registry.modules }));
vi.mock("@/features/storage/api", async (importOriginal) =>
  fake.storageApi(
    await importOriginal<typeof import("@/features/storage/api")>(),
  ),
);
vi.mock("@/shared/lib/prisma", () => ({ prisma: { upload: { findMany } } }));
vi.mock("@/shared/lib/logger", () => ({ logger }));

import { useInMemoryStorage } from "@/features/storage/testing";
import { JobFailure } from "@/shared/lib/jobs";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { deleteOrphanedUploads } from "../delete-orphaned-uploads";

interface FindArgs {
  where: { organizationId?: string; key?: { in: string[] } };
}

const EDITOR_IMAGE = {
  key: "editor-image",
  mimeTypes: ["image/png"],
  maxBytes: 1024,
  visibility: "public" as const,
};

const ENQUEUED_AT = new Date("2026-06-02T12:00:00.000Z");
const ORG = "aaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_ORG = "bbbbbbbbbbbbbbbbbbbbbbbb";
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
  registry.modules.splice(
    0,
    registry.modules.length,
    {
      key: "storage",
      nav: [],
      routePrefixes: [],
    },
    {
      key: "uploads",
      nav: [],
      routePrefixes: [],
      uploadPurposes: [EDITOR_IMAGE],
    },
  );
  fake.open(useInMemoryStorage());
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

afterEach(() => {
  fake.close();
});

describe("deleteOrphanedUploads grace period", () => {
  it("deletes an object without a row that is 25 hours old at grace 24", async () => {
    fake.seed(`orgs/${ORG}/editor-image/a.txt`, OLD);

    await run(24);

    expect(fake.keys()).toEqual([]);
  });

  it("keeps an object without a row that is 23 hours old at grace 24", async () => {
    fake.seed(`orgs/${ORG}/editor-image/a.txt`, SLIGHTLY_YOUNG);

    await run(24);

    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/a.txt`]);
  });

  it("keeps an object that is exactly 24 hours old at grace 24", async () => {
    fake.seed(`orgs/${ORG}/editor-image/a.txt`, EXACTLY_GRACE);

    await run(24);

    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/a.txt`]);
  });

  it("deletes an object that is one millisecond past the grace period", async () => {
    fake.seed(`orgs/${ORG}/editor-image/a.txt`, JUST_OVER_GRACE);

    await run(24);

    expect(fake.keys()).toEqual([]);
  });

  it("uses the graceHours of the payload", async () => {
    fake.seed(`orgs/${ORG}/editor-image/a.txt`, OLD);

    await run(48);

    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/a.txt`]);
  });

  it("measures the grace period from enqueuedAt", async () => {
    fake.seed(
      `orgs/${ORG}/editor-image/a.txt`,
      new Date("2026-06-04T11:00:00.000Z"),
    );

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
    fake.seed(`orgs/${ORG}/editor-image/kept.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/orphan.txt`, OLD);
    uploadRows.push({
      organizationId: ORG,
      key: `orgs/${ORG}/editor-image/kept.txt`,
    });

    await run();

    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/kept.txt`]);
  });

  it("deletes an old object whose key has an Upload row only in another organization", async () => {
    fake.seed(`orgs/${ORG}/editor-image/shared.txt`, OLD);
    uploadRows.push({
      organizationId: OTHER_ORG,
      key: `orgs/${ORG}/editor-image/shared.txt`,
    });

    await run();

    expect(fake.keys()).toEqual([]);
  });
});

describe("deleteOrphanedUploads scope", () => {
  it("lists only the declared purpose namespace of the organization and leaves a longer sibling organization alone", async () => {
    fake.seed(`orgs/${ORG}/editor-image/a.txt`, OLD);
    fake.seed(`orgs/${ORG}b/editor-image/b.txt`, OLD);
    fake.seed(`orgs/${OTHER_ORG}/editor-image/c.txt`, OLD);

    await run();

    expect(fake.keys()).toEqual([
      `orgs/${ORG}b/editor-image/b.txt`,
      `orgs/${OTHER_ORG}/editor-image/c.txt`,
    ]);
    expect(fake.listCalls.map((call) => call.scope)).toEqual([
      { kind: "organization", organizationId: ORG },
    ]);
    expect(fake.listCalls.map((call) => call.namespace)).toEqual([
      "editor-image",
    ]);
  });

  it("walks every page of the listing", async () => {
    for (const name of ["1", "2", "3", "4", "5"]) {
      fake.seed(`orgs/${ORG}/editor-image/${name}.txt`, OLD);
    }
    uploadRows.push({
      organizationId: ORG,
      key: `orgs/${ORG}/editor-image/3.txt`,
    });

    await run();

    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/3.txt`]);
  });

  it("throws and touches nothing without an organization in the context", async () => {
    fake.seed(`orgs/${ORG}/editor-image/a.txt`, OLD);

    await expect(
      deleteOrphanedUploads(
        { graceHours: 24, maxObjectsPerRun: 100 },
        createTestJobContext({ enqueuedAt: ENQUEUED_AT }),
      ),
    ).rejects.toThrow();

    expect(fake.listCalls).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/a.txt`]);
  });
});

describe("deleteOrphanedUploads circuit breaker", () => {
  it("deletes nothing and fails without retry when planned deletions exceed the limit", async () => {
    fake.seed(`orgs/${ORG}/editor-image/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/2.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/3.txt`, OLD);

    const failure = await run(24, 2).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(JobFailure);
    expect((failure as JobFailure).retryable).toBe(false);
    expect(fake.keys()).toEqual([
      `orgs/${ORG}/editor-image/1.txt`,
      `orgs/${ORG}/editor-image/2.txt`,
      `orgs/${ORG}/editor-image/3.txt`,
    ]);
    expect(fake.deletedKeys).toEqual([]);
    expect(logger.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ organizationId: ORG, planned: 3, limit: 2 }),
    );
  });

  it("deletes nothing when the planned deletions spread over several pages exceed the limit", async () => {
    fake.seed(`orgs/${ORG}/editor-image/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/2.txt`, SLIGHTLY_YOUNG);
    fake.seed(`orgs/${ORG}/editor-image/3.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/4.txt`, SLIGHTLY_YOUNG);
    fake.seed(`orgs/${ORG}/editor-image/5.txt`, OLD);

    await expect(run(24, 2)).rejects.toBeInstanceOf(JobFailure);

    expect(fake.deletedKeys).toEqual([]);
    expect(fake.keys()).toHaveLength(5);
  });

  it("deletes everything when the planned deletions equal the limit", async () => {
    fake.seed(`orgs/${ORG}/editor-image/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/2.txt`, OLD);

    await run(24, 2);

    expect(fake.keys()).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("does not count kept objects against the limit", async () => {
    fake.seed(`orgs/${ORG}/editor-image/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/2.txt`, SLIGHTLY_YOUNG);
    fake.seed(`orgs/${ORG}/editor-image/3.txt`, EXACTLY_GRACE);
    fake.seed(`orgs/${ORG}/editor-image/4.txt`, OLD);
    uploadRows.push({
      organizationId: ORG,
      key: `orgs/${ORG}/editor-image/4.txt`,
    });

    await run(24, 1);

    expect(fake.keys()).toEqual([
      `orgs/${ORG}/editor-image/2.txt`,
      `orgs/${ORG}/editor-image/3.txt`,
      `orgs/${ORG}/editor-image/4.txt`,
    ]);
  });
});

describe("deleteOrphanedUploads logging", () => {
  it("logs the organization and the number of deleted objects", async () => {
    fake.seed(`orgs/${ORG}/editor-image/1.txt`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/2.txt`, OLD);

    await run();

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(expect.any(String), {
      organizationId: ORG,
      deleted: 2,
    });
  });

  it("logs no info entry when nothing was deleted", async () => {
    fake.seed(`orgs/${ORG}/editor-image/1.txt`, SLIGHTLY_YOUNG);

    await run();

    expect(logger.info).not.toHaveBeenCalled();
  });
});

describe("deleteOrphanedUploads cancellation", () => {
  it("deletes nothing and rejects when the signal is already aborted", async () => {
    fake.seed(`orgs/${ORG}/editor-image/1.txt`, OLD);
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

    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/1.txt`]);
  });
});

describe("deleteOrphanedUploads purpose namespaces", () => {
  it("deletes only the orphan in a declared purpose and leaves a namespace no purpose declares, another organization and a global object", async () => {
    fake.seed(`orgs/${ORG}/editor-image/old.png`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/kept.png`, OLD);
    fake.seed(`orgs/${ORG}/exports/report.csv`, OLD);
    fake.seed(`orgs/${OTHER_ORG}/editor-image/old.png`, OLD);
    fake.seed("global/avatars/u1.png", OLD);
    uploadRows.push({
      organizationId: ORG,
      key: `orgs/${ORG}/editor-image/kept.png`,
    });

    await run();

    expect(fake.deletedKeys).toEqual([`orgs/${ORG}/editor-image/old.png`]);
    expect(fake.keys()).toEqual([
      "global/avatars/u1.png",
      `orgs/${ORG}/editor-image/kept.png`,
      `orgs/${ORG}/exports/report.csv`,
      `orgs/${OTHER_ORG}/editor-image/old.png`,
    ]);
  });

  it("covers the purposes of a second module and lists exactly the declared namespaces", async () => {
    registry.modules.push({
      key: "invoices",
      nav: [],
      routePrefixes: [],
      uploadPurposes: [
        {
          key: "invoice-scan",
          mimeTypes: ["application/pdf"],
          maxBytes: 1024,
          visibility: "organization",
        },
      ],
    });
    fake.seed(`orgs/${ORG}/invoice-scan/old.pdf`, OLD);
    fake.seed(`orgs/${ORG}/exports/report.csv`, OLD);

    await run();

    expect(fake.keys()).toEqual([`orgs/${ORG}/exports/report.csv`]);
    expect(
      [...new Set(fake.listCalls.map((call) => call.namespace))].sort(),
    ).toEqual(["editor-image", "invoice-scan"]);
  });

  it("does not let a purpose match a namespace that merely starts with its key", async () => {
    registry.modules.splice(1, 1, {
      key: "uploads",
      nav: [],
      routePrefixes: [],
      uploadPurposes: [{ ...EDITOR_IMAGE, key: "editor" }],
    });
    fake.seed(`orgs/${ORG}/editor/old.png`, OLD);
    fake.seed(`orgs/${ORG}/editor-image/old.png`, OLD);

    await run();

    expect(fake.keys()).toEqual([`orgs/${ORG}/editor-image/old.png`]);
  });

  it("neither lists a nonconforming purpose key nor fails because of it", async () => {
    registry.modules.push({
      key: "legacy",
      nav: [],
      routePrefixes: [],
      uploadPurposes: [{ ...EDITOR_IMAGE, key: "profile_image" }],
    });
    fake.seed(`orgs/${ORG}/editor-image/old.png`, OLD);
    fake.seed(`orgs/${ORG}/profile_image/old.png`, OLD);

    await run();

    expect(fake.keys()).toEqual([`orgs/${ORG}/profile_image/old.png`]);
    expect(fake.listCalls.map((call) => call.namespace)).not.toContain(
      "profile_image",
    );
  });
});
