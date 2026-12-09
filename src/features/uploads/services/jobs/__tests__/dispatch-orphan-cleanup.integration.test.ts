// @vitest-environment node
import { rm } from "node:fs/promises";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { storageRoot, enqueueJob } = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  return {
    storageRoot: mkdtempSync(`${tmpdir()}/gato-orphans-dispatch-`),
    enqueueJob: vi.fn(),
  };
});

vi.stubEnv("STORAGE_PROVIDER", "local");
vi.stubEnv("STORAGE_LOCAL_PATH", storageRoot);
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob }));

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { withoutStorageScope } from "@/features/storage/api";
import { dispatchOrphanCleanup } from "../dispatch-orphan-cleanup";

const DELETED_ID = "deletedorg00000000000001";
const settings = {
  graceHours: 48,
  maxObjectsPerRun: 500,
  maxOrganizationsPerRun: 20,
  purgeDeletedOrganizations: true,
};

let orgA: { id: string };
let orgB: { id: string };

async function put(key: string): Promise<void> {
  await withoutStorageScope("test setup", (provider) =>
    provider.put(key, new TextEncoder().encode("x"), "text/plain"),
  );
}

async function exists(key: string): Promise<boolean> {
  return withoutStorageScope(
    "test assertion",
    async (provider) => (await provider.get(key)) !== null,
  );
}

beforeEach(async () => {
  await resetDatabase();
  enqueueJob.mockReset();
  enqueueJob.mockResolvedValue({ outboxId: "outbox-1", duplicate: false });
  await rm(storageRoot, { recursive: true, force: true });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
});

afterAll(async () => {
  await rm(storageRoot, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe("dispatchOrphanCleanup with Postgres and local storage", () => {
  it("enqueues one job for each existing organization", async () => {
    await dispatchOrphanCleanup(
      { ...settings, purgeDeletedOrganizations: false },
      createTestJobContext(),
    );

    expect(enqueueJob.mock.calls).toEqual([
      [
        { organizationId: orgA.id, actorUserId: null, serviceMode: false },
        "uploads.orphans",
        { graceHours: 48, maxObjectsPerRun: 500 },
      ],
      [
        { organizationId: orgB.id, actorUserId: null, serviceMode: false },
        "uploads.orphans",
        { graceHours: 48, maxObjectsPerRun: 500 },
      ],
    ]);
  });

  it("purges the objects of a deleted organization and keeps those of existing ones", async () => {
    await put(`orgs/${orgA.id}/editor-image/a.txt`);
    await put(`orgs/${orgB.id}/editor-image/b.txt`);
    await put(`orgs/${DELETED_ID}/editor-image/gone.txt`);
    await put(`orgs/${DELETED_ID}/exports/gone-too.txt`);
    await put("orgs/not-an-id/keep.txt");

    await dispatchOrphanCleanup(settings, createTestJobContext());

    expect(await exists(`orgs/${DELETED_ID}/editor-image/gone.txt`)).toBe(
      false,
    );
    expect(await exists(`orgs/${DELETED_ID}/exports/gone-too.txt`)).toBe(false);
    expect(await exists(`orgs/${orgA.id}/editor-image/a.txt`)).toBe(true);
    expect(await exists(`orgs/${orgB.id}/editor-image/b.txt`)).toBe(true);
    expect(await exists("orgs/not-an-id/keep.txt")).toBe(true);
  });

  it("leaves global objects alone while purging a deleted organization", async () => {
    await put(`orgs/${DELETED_ID}/editor-image/gone.png`);
    await put("global/avatars/u1.png");

    await dispatchOrphanCleanup(settings, createTestJobContext());

    expect(await exists(`orgs/${DELETED_ID}/editor-image/gone.png`)).toBe(
      false,
    );
    expect(await exists("global/avatars/u1.png")).toBe(true);
  });

  it("leaves the deleted organization's objects when purging is disabled", async () => {
    await put(`orgs/${DELETED_ID}/editor-image/gone.txt`);

    await dispatchOrphanCleanup(
      { ...settings, purgeDeletedOrganizations: false },
      createTestJobContext(),
    );

    expect(await exists(`orgs/${DELETED_ID}/editor-image/gone.txt`)).toBe(true);
  });

  it("purges nothing when the Organization table is empty", async () => {
    await put(`orgs/${DELETED_ID}/editor-image/gone.txt`);
    await prisma.organization.deleteMany({});

    await dispatchOrphanCleanup(settings, createTestJobContext());

    expect(await exists(`orgs/${DELETED_ID}/editor-image/gone.txt`)).toBe(true);
  });

  it("deletes nothing and fails without retry when deleted prefixes exceed the limit", async () => {
    await put("orgs/deletedorg00000000000001/a.txt");
    await put("orgs/deletedorg00000000000002/a.txt");
    await put("orgs/deletedorg00000000000003/a.txt");

    await expect(
      dispatchOrphanCleanup(
        { ...settings, maxOrganizationsPerRun: 2 },
        createTestJobContext(),
      ),
    ).rejects.toMatchObject({ name: "JobFailure", retryable: false });

    expect(await exists("orgs/deletedorg00000000000001/a.txt")).toBe(true);
    expect(await exists("orgs/deletedorg00000000000003/a.txt")).toBe(true);
  });
});
