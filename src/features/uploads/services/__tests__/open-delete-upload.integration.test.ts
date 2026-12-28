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

import { prisma } from "@/shared/lib/prisma";
import { rowsOfOrganization } from "@/test/integration/organization-rows";
import { captureLogs, type LogCapture } from "@/test/logs";
import { deleteUpload, openUpload } from "../../api";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  closeStorage,
  inRequestOf,
  INVOICE,
  openStorage,
  openWorld,
  ORG_A,
  ORG_B,
  personOf,
  rolledBack,
  seedFile,
  type UploadWorld,
} from "./server-upload-world.fixture";

const NOT_FOUND = { ok: false, code: "uploads.not-found" };
const UNKNOWN_ID = "5b6f9c1e-3f0a-7c7d-9e21-0a4f6d2b8c99";

let world: UploadWorld;
let file: { id: string; key: string };

const openAsAnna = (id: string) =>
  inRequestOf(personOf(world.anna), (context) => openUpload(context, id));
const deleteAsAnna = (id: string) =>
  inRequestOf(personOf(world.anna), (context) => deleteUpload(context, id));
const openAsCelina = (id: string) =>
  inRequestOf(personOf(world.celina, ORG_B), (context) =>
    openUpload(context, id),
  );
const deleteAsCelina = (id: string) =>
  inRequestOf(personOf(world.celina, ORG_B), (context) =>
    deleteUpload(context, id),
  );

async function expectFileOfAUntouched(): Promise<void> {
  expect(await allUploads()).toMatchObject([
    { id: file.id, organizationId: ORG_A },
  ]);
  expect(world.storage.keys()).toEqual([file.key]);
  expect(audited).toEqual([]);
  expect(delivered).toEqual([]);
}

beforeEach(async () => {
  world = await openWorld();
  file = await seedFile(world.storage, {
    organizationId: ORG_A,
    uploadedById: world.anna,
    name: "seeded.pdf",
  });
});

afterEach(closeStorage);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("openUpload", () => {
  it("gives the content and the details of a file of the organization", async () => {
    const opened = await openAsAnna(file.id);

    expect(opened).toEqual({
      ok: true,
      upload: {
        id: file.id,
        url: `/api/uploads/${file.id}`,
        fileName: "seeded.pdf",
        mimeType: "application/pdf",
        size: 19,
      },
      body: expect.any(ReadableStream),
    });
    if (opened.ok) {
      expect(await new Response(opened.body).text()).toBe(
        "%PDF-1.7\ninvoice 17",
      );
    }
  });

  it("does not find a file of another organization", async () => {
    expect(await openAsCelina(file.id)).toEqual(NOT_FOUND);
    await expectFileOfAUntouched();
  });

  it("does not find a public file of another organization", async () => {
    const image = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "public.pdf",
      visibility: "PUBLIC",
    });

    expect(await openAsCelina(image.id)).toEqual(NOT_FOUND);
  });

  it("does not follow a row of A to a file of B", async () => {
    const ofB = await seedFile(world.storage, {
      organizationId: ORG_B,
      uploadedById: world.celina,
      name: "secret.pdf",
    });
    await prisma.upload.delete({
      where: { id: ofB.id, organizationId: ORG_B },
    });
    const broken = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "broken.pdf",
      key: ofB.key,
    });

    expect(await openAsAnna(broken.id)).toEqual(NOT_FOUND);
  });

  it.each([
    ["an id that no file has", UNKNOWN_ID],
    ["an id that is not a UUID", "not-a-uuid"],
  ])("does not find %s", async (_name, id) => {
    expect(await openAsAnna(id)).toEqual(NOT_FOUND);
  });

  it("does not find a row whose file is gone", async () => {
    await world.storage.delete(file.key);

    expect(await openAsAnna(file.id)).toEqual(NOT_FOUND);
  });
});

