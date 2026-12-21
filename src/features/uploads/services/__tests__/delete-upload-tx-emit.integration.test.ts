import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession, mockTrackAudit, mockDeleteObject } = vi.hoisted(() => ({
  mockTrackAudit: vi.fn(),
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
    subscribedTo: ["uploads.deleted"],
    subjectField: "uploadId",
  });
});
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/features/storage/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/storage/api")>()),
  deleteObject: mockDeleteObject,
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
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
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { deleteUploadCommand } from "../commands/upload-commands";

const FAILED = {
  success: false,
  code: "uploads.delete-failed",
  error: "Could not delete the file",
};

interface World {
  alice: { id: string };
  bob: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

async function signInAs(
  user: { id: string },
  organization: { id: string },
): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role: "user" },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

async function seedUpload(
  organizationId: string,
  uploadedById: string,
  key = `orgs/${organizationId}/test/file.bin`,
): Promise<{ id: string }> {
  return prisma.upload.create({
    data: {
      organizationId,
      uploadedById,
      purpose: "test",
      key,
      fileName: "file.bin",
      mimeType: "application/pdf",
      size: 4,
      visibility: "ORGANIZATION",
    },
    select: { id: true },
  });
}

async function uploadIds(organizationId: string): Promise<string[]> {
  const rows = await prisma.upload.findMany({
    where: { organizationId },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

async function seedWorld(): Promise<World> {
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  return { alice, bob, orgA, orgB };
}

beforeEach(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
  queuedProbe.reset();
  mockTrackAudit.mockReset();
  mockDeleteObject.mockReset();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.skipIf(!jobsInstalled)(
  "deleteUploadCommand: the outbox row commits or rolls back with the upload row",
  () => {
    it("deletes org A's row, writes its outbox row and deletes the object once, after the commit", async () => {
      const own = await seedUpload(world.orgA.id, world.alice.id);
      const foreign = await seedUpload(world.orgB.id, world.bob.id);
      await signInAs(world.alice, world.orgA);
      const seenByStorage: unknown[] = [];
      mockDeleteObject.mockImplementation(async () => {
        seenByStorage.push({
          uploads: await uploadIds(world.orgA.id),
          outbox: (await outboxRows()).length,
        });
      });

      const result = await deleteUploadCommand({ id: own.id });

      expect(result).toEqual({ success: true });
      expect(await uploadIds(world.orgA.id)).toEqual([]);
      expect(await uploadIds(world.orgB.id)).toEqual([foreign.id]);
      expect(await outboxRows()).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: own.id },
          transaction: expect.any(String),
        },
      ]);
      expect(mockDeleteObject.mock.calls).toEqual([
        [
          { kind: "organization", organizationId: world.orgA.id },
          `orgs/${world.orgA.id}/test/file.bin`,
        ],
      ]);
      expect(seenByStorage).toEqual([{ uploads: [], outbox: 1 }]);
    });

    it("a failure after the outbox insert keeps the row and the object and leaves no outbox row", async () => {
      const own = await seedUpload(world.orgA.id, world.alice.id);
      await signInAs(world.alice, world.orgA);
      queuedProbe.failAfterInsert = true;

      const result = await deleteUploadCommand({ id: own.id });

      expect(result).toEqual(FAILED);
      expect(queuedProbe.inserted).toBe(1);
      expect(await uploadIds(world.orgA.id)).toEqual([own.id]);
      expect(await outboxRows()).toEqual([]);
      expect(mockDeleteObject).not.toHaveBeenCalled();
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(queuedProbe.delivered).toEqual([]);
    });

    it("a stored key of org B on org A's row fails without starting a transaction", async () => {
      const own = await seedUpload(
        world.orgA.id,
        world.alice.id,
        `orgs/${world.orgB.id}/test/file.bin`,
      );
      await signInAs(world.alice, world.orgA);
      const transaction = vi.spyOn(prisma, "$transaction");

      const result = await deleteUploadCommand({ id: own.id });

      expect(result).toEqual(FAILED);
      expect(transaction).not.toHaveBeenCalled();
      expect(await uploadIds(world.orgA.id)).toEqual([own.id]);
      expect(mockDeleteObject).not.toHaveBeenCalled();
      expect(await outboxRows()).toEqual([]);
    });
  },
);
