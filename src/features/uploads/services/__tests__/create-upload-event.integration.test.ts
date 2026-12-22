import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession, mockTrackAudit, mockPutObject, mockDeleteObject } =
  vi.hoisted(() => ({
    mockTrackAudit: vi.fn(),
    mockPutObject: vi.fn(),
    mockDeleteObject: vi.fn(),
    currentSession: {
      value: null as null | {
        user: { id: string; role: string };
        session: { id: string; activeOrganizationId: string | null };
      },
    },
  }));

vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  const { events } = await import("@/features/uploads/events");
  return queuedProbeRegistry({
    module: "uploads",
    declared: events,
    subscribedTo: ["uploads.created"],
    subjectField: "uploadId",
  });
});
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/features/storage/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/storage/api")>()),
  putObject: mockPutObject,
  deleteObject: mockDeleteObject,
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } =
    await import("../commands/__tests__/uploads-intl-fixture");
  return createUploadsIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
  writingTransaction,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { createUpload } from "../commands/create-upload";

interface World {
  alice: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

async function pngForm(): Promise<FormData> {
  const png = await sharp({
    create: {
      width: 20,
      height: 20,
      channels: 3,
      background: { r: 1, g: 2, b: 3 },
    },
  })
    .png()
    .toBuffer();
  const form = new FormData();
  form.set("file", new File([new Uint8Array(png)], "private-name.png"));
  form.set("purpose", "editor-image");
  return form;
}

beforeEach(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
  queuedProbe.reset();
  mockTrackAudit.mockReset();
  mockPutObject.mockReset();
  mockDeleteObject.mockReset();
  mockDeleteObject.mockResolvedValue(undefined);
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "member" }],
  });
  world = { alice, orgA, orgB };
  const session = await createSession({
    userId: alice.id,
    activeOrganizationId: orgA.id,
  });
  currentSession.value = {
    user: { id: alice.id, role: "user" },
    session: { id: session.id, activeOrganizationId: orgA.id },
  };
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)(
  "createUpload: uploads.created commits or rolls back with the upload row",
  () => {
    it("gives a plain subscriber the stored id, purpose, type and size, and no file name", async () => {
      const result = await createUpload(await pngForm());

      expect(result.status).toBe(201);
      const rows = await prisma.upload.findMany({
        where: { organizationId: world.orgA.id },
      });
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(queuedProbe.delivered).toHaveLength(1);
      const event = queuedProbe.delivered[0] as {
        organizationId: string;
        actorUserId: string;
        payload: unknown;
      };
      expect(event.organizationId).toBe(world.orgA.id);
      expect(event.actorUserId).toBe(world.alice.id);
      expect(event.payload).toEqual({
        uploadId: row!.id,
        purpose: "editor-image",
        mimeType: "image/jpeg",
        size: row!.size,
      });
    });

    it("writes the outbox row of org A in the transaction of the upload row", async () => {
      await createUpload(await pngForm());

      const rows = await prisma.upload.findMany({
        where: { organizationId: world.orgA.id },
        select: { id: true },
      });
      expect(rows).toHaveLength(1);
      const outbox = await outboxRows();
      expect(outbox).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: rows[0]!.id },
          transaction: expect.any(String),
        },
      ]);
      expect(await writingTransaction("uploads", rows[0]!.id)).toBe(
        outbox[0]!.transaction,
      );
    });

    it("a queued subscriber whose enqueue fails leaves no upload row, no outbox row and no event", async () => {
      queuedProbe.failAfterInsert = true;

      const result = await createUpload(await pngForm());

      expect(result).toEqual({
        status: 500,
        body: { error: "storage_failed" },
      });
      expect(queuedProbe.inserted).toBe(1);
      expect(
        await prisma.upload.count({ where: { organizationId: world.orgA.id } }),
      ).toBe(0);
      expect(
        await prisma.upload.count({ where: { organizationId: world.orgB.id } }),
      ).toBe(0);
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(mockDeleteObject.mock.calls).toEqual([
        [
          { kind: "organization", organizationId: world.orgA.id },
          mockPutObject.mock.calls[0]![1],
        ],
      ]);
    });
  },
);
