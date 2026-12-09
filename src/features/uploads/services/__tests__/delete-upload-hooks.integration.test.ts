import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RegisteredCommandHook } from "@/shared/lib/commands/define-command";

const { currentSession, mockTrackAudit, hookStore } = vi.hoisted(() => ({
  mockTrackAudit: vi.fn(),
  hookStore: { entries: [] as RegisteredCommandHook[] },
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } =
    await import("../commands/__tests__/uploads-intl-fixture");
  return createUploadsIntlMock({
    locale: "pl",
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
vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  moduleCommandHooks: hookStore.entries,
}));

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { deleteUploadCommand } from "../commands/upload-commands";
import { withoutStorageScope } from "@/features/storage/api";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const putObject = (key: string, body: Uint8Array, contentType: string) =>
  withoutStorageScope("test setup", (provider) =>
    provider.put(key, body, contentType),
  );

const getObject = (key: string) =>
  withoutStorageScope("test assertion", (provider) => provider.get(key));

const deleteObject = (key: string) =>
  withoutStorageScope("test cleanup", (provider) => provider.delete(key));

const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000);
const PAYLOAD = new Uint8Array([1, 2, 3, 4]);

interface World {
  alice: { id: string };
  bob: { id: string };
  carol: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;
const writtenKeys: string[] = [];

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

async function seedUpload(input: {
  organizationId: string;
  uploadedById: string;
}): Promise<{ id: string; key: string }> {
  const id = randomUUID();
  const key = `orgs/${input.organizationId}/test/${id}.bin`;
  await putObject(key, PAYLOAD, "application/pdf");
  writtenKeys.push(key);
  await prisma.upload.create({
    data: {
      id,
      organizationId: input.organizationId,
      uploadedById: input.uploadedById,
      purpose: "test",
      key,
      fileName: "raport.pdf",
      mimeType: "application/pdf",
      size: PAYLOAD.length,
      visibility: "ORGANIZATION",
    },
  });
  return { id, key };
}

function swapTo(id: string): void {
  hookStore.entries.push({
    module: "uploads",
    command: "uploads.delete",
    hook: { id: "uploads.test-swap", before: () => ({ id }) },
  });
}

async function uploadIds(): Promise<string[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.upload.findMany({ select: { id: true } }),
  );
  return rows.map((row) => row.id).sort();
}

beforeEach(async () => {
  await resetDatabase();
  hookStore.entries.length = 0;
  mockTrackAudit.mockReset();
  mockTrackAudit.mockResolvedValue(undefined);
  currentSession.value = null;
  const alice = await createUser({ email: "alice@example.com" });
  const bob = await createUser({ email: "bob@example.com" });
  const carol = await createUser({ email: "carol@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: YESTERDAY,
    members: [
      { userId: alice.id, role: "owner" },
      { userId: carol.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: YESTERDAY,
    members: [{ userId: bob.id, role: "owner" }],
  });
  world = { alice, bob, carol, orgA, orgB };
});

afterAll(async () => {
  await Promise.all(writtenKeys.map((key) => deleteObject(key)));
  await prisma.$disconnect();
});

describe("deleteUploadCommand before hooks on the database", () => {
  it("a hook returning org B's upload id under org A's context fails and keeps org B's row and object", async () => {
    const own = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.alice.id,
    });
    const foreign = await seedUpload({
      organizationId: world.orgB.id,
      uploadedById: world.bob.id,
    });
    swapTo(foreign.id);
    await signInAs(world.alice, world.orgA);

    const result = await deleteUploadCommand({ id: own.id });

    expect(result).toEqual({
      success: false,
      code: "uploads.delete-failed",
      error: "Nie udało się usunąć pliku",
    });
    expect(
      await prisma.upload.count({
        where: { id: foreign.id, organizationId: world.orgB.id },
      }),
    ).toBe(1);
    expect(await getObject(foreign.key)).not.toBeNull();
    expect(await uploadIds()).toEqual([own.id, foreign.id].sort());
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("a hook returning another upload id of org A deletes that upload, not the requested one", async () => {
    const requested = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.alice.id,
    });
    const target = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.alice.id,
    });
    const foreign = await seedUpload({
      organizationId: world.orgB.id,
      uploadedById: world.bob.id,
    });
    swapTo(target.id);
    await signInAs(world.alice, world.orgA);

    const result = await deleteUploadCommand({ id: requested.id });

    expect(result).toEqual({ success: true });
    expect(await uploadIds()).toEqual([requested.id, foreign.id].sort());
    expect(await getObject(target.key)).toBeNull();
    expect(await getObject(requested.key)).not.toBeNull();
  });

  it("a hook swapping a member's own upload id for another member's upload fails and keeps both", async () => {
    const own = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.carol.id,
    });
    const colleague = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.alice.id,
    });
    swapTo(colleague.id);
    await signInAs(world.carol, world.orgA);

    const result = await deleteUploadCommand({ id: own.id });

    expect(result).toEqual({
      success: false,
      code: "uploads.delete-denied",
      error: "Brak uprawnień do usunięcia pliku",
    });
    expect(await uploadIds()).toEqual([own.id, colleague.id].sort());
    expect(await getObject(own.key)).not.toBeNull();
    expect(await getObject(colleague.key)).not.toBeNull();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("without hooks a member deletes their own upload", async () => {
    const own = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.carol.id,
    });
    const colleague = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.alice.id,
    });
    await signInAs(world.carol, world.orgA);

    const result = await deleteUploadCommand({ id: own.id });

    expect(result).toEqual({ success: true });
    expect(await uploadIds()).toEqual([colleague.id]);
  });

  it("without hooks the owner of org A deletes the requested upload and org B's stays", async () => {
    const own = await seedUpload({
      organizationId: world.orgA.id,
      uploadedById: world.alice.id,
    });
    const foreign = await seedUpload({
      organizationId: world.orgB.id,
      uploadedById: world.bob.id,
    });
    await signInAs(world.alice, world.orgA);

    const result = await deleteUploadCommand({ id: own.id });

    expect(result).toEqual({ success: true });
    expect(await uploadIds()).toEqual([foreign.id]);
  });
});
