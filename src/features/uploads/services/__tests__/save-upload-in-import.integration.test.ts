import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { recordingUploadsRegistry } =
    await import("./server-upload-registry.fixture");
  return {
    ...recordingUploadsRegistry(),
    ...(await import("@/test/message-registry")).messageRegistry(),
  };
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { withTestPurposes } = await import("./server-upload-registry.fixture");
  return withTestPurposes(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  );
});

import {
  defineImport,
  defineImportStep,
  type ImportRowResult,
  type ImportStepContext,
  type ImportTransaction,
} from "@/shared/lib/import/define-import";
import { runImport } from "@/shared/lib/import/run-import";
import { prisma } from "@/shared/lib/prisma";
import { rowsOfOrganization } from "@/test/integration/organization-rows";
import { deleteUpload, saveUpload } from "../../api";
import type { SaveUploadInput } from "../../contracts/server-upload.types";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  closeStorage,
  INVOICE,
  openStorage,
  openWorld,
  ORG_A,
  ORG_B,
  pdfOfSize,
  personOf,
  seedFile,
  storedText,
  streamOf,
  type UploadWorld,
} from "./server-upload-world.fixture";

const FILE_ID = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";
const UNKNOWN_PERSON = "0190a000-0000-7000-8000-0000000000ff";

type Work = (
  tx: ImportTransaction,
  ctx: ImportStepContext,
  row: { id: string },
) => Promise<ImportRowResult>;

let world: UploadWorld;
let rowsOfB: Awaited<ReturnType<typeof rowsOfOrganization>>;

function importFiles(
  write: Work,
  { dryRun, ids = ["17"] }: { dryRun: boolean; ids?: string[] },
) {
  const definition = defineImport({
    key: "old-app",
    steps: [
      defineImportStep({
        name: "files",
        row: z.object({ id: z.string() }),
        write: (tx, row, ctx) => write(tx, ctx, row),
      }),
    ],
  });
  return runImport(definition, {
    organizationId: ORG_A,
    actorUserId: world.anna,
    rows: { files: ids.map((id) => ({ id })) },
    dryRun,
  });
}

const saveInvoice: Work = async (tx, ctx, row) => {
  const saved = await saveUpload(
    ctx.job,
    {
      id: ctx.id("file", row.id),
      purpose: "document",
      fileName: "invoice.pdf",
      content: bytesOf(INVOICE),
    },
    { tx },
  );
  if (!saved.ok) {
    expect(saved.code).toBe("uploads.exists");
    return "skipped";
  }
  await saved.afterCommit();
  return "created";
};

beforeEach(async () => {
  world = await openWorld();
  rowsOfB = await rowsOfOrganization(ORG_B);
});

