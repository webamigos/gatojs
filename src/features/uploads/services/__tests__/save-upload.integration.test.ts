import { setTimeout as pause } from "node:timers/promises";
import sharp from "sharp";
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

import type { ObjectStorage } from "@/features/storage/api";
import { prisma } from "@/shared/lib/prisma";
import { rowsOfOrganization } from "@/test/integration/organization-rows";
import { saveUpload } from "../../api";
import type {
  SaveUploadInput,
  SaveUploadResult,
} from "../../contracts/server-upload.types";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  closeStorage,
  inRequestOf,
  INVOICE,
  INVOICE_SIZE,
  openStorage,
  openWorld,
  ORG_A,
  ORG_B,
  OTHER_INVOICE,
  pdfOfSize,
  personOf,
  storedText,
  streamOf,
  type UploadWorld,
} from "./server-upload-world.fixture";

const FILE_ID = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";
const KEY_IN_A = `orgs/${ORG_A}/document/${FILE_ID}.pdf`;
const KEY_IN_B = `orgs/${ORG_B}/document/${FILE_ID}.pdf`;

let world: UploadWorld;

function saveAs(
  userId: string,
  organizationId: string,
  input: Partial<SaveUploadInput> = {},
): Promise<SaveUploadResult> {
  return inRequestOf(personOf(userId, organizationId), (context) =>
    saveUpload(context, {
      purpose: "document",
      fileName: "invoice.pdf",
      content: bytesOf(INVOICE),
      ...input,
    }),
  );
}

function save(input?: Partial<SaveUploadInput>): Promise<SaveUploadResult> {
  return saveAs(world.anna, ORG_A, input);
}

function brokenStream(): SaveUploadInput["content"] {
  return {
    size: INVOICE_SIZE,
    stream: new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("the source is gone"));
      },
    }),
  };
}

async function expectNothingSaved(): Promise<void> {
  expect(await allUploads()).toEqual([]);
  expect(world.storage.keys()).toEqual([]);
  expect(audited).toEqual([]);
  expect(delivered).toEqual([]);
}

beforeEach(async () => {
  world = await openWorld();
});