describe("openUpload when the storage fails", () => {
  let logs: LogCapture;

  beforeEach(() => {
    logs = captureLogs({ level: "error" });
  });

  afterEach(() => logs.restore());

  function failToOpen(failure: unknown): void {
    openStorage(
      {
        getStream: async () => {
          throw failure;
        },
      },
      world.storage,
    );
  }

  const refusalOfAnna = () =>
    openAsAnna(file.id).then(
      () => "opened",
      (error: unknown) => error,
    );

  it("rejects with an own error that says nothing about the storage", async () => {
    failToOpen(
      Object.assign(new Error("bucket acme-files at 10.0.0.7 refused"), {
        name: "AccessDenied",
        code: "ECONNREFUSED",
        AWSAccessKeyId: "AKIAEXAMPLE",
      }),
    );

    const error = await refusalOfAnna();

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: "UploadUnreadableError",
      message: "The storage could not open the file",
    });
    expect((error as Error).cause).toBeUndefined();
    expect(Object.keys(error as Error)).toEqual(["name"]);
  });

  it("logs only the ids, the name and the code of the failure", async () => {
    failToOpen(
      Object.assign(new Error("bucket acme-files at 10.0.0.7 refused"), {
        name: "AccessDenied",
        code: "ECONNREFUSED",
        AWSAccessKeyId: "AKIAEXAMPLE",
      }),
    );

    await refusalOfAnna();

    expect(logs.records).toMatchObject([
      { level: "error", message: "upload openObject failed" },
    ]);
    expect(logs.records[0]?.attributes).toEqual({
      organizationId: ORG_A,
      uploadId: file.id,
      errorName: "AccessDenied",
      errorCode: "ECONNREFUSED",
    });
  });

  it.each([
    ["an object that is not an error", { name: "AKIAEXAMPLE", code: "secret" }],
    ["nothing", null],
  ])("logs only the ids when the storage throws %s", async (_name, failure) => {
    failToOpen(failure);

    expect(await refusalOfAnna()).toMatchObject({
      name: "UploadUnreadableError",
    });
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes).toEqual({
      organizationId: ORG_A,
      uploadId: file.id,
    });
  });
});

async function deletionWaitsForALock(): Promise<void> {
  const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
    SELECT count(*)::int AS waiting FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'`;
  expect(row?.waiting).toBe(1);
}

