// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { storageRoot, listObjectsSpy } = vi.hoisted(() => ({
  storageRoot: mkdtempSync(`${tmpdir()}/gato-orphans-`),
  listObjectsSpy: vi.fn(),
}));

vi.mock("@/env", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/env")>();
  return {
    ...original,
    env: {
      ...original.env,
      STORAGE_PROVIDER: "local",
      STORAGE_LOCAL_PATH: storageRoot,
    },
  };
});
vi.mock("../../storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../storage")>();
  return {
    ...original,
    listObjects: (prefix: string, cursor?: string) => {
      listObjectsSpy(prefix, cursor);
      return original.listObjects(prefix, cursor);
    },
  };
});

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { getObject, putObject } from "../../storage";
import { deleteOrphanedUploads } from "../delete-orphaned-uploads";

const ENQUEUED_AT = new Date("2026-06-02T12:00:00.000Z");
const OLD = new Date("2026-06-01T11:00:00.000Z");
const YOUNG = new Date("2026-06-01T13:00:00.000Z");
const EXACTLY_GRACE = new Date("2026-06-01T12:00:00.000Z");

let orgA: { id: string };
let orgB: { id: string };

async function putAt(key: string, modifiedAt: Date): Promise<void> {
  await putObject(key, new TextEncoder().encode("x"), "text/plain");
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
  return (await getObject(key)) !== null;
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
  listObjectsSpy.mockReset();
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
    const prefix = `orgs/${orgA.id}`;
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

  it("leaves every object of another organization untouched and lists only its own prefix", async () => {
    await putAt(`orgs/${orgA.id}/orphan.txt`, OLD);
    await putAt(`orgs/${orgA.id}/young.txt`, YOUNG);
    await putAt(`orgs/${orgB.id}/orphan.txt`, OLD);
    await putAt(`orgs/${orgB.id}/young.txt`, YOUNG);

    await runFor(orgA.id);

    expect(await exists(`orgs/${orgA.id}/orphan.txt`)).toBe(false);
    expect(await exists(`orgs/${orgA.id}/young.txt`)).toBe(true);
    expect(await exists(`orgs/${orgB.id}/orphan.txt`)).toBe(true);
    expect(await exists(`orgs/${orgB.id}/young.txt`)).toBe(true);
    expect(listObjectsSpy).toHaveBeenCalled();
    const prefixes = new Set(
      listObjectsSpy.mock.calls.map((call: unknown[]) => call[0]),
    );
    expect([...prefixes]).toEqual([`orgs/${orgA.id}/`]);
  });

  it("deletes an old object of the organization whose key has a row only in another organization", async () => {
    const key = `orgs/${orgA.id}/shared.txt`;
    await putAt(key, OLD);
    await addRow(orgB.id, key);

    await runFor(orgA.id);

    expect(await exists(key)).toBe(false);
  });

  it("deletes nothing and fails without retry when planned deletions exceed the limit", async () => {
    await putAt(`orgs/${orgA.id}/1.txt`, OLD);
    await putAt(`orgs/${orgA.id}/2.txt`, OLD);
    await putAt(`orgs/${orgA.id}/3.txt`, OLD);

    await expect(runFor(orgA.id, 2)).rejects.toMatchObject({
      name: "JobFailure",
      retryable: false,
    });

    expect(await exists(`orgs/${orgA.id}/1.txt`)).toBe(true);
    expect(await exists(`orgs/${orgA.id}/2.txt`)).toBe(true);
    expect(await exists(`orgs/${orgA.id}/3.txt`)).toBe(true);
  });

  it("deletes both orphans when their count equals the limit", async () => {
    await putAt(`orgs/${orgA.id}/1.txt`, OLD);
    await putAt(`orgs/${orgA.id}/2.txt`, OLD);

    await runFor(orgA.id, 2);

    expect(await exists(`orgs/${orgA.id}/1.txt`)).toBe(false);
    expect(await exists(`orgs/${orgA.id}/2.txt`)).toBe(false);
  });
});