afterEach(async () => {
  closeStorage();
  expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saveUpload in a dry run of an import", () => {
  it("shows the row in the transaction and stores no file, no audit entry and no row", async () => {
    const seen: unknown[] = [];

    const report = await importFiles(
      async (tx, ctx, row) => {
        const result = await saveInvoice(tx, ctx, row);
        seen.push(
          ...(await tx.upload.findMany({
            where: { organizationId: ctx.organizationId },
            select: { uploadedById: true, fileName: true, size: true },
          })),
          world.storage.keys(),
        );
        return result;
      },
      { dryRun: true },
    );

    expect(report).toMatchObject({
      dryRun: true,
      created: 1,
      failure: null,
      eventsDropped: 1,
      auditDropped: 1,
    });
    expect(seen).toEqual([
      { uploadedById: world.anna, fileName: "invoice.pdf", size: 19 },
      [],
    ]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(audited).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it("stores no file of a stream", async () => {
    const codes: unknown[] = [];

    await importFiles(
      async (tx, ctx) => {
        const saved = await saveUpload(
          ctx.job,
          {
            purpose: "scan",
            fileName: "scan.pdf",
            content: streamOf([pdfOfSize(1_500_000)], 1_500_000),
          },
          { tx },
        );
        codes.push(saved.ok ? saved.upload.size : saved.code);
        return "created";
      },
      { dryRun: true },
    );

    expect(codes).toEqual([1_500_000]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
  });

  it("finds a repeated id", async () => {
    const report = await importFiles(
      (tx, ctx) => saveInvoice(tx, ctx, { id: "17" }),
      { dryRun: true, ids: ["17", "18"] },
    );

    expect(report).toMatchObject({ created: 1, skipped: 1, failure: null });
  });

  it.each<[string, () => SaveUploadInput["content"], string, string?]>([
    ["1 MB and one byte", () => pdfOfSize(1_048_577), "uploads.too-large"],
    ["text", () => bytesOf("just some text"), "uploads.unsupported-type"],
    [
      "a stream that ends too early",
      () => streamOf([bytesOf(INVOICE)], 20),
      "uploads.incomplete",
    ],
    [
      "a stream that ends after its type was read",
      () => streamOf([pdfOfSize(1_048_576), new Uint8Array(100)], 1_048_677),
      "uploads.incomplete",
      "scan",
    ],
    [
      "a stream that sends more than it declared in its last chunk",
      () =>
        streamOf(
          [pdfOfSize(1_048_576), new Uint8Array(100), new Uint8Array(1)],
          1_048_676,
        ),
      "uploads.incomplete",
      "scan",
    ],
  ])(
    "checks the content and refuses %s",
    async (_name, content, code, purpose = "document") => {
      const codes: string[] = [];

      await importFiles(
        async (tx, ctx) => {
          const saved = await saveUpload(
            ctx.job,
            { purpose, fileName: "a.pdf", content: content() },
            { tx },
          );
          codes.push(saved.ok ? "saved" : saved.code);
          return "skipped";
        },
        { dryRun: true },
      );

      expect(codes).toEqual([code]);
      expect(await allUploads()).toEqual([]);
      expect(world.storage.keys()).toEqual([]);
    },
  );

  it("deletes nothing in the storage for a refused stream", async () => {
    const deletedKeys: string[] = [];
    const codes: string[] = [];
    openStorage(
      {
        delete: async (key) => {
          deletedKeys.push(key);
        },
      },
      world.storage,
    );

    await importFiles(
      async (tx, ctx) => {
        const saved = await saveUpload(
          ctx.job,
          {
            purpose: "scan",
            fileName: "scan.pdf",
            content: streamOf([pdfOfSize(1_500_000)], 1_500_001),
          },
          { tx },
        );
        codes.push(saved.ok ? "saved" : saved.code);
        return "skipped";
      },
      { dryRun: true },
    );

    expect(codes).toEqual(["uploads.incomplete"]);
    expect(deletedKeys).toEqual([]);
  });

  it("answers a step that forgets the transaction like a real save", async () => {
    const answers: unknown[] = [];

    const report = await importFiles(
      async (_tx, ctx) => {
        answers.push(
          await saveUpload(ctx.job, {
            id: FILE_ID,
            purpose: "document",
            fileName: "invoice.pdf",
            content: bytesOf(INVOICE),
          }),
        );
        return "created";
      },
      { dryRun: true },
    );

    expect(answers).toEqual([
      {
        ok: true,
        upload: {
          id: FILE_ID,
          url: `/api/uploads/${FILE_ID}`,
          fileName: "invoice.pdf",
          mimeType: "application/pdf",
          size: 19,
        },
        afterCommit: expect.any(Function),
      },
    ]);
    expect(report).toMatchObject({
      created: 1,
      failure: null,
      auditDropped: 1,
    });
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
  });

  it("answers uploads.storage-failed when the database refuses the row and the step forgets the transaction", async () => {
    const answers: unknown[] = [];

    await importFiles(
      async () => {
        answers.push(
          await saveUpload(personOf(UNKNOWN_PERSON), {
            purpose: "document",
            fileName: "invoice.pdf",
            content: bytesOf(INVOICE),
          }),
        );
        return "skipped";
      },
      { dryRun: true },
    );

    expect(answers).toEqual([{ ok: false, code: "uploads.storage-failed" }]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
  });

  it("stores nothing when the step forgets the transaction", async () => {
    const calls: string[] = [];

    await importFiles(
      async (_tx, ctx) => {
        calls.push("called");
        await saveUpload(ctx.job, {
          purpose: "document",
          fileName: "invoice.pdf",
          content: bytesOf(INVOICE),
        });
        return "created";
      },
      { dryRun: true },
    );

    expect(calls).toEqual(["called"]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(audited).toEqual([]);
  });
});

describe("saveUpload in a real run of an import", () => {
  it("stores the row, the file and an audit entry of the system, without an event", async () => {
    const report = await importFiles(saveInvoice, { dryRun: false });

    expect(report).toMatchObject({ created: 1, failure: null });
    const [row] = await allUploads();
    expect(row).toMatchObject({
      organizationId: ORG_A,
      uploadedById: world.anna,
      fileName: "invoice.pdf",
    });
    expect(world.storage.keys()).toEqual([row?.key]);
    expect(await storedText(world.storage, row?.key ?? "")).toBe(
      "%PDF-1.7\ninvoice 17",
    );
    expect(audited).toMatchObject([
      { action: "upload.created", entityId: row?.id, channel: "SYSTEM" },
    ]);
    expect(delivered).toEqual([]);
  });

  it("skips the file in a second run", async () => {
    await importFiles(saveInvoice, { dryRun: false });

    const second = await importFiles(saveInvoice, { dryRun: false });

    expect(second).toMatchObject({ created: 0, skipped: 1, failure: null });
    expect(await allUploads()).toHaveLength(1);
    expect(world.storage.keys()).toHaveLength(1);
    expect(audited).toHaveLength(1);
  });
});

describe("deleteUpload in a real run of an import", () => {
  class RowFailedError extends Error {
    name = "RowFailedError";
  }

  let file: { id: string; key: string };
  let rowsSeenByStorage: number[];
  let filesSeenByStep: string[];

  beforeEach(async () => {
    const memory = world.storage;
    file = await seedFile(memory, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "seeded.pdf",
    });
    rowsSeenByStorage = [];
    filesSeenByStep = [];
    openStorage(
      {
        delete: async (key) => {
          rowsSeenByStorage.push(
            await prisma.upload.count({ where: { organizationId: ORG_A } }),
          );
          await memory.delete(key);
        },
      },
      memory,
    );
  });

  const deleteFile: Work = async (tx, ctx) => {
    const deleted = await deleteUpload(ctx.job, file.id, { tx });
    if (deleted.ok) {
      await deleted.afterCommit();
    }
    filesSeenByStep.push(...world.storage.keys());
    return "created";
  };

  it("deletes the file only after the row is committed, when the step calls afterCommit early", async () => {
    const report = await importFiles(deleteFile, { dryRun: false });

    expect(report).toMatchObject({ created: 1, failure: null });
    expect(filesSeenByStep).toEqual([file.key]);
    expect(rowsSeenByStorage).toEqual([0]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(audited).toMatchObject([
      { action: "upload.deleted", entityId: file.id, channel: "SYSTEM" },
    ]);
    expect(delivered).toEqual([]);
  });

  it("deletes the file at once without the transaction, also when the row of the import fails afterwards", async () => {
    const report = await importFiles(
      async (_tx, ctx) => {
        await deleteUpload(ctx.job, file.id);
        filesSeenByStep.push(...world.storage.keys());
        throw new RowFailedError();
      },
      { dryRun: false },
    );

    expect(report).toMatchObject({
      created: 0,
      failure: { step: "files", row: 1, error: "RowFailedError" },
    });
    expect(rowsSeenByStorage).toEqual([0]);
    expect(filesSeenByStep).toEqual([]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
  });

  it("keeps the row and the file when the row of the import fails afterwards", async () => {
    const report = await importFiles(
      async (tx, ctx, row) => {
        await deleteFile(tx, ctx, row);
        throw new RowFailedError();
      },
      { dryRun: false },
    );

    expect(report).toMatchObject({
      created: 0,
      failure: { step: "files", row: 1, error: "RowFailedError" },
    });
    expect(filesSeenByStep).toEqual([file.key]);
    expect(rowsSeenByStorage).toEqual([]);
    expect(await allUploads()).toMatchObject([{ id: file.id }]);
    expect(world.storage.keys()).toEqual([file.key]);
    expect(audited).toEqual([]);
  });
});

describe("deleteUpload in a dry run of an import", () => {
  it.each([
    ["with the transaction", true],
    ["without the transaction", false],
  ])("keeps the row and the file %s", async (_name, passesTx) => {
    const file = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "seeded.pdf",
    });
    const calls: string[] = [];

    await importFiles(
      async (tx, ctx) => {
        calls.push("called");
        const deleted = await deleteUpload(
          ctx.job,
          file.id,
          passesTx ? { tx } : {},
        );
        if (deleted.ok) {
          await deleted.afterCommit();
        }
        return "skipped";
      },
      { dryRun: true },
    );

    expect(calls).toEqual(["called"]);
    expect(await allUploads()).toMatchObject([{ id: file.id }]);
    expect(world.storage.keys()).toEqual([file.key]);
    expect(audited).toEqual([]);
  });
});
