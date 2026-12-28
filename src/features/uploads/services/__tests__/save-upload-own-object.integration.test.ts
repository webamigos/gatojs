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
import { deleteUpload, saveUpload } from "../../api";
import type { SaveUploadInput } from "../../contracts/server-upload.types";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  cleanUpAfter,
  closeStorage,
  filesOfRows,
  inRequestOf,
  INVOICE,
  openStorage,
  openWorld,
  ORG_A,
  ORG_B,
  OTHER_INVOICE,
  personOf,
  releaseStalledStreams,
  rolledBack,
  STALLED_SIZE,
  stalledStream,
  type UploadWorld,
  watchedStream,
} from "./server-upload-world.fixture";

const FILE_ID = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";
const NEW_FILE = {
  id: FILE_ID,
  fileName: "new.pdf",
  text: "%PDF-1.7\nanother file",
};
const EXISTS = { ok: false, code: "uploads.exists" };
const FAILS_WHEN_IT_WAITS = 10_000;

let world: UploadWorld;

function save(input: Partial<SaveUploadInput> = {}) {
  return inRequestOf(personOf(world.anna), (context) =>
    saveUpload(context, {
      purpose: "document",
      fileName: "invoice.pdf",
      content: bytesOf(INVOICE),
      id: FILE_ID,
      ...input,
    }),
  );
}

function saveNewFile() {
  return save({ fileName: "new.pdf", content: bytesOf(OTHER_INVOICE) });
}

function deleteFile() {
  return inRequestOf(personOf(world.anna), (context) =>
    deleteUpload(context, FILE_ID),
  );
}

function recordWrites(): string[] {
  const memory = world.storage;
  const written: string[] = [];
  const writes: Partial<ObjectStorage> = {
    put: async (...args) => {
      written.push(args[0]);
      await memory.put(...args);
    },
    putStream: async (...args) => {
      written.push(args[0]);
      await memory.putStream(...args);
    },
  };
  openStorage(writes, memory);
  return written;
}

function beforeTheFirstRemoval(work: () => Promise<unknown>): void {
  const memory = world.storage;
  let pending = true;
  openStorage(
    {
      delete: async (key) => {
        if (pending) {
          pending = false;
          await work();
        }
        await memory.delete(key);
      },
    },
    memory,
  );
}

beforeEach(async () => {
  world = await openWorld();
});

afterEach(() => {
  releaseStalledStreams();
  closeStorage();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the storage key of a file saved with an id", () => {
  it("has the id and a random part", async () => {
    await save();

    const [row] = await allUploads();
    expect(row?.key).toMatch(
      /^orgs\/0190a000-0000-7000-8000-00000000a001\/document\/5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11-[A-Za-z0-9-]+\.pdf$/,
    );
    expect(world.storage.keys()).toEqual([row?.key]);
  });

  it("is another one for every save", async () => {
    const written = recordWrites();

    await save();
    await deleteFile();
    await saveNewFile();

    expect(written).toHaveLength(2);
    expect(new Set(written).size).toBe(2);
    expect(await filesOfRows(world.storage)).toEqual([NEW_FILE]);
  });
});

describe("an id that is taken", () => {
  it("is refused before the content is read or written", async () => {
    await save();
    const written = recordWrites();
    const file = watchedStream([bytesOf(OTHER_INVOICE)], 21);

    const second = await save({ content: file.content });

    expect(second).toEqual(EXISTS);
    expect(written).toEqual([]);
    expect(file.pulls()).toBe(0);
    expect(file.cancellations()).toBe(1);
  });

  it(
    "during the write is refused, and only the file of the other save stays",
    async () => {
      const slow = stalledStream();
      const slowSave = save({ purpose: "scan", content: slow.content });
      await slow.stalled;

      const quick = await saveNewFile();
      slow.release();

      expect(quick).toMatchObject({ ok: true, upload: { id: FILE_ID } });
      expect(await slowSave).toEqual(EXISTS);
      expect(await filesOfRows(world.storage)).toEqual([NEW_FILE]);
      expect(world.storage.keys()).toHaveLength(1);
      expect(audited).toHaveLength(1);
      expect(delivered).toHaveLength(1);
    },
    FAILS_WHEN_IT_WAITS,
  );

  it(
    "during the write is refused also when the written file cannot be removed",
    async () => {
      const memory = world.storage;
      openStorage(
        {
          delete: async () => {
            throw new Error("the disk is gone");
          },
        },
        memory,
      );
      const slow = stalledStream();
      const slowSave = save({ purpose: "scan", content: slow.content });
      await slow.stalled;
      await saveNewFile();
      slow.release();

      expect(await slowSave).toEqual(EXISTS);
      expect(memory.keys()).toHaveLength(2);

      openStorage({}, memory);
      await cleanUpAfter(24.1);
      expect(memory.keys()).toHaveLength(1);
      expect(await filesOfRows(memory)).toEqual([NEW_FILE]);
    },
    FAILS_WHEN_IT_WAITS,
  );
});

