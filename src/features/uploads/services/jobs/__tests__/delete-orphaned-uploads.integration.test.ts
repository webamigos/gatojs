// @vitest-environment node
import { rm, utimes } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { storageRoot } = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  return { storageRoot: mkdtempSync(`${tmpdir()}/gato-orphans-`) };
});

vi.stubEnv("STORAGE_PROVIDER", "local");
vi.stubEnv("STORAGE_LOCAL_PATH", storageRoot);

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import {
  getObject,
  organizationScope,
  putObject,
  withoutStorageScope,
} from "@/features/storage/api";
import { deleteOrphanedUploads } from "../delete-orphaned-uploads";

const ENQUEUED_AT = new Date("2026-06-02T12:00:00.000Z");
const OLD = new Date("2026-06-01T11:00:00.000Z");
const YOUNG = new Date("2026-06-01T13:00:00.000Z");
const EXACTLY_GRACE = new Date("2026-06-01T12:00:00.000Z");

let orgA: { id: string };
let orgB: { id: string };

async function putAt(key: string, modifiedAt: Date): Promise<void> {
  await withoutStorageScope("test setup", (provider) =>
    provider.put(key, new TextEncoder().encode("x"), "text/plain"),
  );
  await utimes(path.join(storageRoot, key), modifiedAt, modifiedAt);
}

function addRow(organizationId: string, key: string): Promise<unknown> {
  return withoutTenantScope("test setup", () =>
    prisma.upload.create({
      data: {
        organizationId,
        purpose: "test",
        key,
        fileName: "file.txt",
        mimeType: "text/plain",
        size: 1,
        visibility: "ORGANIZATION",
      },
    }),
  );
}

async function exists(key: string): Promise<boolean> {
  return withoutStorageScope(
    "test assertion",
    async (provider) => (await provider.get(key)) !== null,
  );
}

function runFor(organizationId: string, maxObjectsPerRun = 100) {
  return runInOrganizationScope(organizationId, () =>
    deleteOrphanedUploads(
      { graceHours: 24, maxObjectsPerRun },
      createTestJobContext({ organizationId, enqueuedAt: ENQUEUED_AT }),
    ),
  );
}

beforeEach(async () => {
  await resetDatabase();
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

describe("deleteOrphanedUploads with Postgres and local storage", () => {
  it("deletes only the old object without a row and keeps referenced, young and boundary objects", async () => {
    const prefix = `orgs/${orgA.id}/editor-image`;
    await putAt(`${prefix}/orphan.txt`, OLD);
    await putAt(`${prefix}/referenced.txt`, OLD);
    await putAt(`${prefix}/young.txt`, YOUNG);
    await putAt(`${prefix}/boundary.txt`, EXACTLY_GRACE);
    await addRow(orgA.id, `${prefix}/referenced.txt`);

    await runFor(orgA.id);

    expect(await exists(`${prefix}/orphan.txt`)).toBe(false);
    expect(await exists(`${prefix}/referenced.txt`)).toBe(true);
    expect(await exists(`${prefix}/young.txt`)).toBe(true);
    expect(await exists(`${prefix}/boundary.txt`)).toBe(true);
  });

  it("leaves every object of another organization and of a longer sibling id untouched", async () => {
    await putAt(`orgs/${orgA.id}/editor-image/orphan.txt`, OLD);
    await putAt(`orgs/${orgA.id}/editor-image/young.txt`, YOUNG);
    await putAt(`orgs/${orgA.id}x/editor-image/orphan.txt`, OLD);
    await putAt(`orgs/${orgB.id}/editor-image/orphan.txt`, OLD);
    await putAt(`orgs/${orgB.id}/editor-image/young.txt`, YOUNG);

    await runFor(orgA.id);

    expect(await exists(`orgs/${orgA.id}/editor-image/orphan.txt`)).toBe(false);
    expect(await exists(`orgs/${orgA.id}/editor-image/young.txt`)).toBe(true);
    expect(await exists(`orgs/${orgA.id}x/editor-image/orphan.txt`)).toBe(true);
    expect(await exists(`orgs/${orgB.id}/editor-image/orphan.txt`)).toBe(true);
    expect(await exists(`orgs/${orgB.id}/editor-image/young.txt`)).toBe(true);
  });

  it("deletes an old object of the organization whose key has a row only in another organization", async () => {
    const key = `orgs/${orgA.id}/editor-image/shared.txt`;
    await putAt(key, OLD);
    await addRow(orgB.id, key);

    await runFor(orgA.id);

    expect(await exists(key)).toBe(false);
  });

  it("deletes nothing and fails without retry when planned deletions exceed the limit", async () => {
    await putAt(`orgs/${orgA.id}/editor-image/1.txt`, OLD);
    await putAt(`orgs/${orgA.id}/editor-image/2.txt`, OLD);
    await putAt(`orgs/${orgA.id}/editor-image/3.txt`, OLD);

    await expect(runFor(orgA.id, 2)).rejects.toMatchObject({
      name: "JobFailure",
      retryable: false,
    });

    expect(await exists(`orgs/${orgA.id}/editor-image/1.txt`)).toBe(true);
    expect(await exists(`orgs/${orgA.id}/editor-image/2.txt`)).toBe(true);
    expect(await exists(`orgs/${orgA.id}/editor-image/3.txt`)).toBe(true);
  });

  it("deletes both orphans when their count equals the limit", async () => {
    await putAt(`orgs/${orgA.id}/editor-image/1.txt`, OLD);
    await putAt(`orgs/${orgA.id}/editor-image/2.txt`, OLD);

    await runFor(orgA.id, 2);

    expect(await exists(`orgs/${orgA.id}/editor-image/1.txt`)).toBe(false);
    expect(await exists(`orgs/${orgA.id}/editor-image/2.txt`)).toBe(false);
  });

  it("leaves an object another module wrote through the storage api in its own namespace", async () => {
    const scope = organizationScope({ organizationId: orgA.id });
    const key = `orgs/${orgA.id}/exports/r.csv`;
    await putObject(scope, key, new TextEncoder().encode("x"), "text/csv");
    await utimes(path.join(storageRoot, key), OLD, OLD);
    await putAt(`orgs/${orgA.id}/editor-image/orphan.png`, OLD);

    await runFor(orgA.id);

    expect(await exists(key)).toBe(true);
    expect(await exists(`orgs/${orgA.id}/editor-image/orphan.png`)).toBe(false);
    expect(await getObject(scope, key)).not.toBeNull();
  });
});
