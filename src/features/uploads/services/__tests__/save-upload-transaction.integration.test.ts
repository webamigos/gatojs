import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { recordingUploadsRegistry } =
    await import("./server-upload-registry.fixture");
  return recordingUploadsRegistry();
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { withTestPurposes } = await import("./server-upload-registry.fixture");
  return withTestPurposes(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  );
});

import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { deleteUpload, saveUpload } from "../../api";
import type {
  SaveUploadInput,
  SaveUploadResult,
  UploadTransaction,
} from "../../contracts/server-upload.types";
import { deleteOrphanedUploads } from "../jobs/delete-orphaned-uploads";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  closeStorage,
  inRequestOf,
  INVOICE,
  openWorld,
  ORG_A,
  OTHER_INVOICE,
  pdfOfSize,
  personOf,
  rolledBack,
  storedText,
  streamOf,
  type UploadWorld,
} from "./server-upload-world.fixture";

const FILE_ID = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";
const KEY = `orgs/${ORG_A}/document/${FILE_ID}.pdf`;
const HOUR = 3_600_000;

let world: UploadWorld;

function saveIn(
  tx: UploadTransaction | undefined,
  input: Partial<SaveUploadInput> = {},
): Promise<SaveUploadResult> {
  return saveUpload(
    personOf(world.anna),
    {
      purpose: "document",
      fileName: "invoice.pdf",
      content: bytesOf(INVOICE),
      id: FILE_ID,
      ...input,
    },
    { tx },
  );
}

function inRequest<T>(run: () => Promise<T>): Promise<T> {
  return inRequestOf(personOf(world.anna), run);
}

function cleanUpAfter(hours: number): Promise<void> {
  return runInOrganizationScope(ORG_A, () =>
    deleteOrphanedUploads(
      { graceHours: 24, maxObjectsPerRun: 100 },
      createTestJobContext({
        organizationId: ORG_A,
        enqueuedAt: new Date(Date.now() + hours * HOUR),
      }),
    ),
  );
}

beforeEach(async () => {
  world = await openWorld();
});

afterEach(closeStorage);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saveUpload in a transaction that is committed", () => {
  it("shows the row only after the commit and announces it only in afterCommit", async () => {
    const saved = await inRequest(() =>
      prisma.$transaction(async (tx) => {
        const result = await saveIn(tx);
        expect(
          await tx.upload.count({ where: { organizationId: ORG_A } }),
        ).toBe(1);
        expect(await allUploads()).toEqual([]);
        return result;
      }),
    );

    expect(await allUploads()).toMatchObject([
      { id: FILE_ID, uploadedById: world.anna, key: KEY },
    ]);
    expect(await storedText(world.storage, KEY)).toBe("%PDF-1.7\ninvoice 17");
    expect(delivered).toEqual([]);
    expect(audited).toEqual([]);

    expect(saved.ok).toBe(true);
    if (saved.ok) {
      await saved.afterCommit();
      await saved.afterCommit();
    }
    expect(delivered).toMatchObject([
      { name: "uploads.created", payload: { uploadId: FILE_ID } },
    ]);
    expect(audited).toMatchObject([
      { action: "upload.created", entityId: FILE_ID },
    ]);
  });

  it("answers uploads.exists for a repeated id and leaves the transaction usable", async () => {
    const results = await inRequest(() =>
      prisma.$transaction(async (tx) => {
        const first = await saveIn(tx);
        const second = await saveIn(tx, { content: bytesOf(OTHER_INVOICE) });
        const other = await saveIn(tx, { id: undefined });
        return [first, second, other];
      }),
    );

    expect(results).toMatchObject([
      { ok: true },
      { ok: false, code: "uploads.exists" },
      { ok: true },
    ]);
    expect(await allUploads()).toHaveLength(2);
    expect(await storedText(world.storage, KEY)).toBe("%PDF-1.7\ninvoice 17");
  });

  it("leaves no row of a stream that ends too early, also when the caller commits", async () => {
    const saved = await inRequest(() =>
      prisma.$transaction((tx) =>
        saveIn(tx, {
          purpose: "scan",
          content: streamOf([pdfOfSize(1_500_000)], 2_000_000),
        }),
      ),
    );

    expect(saved).toEqual({ ok: false, code: "uploads.incomplete" });
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
  });
});

describe("saveUpload in a transaction that is rolled back", () => {
  it("leaves no row, no event and no audit entry, and the file stays", async () => {
    const results: SaveUploadResult[] = [];

    await inRequest(() =>
      rolledBack(async (tx) => {
        results.push(await saveIn(tx));
      }),
    );

    expect(results).toMatchObject([{ ok: true, upload: { id: FILE_ID } }]);
    expect(await allUploads()).toEqual([]);
    expect(delivered).toEqual([]);
    expect(audited).toEqual([]);
    expect(world.storage.keys()).toEqual([KEY]);
  });

  it("leaves a file that the cleanup keeps after 23 hours and deletes after 24", async () => {
    await inRequest(() =>
      rolledBack(async (tx) => {
        await saveIn(tx);
      }),
    );

    await cleanUpAfter(23);
    expect(world.storage.keys()).toEqual([KEY]);

    await cleanUpAfter(24.1);
    expect(world.storage.keys()).toEqual([]);
  });

  it("does not stop a later save with the same id", async () => {
    await inRequest(() =>
      rolledBack(async (tx) => {
        await saveIn(tx);
      }),
    );

    const saved = await inRequest(() =>
      saveIn(undefined, { content: bytesOf(OTHER_INVOICE) }),
    );

    expect(saved).toMatchObject({ ok: true, upload: { id: FILE_ID } });
    expect(await allUploads()).toMatchObject([{ id: FILE_ID }]);
    expect(await storedText(world.storage, KEY)).toBe("%PDF-1.7\nanother file");
  });
});

describe("a file replaced under its own id in one transaction", () => {
  it.each([
    ["the deletion", true],
    ["the save", false],
  ])(
    "is the new file when afterCommit of %s runs first",
    async (_name, deletionFirst) => {
      await inRequest(() => saveIn(undefined));

      await inRequest(async () => {
        const [deleted, saved] = await prisma.$transaction(async (tx) => [
          await deleteUpload(personOf(world.anna), FILE_ID, { tx }),
          await saveIn(tx, {
            fileName: "new.pdf",
            content: bytesOf(OTHER_INVOICE),
          }),
        ]);
        expect([deleted.ok, saved.ok]).toEqual([true, true]);
        const results = deletionFirst ? [deleted, saved] : [saved, deleted];
        for (const result of results) {
          if (result.ok) {
            await result.afterCommit();
          }
        }
      });

      expect(await allUploads()).toMatchObject([
        { id: FILE_ID, fileName: "new.pdf", key: KEY },
      ]);
      expect(await storedText(world.storage, KEY)).toBe(
        "%PDF-1.7\nanother file",
      );
    },
  );
});