describe("deleteUpload", () => {
  it("deletes the row first and then the file, with one event and one audit entry", async () => {
    const rowsOfB = await rowsOfOrganization(ORG_B);
    const rowsSeenByStorage: number[] = [];
    const memory = world.storage;
    openStorage(
      {
        delete: async (key) => {
          rowsSeenByStorage.push((await allUploads()).length);
          await memory.delete(key);
        },
      },
      memory,
    );

    const deleted = await deleteAsAnna(file.id);

    expect(deleted).toEqual({ ok: true, afterCommit: expect.any(Function) });
    expect(rowsSeenByStorage).toEqual([0]);
    expect(await allUploads()).toEqual([]);
    expect(memory.keys()).toEqual([]);
    expect(delivered).toMatchObject([
      {
        name: "uploads.deleted",
        organizationId: ORG_A,
        actorUserId: world.anna,
        payload: { uploadId: file.id },
      },
    ]);
    expect(audited).toMatchObject([
      {
        organizationId: ORG_A,
        actorUserId: world.anna,
        action: "upload.deleted",
        entityType: "upload",
        entityId: file.id,
        oldData: { purpose: "document", key: file.key, size: 19 },
      },
    ]);
    expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
  });

  it("does not find a file of another organization, and the file stays", async () => {
    expect(await deleteAsCelina(file.id)).toEqual(NOT_FOUND);
    await expectFileOfAUntouched();
  });

  it("does not find a file of another organization in a transaction", async () => {
    const deleted = await inRequestOf(
      personOf(world.celina, ORG_B),
      (context) =>
        prisma.$transaction((tx) => deleteUpload(context, file.id, { tx })),
    );

    expect(deleted).toEqual(NOT_FOUND);
    await expectFileOfAUntouched();
  });

  it("does not follow a row of A to a file of B", async () => {
    const key = `orgs/${ORG_B}/document/secret.pdf`;
    await world.storage.put(key, bytesOf(INVOICE), "application/pdf");
    const broken = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "broken.pdf",
      key,
    });

    expect(await deleteAsAnna(broken.id)).toEqual(NOT_FOUND);
    expect(world.storage.keys()).toContain(key);
    expect(await allUploads()).toHaveLength(2);
  });

  it.each([
    ["an id that no file has", UNKNOWN_ID],
    ["an id that is not a UUID", "not-a-uuid"],
  ])(
    "does not find %s and leaves the transaction usable",
    async (_name, id) => {
      const [deleted, count] = await inRequestOf(
        personOf(world.anna),
        (context) =>
          prisma.$transaction(async (tx) => [
            await deleteUpload(context, id, { tx }),
            await tx.upload.count({ where: { organizationId: ORG_A } }),
          ]),
      );

      expect(deleted).toEqual(NOT_FOUND);
      expect(count).toBe(1);
      await expectFileOfAUntouched();
    },
  );

  it("called twice at the same moment deletes and announces once", async () => {
    const results = await Promise.all([
      deleteAsAnna(file.id),
      deleteAsAnna(file.id),
    ]);

    expect(results).toContainEqual(NOT_FOUND);
    expect(results).toContainEqual({
      ok: true,
      afterCommit: expect.any(Function),
    });
    expect(audited).toHaveLength(1);
    expect(delivered).toHaveLength(1);
  });

  it("does not find a file that somebody else deletes at the same moment, and announces nothing", async () => {
    const waiting: ReturnType<typeof deleteAsAnna>[] = [];

    await prisma.$transaction(async (tx) => {
      await tx.upload.delete({
        where: { id: file.id, organizationId: ORG_A },
      });
      waiting.push(deleteAsAnna(file.id));
      await vi.waitFor(deletionWaitsForALock, { timeout: 4000 });
    });

    expect(await Promise.all(waiting)).toEqual([NOT_FOUND]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([file.key]);
    expect(audited).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("does not find a file that is already deleted, and announces it once", async () => {
    await deleteAsAnna(file.id);

    expect(await deleteAsAnna(file.id)).toEqual(NOT_FOUND);
    expect(audited).toHaveLength(1);
    expect(delivered).toHaveLength(1);
  });

  it("succeeds when only the storage fails, because the row is gone", async () => {
    const memory = world.storage;
    openStorage(
      {
        delete: async () => {
          throw new Error("the disk is gone");
        },
      },
      memory,
    );

    const deleted = await deleteAsAnna(file.id);

    expect(deleted.ok).toBe(true);
    expect(await allUploads()).toEqual([]);
    expect(audited).toMatchObject([{ action: "upload.deleted" }]);
  });
});

describe("deleteUpload in the transaction of the caller", () => {
  it("keeps the row and the file when the transaction is rolled back", async () => {
    const results: unknown[] = [];

    await inRequestOf(personOf(world.anna), (context) =>
      rolledBack(async (tx) => {
        results.push(await deleteUpload(context, file.id, { tx }));
        results.push(
          await tx.upload.count({ where: { organizationId: ORG_A } }),
        );
      }),
    );

    expect(results).toEqual([
      { ok: true, afterCommit: expect.any(Function) },
      0,
    ]);
    await expectFileOfAUntouched();
  });

  it("deletes the file only in afterCommit, once", async () => {
    const memory = world.storage;
    const deletedKeys: string[] = [];
    openStorage(
      {
        delete: async (key) => {
          deletedKeys.push(key);
          await memory.delete(key);
        },
      },
      memory,
    );

    const deleted = await inRequestOf(personOf(world.anna), (context) =>
      prisma.$transaction((tx) => deleteUpload(context, file.id, { tx })),
    );

    expect(await allUploads()).toEqual([]);
    expect(memory.keys()).toEqual([file.key]);
    expect(audited).toEqual([]);
    expect(delivered).toEqual([]);

    expect(deleted.ok).toBe(true);
    if (deleted.ok) {
      await deleted.afterCommit();
      await deleted.afterCommit();
    }
    expect(deletedKeys).toEqual([file.key]);
    expect(memory.keys()).toEqual([]);
    expect(audited).toHaveLength(1);
    expect(delivered).toHaveLength(1);
  });
});
