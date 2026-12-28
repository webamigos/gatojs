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
import { captureLogs } from "@/test/logs";
import { saveUpload } from "../../api";
import type {
  SaveUploadInput,
  SaveUploadOptions,
  ServerUploadContext,
} from "../../contracts/server-upload.types";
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
  pdfOfSize,
  personOf,
  releaseStalledStreams,
  stalledStream,
  type UploadWorld,
  watchedStream,
} from "./server-upload-world.fixture";

const FILE_ID = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";
const FAILS_WHEN_IT_WAITS = 15_000;
const STOPPED = new Error("the caller stopped waiting");

let world: UploadWorld;

function save(
  input: Partial<SaveUploadInput>,
  options?: SaveUploadOptions,
  context: ServerUploadContext = personOf(world.anna),
) {
  return inRequestOf(context, () =>
    saveUpload(
      context,
      {
        purpose: "document",
        fileName: "invoice.pdf",
        content: bytesOf(INVOICE),
        ...input,
      },
      options,
    ),
  );
}

function errorOf(saving: Promise<unknown>): Promise<unknown> {
  return saving.then(
    () => "saved",
    (error: unknown) => error,
  );
}

function jobOfAnna(signal: AbortSignal) {
  return {
    ...createTestJobContext({
      organizationId: ORG_A,
      actorUserId: world.anna,
    }),
    organizationId: ORG_A,
    signal,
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

afterEach(() => {
  releaseStalledStreams();
  closeStorage();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a save that the caller stops", () => {
  it.each([
    ["in the type check", undefined],
    ["in the write", undefined],
    ["in the type check", FILE_ID],
    ["in the write", FILE_ID],
  ] as const)(
    "while its stream stalls %s (id: %s) rejects with the reason and stores nothing",
    async (where, id) => {
      const file = stalledStream(where);
      const stop = new AbortController();
      const outcome = errorOf(
        save(
          { purpose: "scan", content: file.content, id },
          { signal: stop.signal },
        ),
      );
      await file.stalled;

      stop.abort(STOPPED);

      expect(await outcome).toBe(STOPPED);
      expect(file.cancellations()).toBe(1);
      await expectNothingSaved();
    },
    FAILS_WHEN_IT_WAITS,
  );

  it(
    "in a job ends with the signal of the job",
    async () => {
      const file = stalledStream();
      const timeout = new AbortController();
      const outcome = errorOf(
        save(
          { purpose: "scan", content: file.content },
          undefined,
          jobOfAnna(timeout.signal),
        ),
      );
      await file.stalled;

      timeout.abort(STOPPED);

      expect(await outcome).toBe(STOPPED);
      expect(file.cancellations()).toBe(1);
      await expectNothingSaved();
    },
    FAILS_WHEN_IT_WAITS,
  );

  it(
    "in a job ends with the signal that was given",
    async () => {
      const file = stalledStream();
      const stop = new AbortController();
      const outcome = errorOf(
        save(
          { purpose: "scan", content: file.content },
          { signal: stop.signal },
          jobOfAnna(new AbortController().signal),
        ),
      );
      await file.stalled;

      stop.abort(STOPPED);

      expect(await outcome).toBe(STOPPED);
      await expectNothingSaved();
    },
    FAILS_WHEN_IT_WAITS,
  );

  it("before it starts reads and stores nothing of a stream", async () => {
    const file = watchedStream([bytesOf(INVOICE)], 19);

    const outcome = await errorOf(
      save({ content: file.content }, { signal: AbortSignal.abort(STOPPED) }),
    );

    expect(outcome).toBe(STOPPED);
    expect(file.pulls()).toBe(0);
    expect(file.cancellations()).toBe(1);
    await expectNothingSaved();
  });

  it("before it starts stores nothing of bytes", async () => {
    const outcome = await errorOf(
      save({}, { signal: AbortSignal.abort(STOPPED) }),
    );

    expect(outcome).toBe(STOPPED);
    await expectNothingSaved();
  });
});

describe("a save that the caller stops between two steps", () => {
  it.each([
    ["bytes", undefined],
    ["bytes with an id", FILE_ID],
  ])(
    "after the file is written and before its row removes the file (%s)",
    async (_name, id) => {
      const stop = new AbortController();
      const memory = world.storage;
      const filesWhenStopped: number[] = [];
      openStorage(
        {
          put: async (...args) => {
            await memory.put(...args);
            filesWhenStopped.push(memory.keys().length);
            stop.abort(STOPPED);
          },
        },
        memory,
      );

      const outcome = await errorOf(save({ id }, { signal: stop.signal }));

      expect(filesWhenStopped).toEqual([1]);
      expect(outcome).toBe(STOPPED);
      await expectNothingSaved();
    },
  );

  it("before the file is written never calls the storage", async () => {
    const written: string[] = [];
    const memory = world.storage;
    openStorage(
      {
        put: async (...args) => {
          written.push(args[0]);
          await memory.put(...args);
        },
      },
      memory,
    );
    const stop = new AbortController();

    const outcome = errorOf(save({}, { signal: stop.signal }));
    stop.abort(STOPPED);

    expect(await outcome).toBe(STOPPED);
    expect(written).toEqual([]);
    await expectNothingSaved();
  });

  it("is reported as stopped also when its id is already taken", async () => {
    const first = await save({ id: FILE_ID });
    const stop = new AbortController();

    const outcome = errorOf(save({ id: FILE_ID }, { signal: stop.signal }));
    stop.abort(STOPPED);

    expect(first.ok).toBe(true);
    expect(await outcome).toBe(STOPPED);
    expect(await allUploads()).toMatchObject([{ id: FILE_ID }]);
    expect(world.storage.keys()).toHaveLength(1);
  });

  it(
    "in the write is not logged as a failure of the storage",
    async () => {
      const logs = captureLogs({ level: "error" });
      try {
        const file = stalledStream();
        const stop = new AbortController();
        const memory = world.storage;
        openStorage(
          {
            putStream: async (_key, body) => {
              await new Response(body).bytes();
              throw new Error("the connection to the storage is closed");
            },
          },
          memory,
        );
        const outcome = errorOf(
          save(
            { purpose: "scan", content: file.content },
            { signal: stop.signal },
          ),
        );
        await file.stalled;

        stop.abort(STOPPED);

        expect(await outcome).toBe(STOPPED);
        expect(logs.records).toEqual([]);
      } finally {
        logs.restore();
      }
    },
    FAILS_WHEN_IT_WAITS,
  );
});

describe("the stream of a refused file", () => {
  it.each<[string, Uint8Array, number, Partial<SaveUploadInput>, string]>([
    [
      "an invalid file name",
      bytesOf(INVOICE),
      19,
      { fileName: "invoice\n.pdf" },
      "uploads.invalid-input",
    ],
    [
      "an invalid id",
      bytesOf(INVOICE),
      19,
      { id: "not-a-uuid" },
      "uploads.invalid-input",
    ],
    ["an invalid size", bytesOf(INVOICE), 18.5, {}, "uploads.invalid-input"],
    [
      "an unknown purpose",
      bytesOf(INVOICE),
      19,
      { purpose: "secrets" },
      "uploads.unknown-purpose",
    ],
    ["the size 0", bytesOf(INVOICE), 0, {}, "uploads.empty"],
    [
      "a size over the limit",
      pdfOfSize(20),
      1_048_577,
      {},
      "uploads.too-large",
    ],
    [
      "a wrong type",
      bytesOf("just some text"),
      14,
      {},
      "uploads.unsupported-type",
    ],
    [
      "more bytes than its size",
      bytesOf(INVOICE),
      18,
      {},
      "uploads.incomplete",
    ],
  ])("is cancelled for %s", async (_name, chunk, size, input, code) => {
    const file = watchedStream([chunk], size);

    const saved = await save({ content: file.content, ...input });

    expect(saved).toEqual({ ok: false, code });
    expect(file.cancellations()).toBe(1);
  });

  it("is cancelled when the storage fails", async () => {
    world.storage = openStorage({
      putStream: async () => {
        throw new Error("the disk is full");
      },
    });
    const file = watchedStream([bytesOf(INVOICE)], 19);

    const saved = await save({ content: file.content });

    expect(saved).toEqual({ ok: false, code: "uploads.storage-failed" });
    expect(file.cancellations()).toBe(1);
  });

  it("does not change the answer when it cannot be cancelled", async () => {
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        throw new Error("the source does not answer");
      },
    });

    const saved = await save({
      fileName: "invoice\n.pdf",
      content: { stream, size: 19 },
    });

    expect(saved).toEqual({ ok: false, code: "uploads.invalid-input" });
  });

  it("is left alone when somebody else reads it", async () => {
    const file = watchedStream([bytesOf(INVOICE)], 19);
    const reader = file.content.stream.getReader();

    const saved = await save({ content: file.content });

    expect(saved).toEqual({ ok: false, code: "uploads.invalid-input" });
    expect(file.cancellations()).toBe(0);
    expect((await reader.read()).value).toEqual(bytesOf(INVOICE));
  });
});
