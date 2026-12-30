// @vitest-environment node
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  txFake,
  prismaFake,
  createRow,
  enqueue,
  mockReadOrgContext,
  mockPutObject,
  mockDeleteObject,
  mockTrackAudit,
  mockLogger,
  subscriber,
  timeline,
} = vi.hoisted(() => {
  const timeline: string[] = [];
  const createRow = vi.fn();
  const txFake = { upload: { create: createRow } };
  return {
    txFake,
    createRow,
    prismaFake: {
      upload: { create: createRow },
      $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
        timeline.push("begin");
        const result = await work(txFake);
        timeline.push("commit");
        return result;
      },
    },
    enqueue: vi.fn(),
    mockReadOrgContext: vi.fn(),
    mockPutObject: vi.fn(),
    mockDeleteObject: vi.fn(),
    mockTrackAudit: vi.fn(),
    mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
    subscriber: { received: [] as unknown[], failure: null as Error | null },
    timeline,
  };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/auth/api-org-context", () => ({
  readOrgContextForApi: mockReadOrgContext,
}));
vi.mock("@/features/storage/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/storage/api")>()),
  putObject: mockPutObject,
  deleteObject: mockDeleteObject,
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } = await import("./uploads-intl-fixture");
  return createUploadsIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/modules.data.generated", () => ({
  modules: [
    {
      key: "uploads",
      nav: [],
      routePrefixes: [],
      uploadPurposes: [
        {
          key: "scan",
          mimeTypes: ["image/png"],
          maxBytes: 5 * 1024 * 1024,
          visibility: "organization",
        },
      ],
    },
  ],
}));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  const { events } = await import("@/features/uploads/events");
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleEvents: [{ module: "uploads", value: events }],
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
          "uploads.created": [
            {
              id: "probe.plain",
              run: (event: unknown) => {
                timeline.push("plain");
                subscriber.received.push(event);
                if (subscriber.failure !== null) {
                  throw subscriber.failure;
                }
              },
            },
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

import { createUpload } from "../create-upload";

async function scanForm(extra: Record<string, string> = {}): Promise<FormData> {
  const png = await sharp({
    create: {
      width: 4,
      height: 3,
      channels: 3,
      background: { r: 10, g: 120, b: 200 },
    },
  })
    .png()
    .toBuffer();

  const form = new FormData();
  form.set("file", new File([new Uint8Array(png)], "private-name.png"));
  form.set("purpose", "scan");
  for (const [name, value] of Object.entries(extra)) {
    form.set(name, value);
  }
  return form;
}

function signIn(context: { orgRole: string; serviceMode: boolean }): void {
  mockReadOrgContext.mockResolvedValue({
    ok: true,
    context: {
      userId: "user-1",
      organizationId: "org-1",
      userRole: context.serviceMode ? "superadmin" : "user",
      impersonatedBy: null,
      timezone: "UTC",
      ...context,
    },
  });
}

beforeEach(() => {
  timeline.length = 0;
  subscriber.received.length = 0;
  subscriber.failure = null;
  signIn({ orgRole: "member", serviceMode: false });
  createRow.mockReset();
  createRow.mockImplementation(async (args: { data: object }) => {
    timeline.push("create row");
    return args.data;
  });
  enqueue.mockReset();
  enqueue.mockImplementation(async () => {
    timeline.push("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
  mockPutObject.mockReset();
  mockPutObject.mockImplementation(async () => {
    timeline.push("put object");
  });
  mockDeleteObject.mockReset();
  mockDeleteObject.mockResolvedValue(undefined);
  mockTrackAudit.mockReset();
  mockTrackAudit.mockResolvedValue(undefined);
  mockLogger.error.mockReset();
});

describe("createUpload announces uploads.created", () => {
  it("writes the row and enqueues in one transaction, and runs a plain subscriber after the commit", async () => {
    const result = await createUpload(await scanForm());

    expect(result.status).toBe(201);
    expect(timeline).toEqual([
      "put object",
      "begin",
      "create row",
      "enqueue",
      "commit",
      "plain",
    ]);
    expect(enqueue.mock.calls[0]?.[1]?.tx).toBe(txFake);
    expect(createRow).toHaveBeenCalledTimes(1);
  });

  it("tells a subscriber what was stored, for which organization and by whom, without the file name", async () => {
    const result = await createUpload(await scanForm());

    const row = createRow.mock.calls[0]?.[0].data;
    expect(row).toMatchObject({
      organizationId: "org-1",
      fileName: "private-name.png",
    });
    expect(result.body).toMatchObject({ id: row.id, size: row.size });
    expect(subscriber.received).toHaveLength(1);
    expect(subscriber.received[0]).toMatchObject({
      name: "uploads.created",
      organizationId: "org-1",
      actorUserId: "user-1",
      serviceMode: false,
      impersonatedBy: null,
    });
    expect((subscriber.received[0] as { payload: unknown }).payload).toEqual({
      uploadId: row.id,
      purpose: "scan",
      mimeType: "image/png",
      size: row.size,
    });
  });

  it("marks an upload confirmed in service mode", async () => {
    signIn({ orgRole: "owner", serviceMode: true });

    const result = await createUpload(
      await scanForm({
        serviceModeConfirmation:
          '{"serviceModeConfirmed":true,"organizationId":"org-1"}',
      }),
    );

    expect(result.status).toBe(201);
    expect(subscriber.received).toHaveLength(1);
    expect(subscriber.received[0]).toMatchObject({ serviceMode: true });
  });

  it("a failing enqueue rolls the row back, cleans the stored object up and announces nothing", async () => {
    const insertError = new Error("insert failed");
    enqueue.mockRejectedValue(insertError);

    const result = await createUpload(await scanForm());

    expect(result).toEqual({ status: 500, body: { error: "storage_failed" } });
    expect(timeline).toEqual(["put object", "begin", "create row"]);
    expect(subscriber.received).toEqual([]);
    expect(mockTrackAudit).not.toHaveBeenCalled();
    expect(mockDeleteObject.mock.calls).toEqual([
      [
        { kind: "organization", organizationId: "org-1" },
        mockPutObject.mock.calls[0]?.[1],
      ],
    ]);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "upload record create failed",
      expect.objectContaining({ organizationId: "org-1", err: insertError }),
    );
  });

  it("a failing plain subscriber does not undo a committed upload", async () => {
    subscriber.failure = new Error("subscriber crashed");

    const result = await createUpload(await scanForm());

    expect(subscriber.received).toHaveLength(1);
    expect(result.status).toBe(201);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockTrackAudit).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "the object is not stored",
      () => mockPutObject.mockRejectedValue(new Error("s3 down")),
    ],
    [
      "the row is not created",
      () => createRow.mockRejectedValue(new Error("db down")),
    ],
    [
      "there is no session",
      () => mockReadOrgContext.mockResolvedValue({ ok: false, status: 401 }),
    ],
    [
      "service mode is not confirmed",
      () => signIn({ orgRole: "owner", serviceMode: true }),
    ],
  ])("announces nothing when %s", async (_case, arrange) => {
    arrange();

    const result = await createUpload(await scanForm());

    expect(result.status).not.toBe(201);
    expect(subscriber.received).toEqual([]);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