describe("two slow saves with one id at the same moment", () => {
  it.each([
    ["first", 0, 1],
    ["second", 1, 0],
  ])(
    "saves the one that started %s when it finishes first",
    async (_name, winner, loser) => {
      const files = [stalledStream(), stalledStream()];
      const saves = files.map(({ content }, index) =>
        save({ purpose: "scan", fileName: `${index}.pdf`, content }),
      );
      await Promise.all(files.map(({ stalled }) => stalled));

      files[winner]?.release();
      const won = await saves[winner];
      files[loser]?.release();
      const lost = await saves[loser];

      expect(won).toMatchObject({
        ok: true,
        upload: { id: FILE_ID, size: STALLED_SIZE },
      });
      expect(lost).toEqual(EXISTS);
      const rows = await allUploads();
      expect(rows).toMatchObject([
        { id: FILE_ID, fileName: `${winner}.pdf`, size: 1_048_676 },
      ]);
      expect(world.storage.keys()).toEqual([rows[0]?.key]);
    },
    FAILS_WHEN_IT_WAITS,
  );
});

describe("a save that overlaps the removal of an older file with its id", () => {
  it("keeps its file when the older one is deleted", async () => {
    const results: unknown[] = [];
    await save();
    beforeTheFirstRemoval(async () => {
      results.push(await saveNewFile());
    });

    const deleted = await deleteFile();

    expect(deleted.ok).toBe(true);
    expect(results).toMatchObject([{ ok: true }]);
    expect(await filesOfRows(world.storage)).toEqual([NEW_FILE]);
    expect(world.storage.keys()).toHaveLength(1);
  });

  it("keeps its file when the cleanup deletes the file of a rolled-back save", async () => {
    const results: unknown[] = [];
    await inRequestOf(personOf(world.anna), (context) =>
      rolledBack(async (tx) => {
        await saveUpload(
          context,
          {
            purpose: "document",
            fileName: "invoice.pdf",
            content: bytesOf(INVOICE),
            id: FILE_ID,
          },
          { tx },
        );
      }),
    );
    beforeTheFirstRemoval(async () => {
      results.push(await saveNewFile());
    });

    await cleanUpAfter(24.1);

    expect(results).toMatchObject([{ ok: true }]);
    expect(await filesOfRows(world.storage)).toEqual([NEW_FILE]);
    expect(world.storage.keys()).toHaveLength(1);
  });
});

describe("a context of another organization in a request of A", () => {
  const input = () => ({
    purpose: "document",
    fileName: "invoice.pdf",
    content: bytesOf(INVOICE),
  });
  const contextOfB = {
    organizationId: ORG_B,
    apiKeyId: "0190a000-0000-7000-8000-00000000c002",
  };

  it.each([
    ["with an id", { id: FILE_ID }, false],
    ["without an id", {}, false],
    ["with a transaction", {}, true],
  ])("writes nothing for B %s", async (_name, id, usesTx) => {
    const written = recordWrites();

    const [outcome] = await Promise.allSettled([
      inRequestOf({ ...contextOfB, organizationId: ORG_A }, () =>
        usesTx
          ? prisma.$transaction((tx) =>
              saveUpload(contextOfB, { ...input(), ...id }, { tx }),
            )
          : saveUpload(contextOfB, { ...input(), ...id }),
      ),
    ]);

    expect(outcome).not.toMatchObject({ value: { ok: true } });
    expect(written).toEqual([]);
    expect(await allUploads()).toEqual([]);
  });
});
