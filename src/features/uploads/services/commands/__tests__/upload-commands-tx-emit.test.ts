// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const UPLOAD_ID = "11111111-1111-4111-8111-111111111111";
const OWN_KEY = "orgs/org-1/editor-image/own.jpg";

const {
  findFirst,
  deleteMany,
  txFake,
  prismaFake,
  enqueue,
  mockDeleteObject,
  mockTrackAudit,
  mockLogger,
  keyCheck,
  timeline,
} = vi.hoisted(() => {
  const timeline: string[] = [];
  const findFirst = vi.fn();
  const deleteMany = vi.fn<
    (args: { where: unknown }) => Promise<{ count: number }>
  >(async () => {
    timeline.push("delete row");
    return { count: 1 };
  });
  const txFake = { upload: { findFirst, deleteMany } };
  const prismaFake = {
    upload: { findFirst },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      timeline.push("begin");
      const result = await work(txFake);
      timeline.push("commit");
      return result;
    },
  };
  return {
    findFirst,
    deleteMany,
    txFake,
    prismaFake,
    enqueue: vi.fn(),
    mockDeleteObject: vi.fn(),
    mockTrackAudit: vi.fn(),
    mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    keyCheck: { failure: null as Error | null },
    timeline,
  };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: async () => ({
    userId: "user-1",
    organizationId: "org-1",
    orgRole: "member",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
  }),
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/features/storage/api", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/features/storage/api")>();
  return {
    ...original,
    deleteObject: mockDeleteObject,
    assertKeyInScope: (
      ...args: Parameters<typeof original.assertKeyInScope>
    ) => {
      if (keyCheck.failure !== null) {
        throw keyCheck.failure;
      }
      original.assertKeyInScope(...args);
    },
  };
});
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } = await import("./uploads-intl-fixture");
  return createUploadsIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules.generated", () => ({
  modules: [{ key: "uploads", nav: [], routePrefixes: [] }],
}));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleEvents: [
      {
        module: "uploads",
        value: { "uploads.deleted": z.object({ uploadId: z.string() }) },
      },
    ],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "organization",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [{ enqueue }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "uploads.deleted": [
            { id: "probe.plain", run: () => void timeline.push("plain") },
            {
              id: "probe.queued",
              queued: {
                job: "probe.record",
                payload: (event: { payload: { uploadId: string } }) => ({
                  subject: event.payload.uploadId,
                }),
              },
            },
          ],
        },
      },
    ],
  };
});

import { deleteUploadCommand } from "../upload-commands";

const FAILED = {
  success: false,
  code: "uploads.delete-failed",
  error: "Could not delete the file",
};

function storedKey(key: string): void {
  findFirst.mockResolvedValue({
    id: UPLOAD_ID,
    organizationId: "org-1",
    uploadedById: "user-1",
    key,
    fileName: "own.jpg",
    purpose: "editor-image",
    size: 10,
  });
}

beforeEach(() => {
  timeline.length = 0;
  storedKey(OWN_KEY);
  deleteMany.mockClear();
  mockTrackAudit.mockReset();
  mockLogger.error.mockReset();
  keyCheck.failure = null;
  mockDeleteObject.mockReset();
  mockDeleteObject.mockImplementation(async () => {
    timeline.push("delete object");
  });
  enqueue.mockReset();
  enqueue.mockImplementation(async () => {
    timeline.push("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
});

describe("deleteUploadCommand: the queued subscriber joins the transaction of the delete", () => {
  it("deletes the row and enqueues in one transaction, then deletes the object, then runs the plain subscriber", async () => {
    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual({ success: true });
    expect(timeline).toEqual([
      "begin",
      "delete row",
      "enqueue",
      "commit",
      "delete object",
      "plain",
    ]);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      organizationId: "org-1",
      envelope: { payload: { subject: UPLOAD_ID } },
    });
    expect(enqueue.mock.calls[0]?.[1]?.tx).toBe(txFake);
    expect(deleteMany.mock.calls).toEqual([
      [{ where: { id: UPLOAD_ID, organizationId: "org-1" } }],
    ]);
  });

  it("a failing enqueue fails the command and touches neither the object nor the audit log", async () => {
    enqueue.mockRejectedValue(new Error("insert failed"));

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual(FAILED);
    expect(timeline).toEqual(["begin", "delete row"]);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it.each([
    ["another organization", "orgs/org-2/editor-image/own.jpg"],
    ["the global scope", "global/editor-image/own.jpg"],
    ["no valid scope", "own.jpg"],
  ])(
    "a stored key of %s fails before any transaction starts",
    async (_case, key) => {
      storedKey(key);

      const result = await deleteUploadCommand({ id: UPLOAD_ID });

      expect(result).toEqual(FAILED);
      expect(timeline).toEqual([]);
      expect(enqueue).not.toHaveBeenCalled();
      expect(mockDeleteObject).not.toHaveBeenCalled();
    },
  );

  it("an unexpected error of the key check is reported as itself, not as a rejected key, and changes nothing", async () => {
    const failure = new Error("key check crashed");
    keyCheck.failure = failure;

    const result = await deleteUploadCommand({ id: UPLOAD_ID });

    expect(result).toEqual(FAILED);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).not.toHaveBeenCalledWith(
      "upload key rejected by storage scope",
      expect.anything(),
    );
    expect(mockLogger.error.mock.calls[0]?.[1]?.err).toBe(failure);
    expect(timeline).toEqual([]);
    expect(deleteMany).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });
});