afterEach(closeStorage);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saveUpload as a person", () => {
  it("stores the row, the file, one event and one audit entry", async () => {
    const rowsOfB = await rowsOfOrganization(ORG_B);

    const saved = await save();

    expect(saved).toEqual({
      ok: true,
      upload: {
        id: expect.any(String),
        url: expect.any(String),
        fileName: "invoice.pdf",
        mimeType: "application/pdf",
        size: 19,
      },
      afterCommit: expect.any(Function),
    });
    if (!saved.ok) {
      return;
    }
    await saved.afterCommit();
    const { id, url } = saved.upload;
    const key = `orgs/${ORG_A}/document/${id}.pdf`;
    expect(url).toBe(`/api/uploads/${id}`);
    expect(await allUploads()).toEqual([
      {
        id,
        organizationId: ORG_A,
        uploadedById: world.anna,
        purpose: "document",
        key,
        fileName: "invoice.pdf",
        mimeType: "application/pdf",
        size: 19,
        visibility: "ORGANIZATION",
        createdAt: expect.any(Date),
      },
    ]);
    expect(world.storage.keys()).toEqual([key]);
    expect(await world.storage.get(key)).toEqual({
      body: bytesOf("%PDF-1.7\ninvoice 17"),
      contentType: "application/pdf",
    });
    expect(delivered).toMatchObject([
      {
        name: "uploads.created",
        organizationId: ORG_A,
        actorUserId: world.anna,
        payload: {
          uploadId: id,
          purpose: "document",
          mimeType: "application/pdf",
          size: 19,
        },
      },
    ]);
    expect(audited).toMatchObject([
      {
        organizationId: ORG_A,
        actorUserId: world.anna,
        action: "upload.created",
        entityType: "upload",
        entityId: id,
        newData: { purpose: "document", key, size: 19 },
      },
    ]);
    expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
  });

  it("announces the file without tx also when the caller forgets afterCommit", async () => {
    const saved = await save();

    expect(saved.ok).toBe(true);
    expect(delivered).toHaveLength(1);
    expect(audited).toHaveLength(1);
  });

  it("saves under the organization of the context when the input names another one", async () => {
    const input = {
      purpose: "document",
      fileName: "invoice.pdf",
      content: bytesOf(INVOICE),
      id: FILE_ID,
      organizationId: ORG_B,
      uploadedById: world.celina,
    };

    const saved = await inRequestOf(personOf(world.anna), (context) =>
      saveUpload(context, input),
    );

    expect(saved.ok).toBe(true);
    expect(await allUploads()).toMatchObject([
      { organizationId: ORG_A, uploadedById: world.anna, key: KEY_IN_A },
    ]);
    expect(world.storage.keys()).toEqual([KEY_IN_A]);
    expect(audited).toMatchObject([{ organizationId: ORG_A }]);
    expect(delivered).toMatchObject([{ organizationId: ORG_A }]);
  });

  it("resizes an image of a purpose with resizeImage", async () => {
    const png = await sharp({
      create: { width: 300, height: 30, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();

    const saved = await save({
      purpose: "avatar",
      fileName: "anna.png",
      content: new Uint8Array(png),
      id: FILE_ID,
    });

    expect(saved).toMatchObject({
      ok: true,
      upload: { mimeType: "image/jpeg", fileName: "anna.png" },
    });
    expect(await allUploads()).toMatchObject([
      { mimeType: "image/jpeg", visibility: "PUBLIC" },
    ]);
    const stored = await world.storage.get(
      `orgs/${ORG_A}/avatar/${FILE_ID}.jpg`,
    );
    const { width, format } = await sharp(stored?.body).metadata();
    expect({ width, format }).toEqual({ width: 100, format: "jpeg" });
  });
});

describe("saveUpload with a stream", () => {
  it("gives the same result as bytes", async () => {
    const saved = await save({
      id: FILE_ID,
      content: streamOf(
        [bytesOf("%PD"), bytesOf("F-1.7\ninv"), bytesOf("oice 17")],
        19,
      ),
    });

    expect(saved).toMatchObject({
      ok: true,
      upload: {
        id: FILE_ID,
        fileName: "invoice.pdf",
        mimeType: "application/pdf",
        size: 19,
      },
    });
    expect(await allUploads()).toMatchObject([
      { id: FILE_ID, uploadedById: world.anna, key: KEY_IN_A, size: 19 },
    ]);
    expect(await storedText(world.storage, KEY_IN_A)).toBe(
      "%PDF-1.7\ninvoice 17",
    );
    expect(audited).toHaveLength(1);
    expect(delivered).toHaveLength(1);
  });

  it("stores a stream that is larger than the part read for the type", async () => {
    const saved = await save({
      purpose: "scan",
      id: FILE_ID,
      content: streamOf(
        [pdfOfSize(1_500_000), pdfOfSize(1_000_000)],
        2_500_000,
      ),
    });

    expect(saved).toMatchObject({ ok: true, upload: { size: 2_500_000 } });
    const stored = await world.storage.get(`orgs/${ORG_A}/scan/${FILE_ID}.pdf`);
    expect(stored?.body.byteLength).toBe(2_500_000);
  });

  it.each([
    ["shorter than its size", () => streamOf([bytesOf(INVOICE)], 20)],
    ["longer than its size", () => streamOf([bytesOf(INVOICE)], 18)],
    ["broken", brokenStream],
  ])("stores nothing of a stream that is %s", async (_name, content) => {
    const saved = await save({ content: content() });

    expect(saved).toEqual({ ok: false, code: "uploads.incomplete" });
    await expectNothingSaved();
  });

  it.each([
    ["ends after its type was read", [pdfOfSize(1_500_000)]],
    ["sends more than it declared", [pdfOfSize(2_000_000), new Uint8Array(1)]],
  ])("stores nothing of a large stream that %s", async (_name, chunks) => {
    const saved = await save({
      purpose: "scan",
      content: streamOf(chunks, 2_000_000),
    });

    expect(saved).toEqual({ ok: false, code: "uploads.incomplete" });
    await expectNothingSaved();
  });

  it.each([[Number.NaN], [-1], [18.5]])(
    "refuses a stream whose size is %d",
    async (size) => {
      const saved = await save({
        content: streamOf([bytesOf(INVOICE)], size),
      });

      expect(saved).toEqual({ ok: false, code: "uploads.invalid-input" });
      await expectNothingSaved();
    },
  );
});

describe("the rules of the purpose in server code", () => {
  it("accepts a file of exactly 1 MB", async () => {
    const saved = await save({ content: pdfOfSize(1_048_576) });

    expect(saved).toMatchObject({ ok: true, upload: { size: 1_048_576 } });
  });

  it.each<[string, () => Partial<SaveUploadInput>, string]>([
    [
      "1 MB and one byte",
      () => ({ content: pdfOfSize(1_048_577) }),
      "uploads.too-large",
    ],
    [
      "a stream of 1 MB and one byte",
      () => ({ content: streamOf([pdfOfSize(1_048_577)], 1_048_577) }),
      "uploads.too-large",
    ],
    [
      "a text file with the name a.pdf",
      () => ({ fileName: "a.pdf", content: bytesOf("just some text") }),
      "uploads.unsupported-type",
    ],
    [
      "a stream of text with the name a.pdf",
      () => ({
        fileName: "a.pdf",
        content: streamOf([bytesOf("just some text")], 14),
      }),
      "uploads.unsupported-type",
    ],
    ["an empty file", () => ({ content: new Uint8Array() }), "uploads.empty"],
    [
      "an unknown purpose",
      () => ({ purpose: "secrets" }),
      "uploads.unknown-purpose",
    ],
    [
      "a broken image of a purpose with resizeImage",
      () => ({
        purpose: "avatar",
        content: new Uint8Array([
          137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0,
          1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 73, 68, 65, 84,
        ]),
      }),
      "uploads.invalid-image",
    ],
    [
      "a file name with a control character",
      () => ({ fileName: "invoice\n.pdf" }),
      "uploads.invalid-input",
    ],
    [
      "a file name of 256 characters",
      () => ({ fileName: "a".repeat(256) }),
      "uploads.invalid-input",
    ],
    [
      "an id that is not a UUID",
      () => ({ id: "../../secrets" }),
      "uploads.invalid-input",
    ],
  ])("refuses %s and stores nothing", async (_name, input, code) => {
    const saved = await save(input());

    expect(saved).toEqual({ ok: false, code });
    await expectNothingSaved();
  });
});

describe("a storage that fails", () => {
  const refuse = async () => {
    throw new Error("the disk is full");
  };

  it.each([
    ["bytes", () => bytesOf(INVOICE)],
    ["a stream", () => streamOf([bytesOf(INVOICE)], 19)],
  ])("leaves no row for %s", async (_name, content) => {
    world.storage = openStorage({ put: refuse, putStream: refuse });

    const saved = await save({ content: content() });

    expect(saved).toEqual({ ok: false, code: "uploads.storage-failed" });
    await expectNothingSaved();
  });

  it("leaves no row when the caller commits its transaction anyway", async () => {
    world.storage = openStorage({ put: refuse, putStream: refuse });

    const saved = await inRequestOf(personOf(world.anna), (context) =>
      prisma.$transaction((tx) =>
        saveUpload(
          context,
          {
            purpose: "document",
            fileName: "invoice.pdf",
            content: bytesOf(INVOICE),
          },
          { tx },
        ),
      ),
    );

    expect(saved).toEqual({ ok: false, code: "uploads.storage-failed" });
    await expectNothingSaved();
  });
});

describe("the same id twice", () => {
  it("answers uploads.exists and keeps the first file", async () => {
    await save({ id: FILE_ID });

    const second = await save({
      id: FILE_ID,
      fileName: "other.pdf",
      content: bytesOf(OTHER_INVOICE),
    });

    expect(second).toEqual({ ok: false, code: "uploads.exists" });
    expect(await allUploads()).toMatchObject([
      { id: FILE_ID, fileName: "invoice.pdf", size: 19 },
    ]);
    expect(world.storage.keys()).toEqual([KEY_IN_A]);
    expect(await storedText(world.storage, KEY_IN_A)).toBe(
      "%PDF-1.7\ninvoice 17",
    );
    expect(audited).toHaveLength(1);
    expect(delivered).toHaveLength(1);
  });

  it("keeps the first file when the second save has another purpose", async () => {
    await save({ id: FILE_ID });

    const second = await save({ id: FILE_ID, purpose: "scan" });

    expect(second).toEqual({ ok: false, code: "uploads.exists" });
    expect(await allUploads()).toMatchObject([{ purpose: "document" }]);
    expect(world.storage.keys()).toEqual([KEY_IN_A]);
  });

  it("keeps the file of another organization", async () => {
    await save({ id: FILE_ID });

    const second = await saveAs(world.celina, ORG_B, {
      id: FILE_ID,
      content: bytesOf(OTHER_INVOICE),
    });

    expect(second).toEqual({ ok: false, code: "uploads.exists" });
    expect(await allUploads()).toMatchObject([
      { organizationId: ORG_A, uploadedById: world.anna },
    ]);
    expect(await storedText(world.storage, KEY_IN_A)).toBe(
      "%PDF-1.7\ninvoice 17",
    );
    expect(await storedText(world.storage, KEY_IN_B)).toBeNull();
  });

  it("at the same moment saves one of them, with its own file", async () => {
    const memory = world.storage;
    const slow: Partial<ObjectStorage> = {
      put: async (...args) => {
        await pause(200);
        await memory.put(...args);
      },
      putStream: async (...args) => {
        await pause(200);
        await memory.putStream(...args);
      },
    };
    openStorage(slow, memory);

    const [first, second] = await Promise.all([
      save({ id: FILE_ID, fileName: "first.pdf" }),
      save({
        id: FILE_ID,
        fileName: "second.pdf",
        content: bytesOf(OTHER_INVOICE),
      }),
    ]);

    expect([first, second]).toContainEqual({
      ok: false,
      code: "uploads.exists",
    });
    expect([first.ok, second.ok]).toContain(true);
    const [row] = await allUploads();
    expect({
      fileName: row?.fileName,
      content: await storedText(memory, KEY_IN_A),
    }).toEqual(
      first.ok
        ? { fileName: "first.pdf", content: "%PDF-1.7\ninvoice 17" }
        : { fileName: "second.pdf", content: "%PDF-1.7\nanother file" },
    );
  });
});
