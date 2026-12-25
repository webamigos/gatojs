import { getEventListeners } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import { StorageLengthError } from "../storage-errors";

const SETTLE_MS = 100;

export const bytes = (text: string) => new TextEncoder().encode(text);

export function closedSource(
  ...chunks: Uint8Array[]
): ReadableStream<Uint8Array> {
  const waiting = [...chunks];
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const next = waiting.shift();
        if (next === undefined) {
          controller.close();
          return;
        }
        controller.enqueue(next);
      },
    },
    { highWaterMark: 0 },
  );
}

export function openSource(cancelFailure?: Error) {
  const pulled = vi.fn<() => void>();
  const cancelled = vi.fn<(reason: unknown) => void>();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>(
    {
      start(created) {
        controller = created;
      },
      pull() {
        pulled();
      },
      cancel(reason) {
        cancelled(reason);
        if (cancelFailure !== undefined) {
          throw cancelFailure;
        }
      },
    },
    { highWaterMark: 0 },
  );
  return {
    stream,
    pulled,
    cancelled,
    push: (text: string) => controller.enqueue(bytes(text)),
    pushRaw: (chunk: unknown) => controller.enqueue(chunk as Uint8Array),
    close: () => controller.close(),
    fail: (error: Error) => controller.error(error),
  };
}

export function outcomeOf(write: Promise<void>): Promise<unknown> {
  return write.then(
    () => "stored",
    (error: unknown) => error,
  );
}

export function settledWithinASecond<T>(
  promise: Promise<T>,
): Promise<T | "still waiting after one second"> {
  return Promise.race([
    promise,
    delay(1000, "still waiting after one second" as const),
  ]);
}

export async function withUnhandledRejections<T>(
  run: () => Promise<T>,
): Promise<{ result: T; unhandled: unknown[] }> {
  const unhandled: unknown[] = [];
  const collect = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on("unhandledRejection", collect);
  try {
    const result = await run();
    await delay(20);
    return { result, unhandled };
  } finally {
    process.off("unhandledRejection", collect);
  }
}

export const CANCEL_CASES: [string, Error | undefined][] = [
  ["a source that cancels cleanly", undefined],
  ["a source whose cancel rejects", new Error("cancel failed")],
];

export async function readBytes(
  stream: ReadableStream<Uint8Array>,
): Promise<number[]> {
  const collected: number[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return collected;
    }
    collected.push(...value);
  }
}

export async function storedText(
  storage: ObjectStorage,
  key: string,
): Promise<string | null> {
  const stored = await storage.getStream(key);
  if (stored === null) {
    return null;
  }
  return new TextDecoder().decode(new Uint8Array(await readBytes(stored.body)));
}

export const text = (contentLength: number) => ({
  contentType: "text/plain",
  contentLength,
});

const sourceError = new Error("the sender went away");

export const FAILING_WRITES: [
  string,
  () => { stream: ReadableStream<Uint8Array>; error: unknown },
][] = [
  [
    "the source fails after the first chunk",
    () => {
      const source = openSource();
      source.push("abc");
      setTimeout(() => source.fail(sourceError), 20);
      return { stream: source.stream, error: sourceError };
    },
  ],
  [
    "the source fails after all the promised bytes",
    () => {
      const source = openSource();
      source.push("abcdef");
      setTimeout(() => source.fail(sourceError), 20);
      return { stream: source.stream, error: sourceError };
    },
  ],
  [
    "the source fails before the first chunk",
    () => {
      const source = openSource();
      source.fail(sourceError);
      return { stream: source.stream, error: sourceError };
    },
  ],
  [
    "one chunk is a byte too long",
    () => ({
      stream: closedSource(bytes("abcdefg")),
      error: expect.objectContaining({ name: "StorageLengthError" }),
    }),
  ],
  [
    "the seventh byte comes in its own chunk",
    () => ({
      stream: closedSource(bytes("abcdef"), bytes("g")),
      error: expect.objectContaining({ name: "StorageLengthError" }),
    }),
  ],
  [
    "the source ends one byte too early",
    () => ({
      stream: closedSource(bytes("abc"), bytes("de")),
      error: expect.objectContaining({ name: "StorageLengthError" }),
    }),
  ],
  [
    "the source ends without a byte",
    () => ({
      stream: closedSource(),
      error: expect.objectContaining({ name: "StorageLengthError" }),
    }),
  ],
];

const cutBytes = fc
  .uint8Array({ minLength: 0, maxLength: 24 })
  .chain((whole) =>
    fc.record({
      whole: fc.constant(whole),
      cuts: fc.array(fc.nat({ max: whole.length }), { maxLength: 5 }),
    }),
  )
  .map(({ whole, cuts }) => {
    const edges = [0, ...cuts.sort((a, b) => a - b), whole.length];
    return {
      whole,
      chunks: edges
        .slice(1)
        .map((end, index) => whole.slice(edges[index], end)),
    };
  });

export function describeObjectStreams(options: {
  label: string;
  open: () => ObjectStorage;
  storedContentType: string | undefined;
}): void {
  describe(`object streams on ${options.label}`, () => {
    let storage: ObjectStorage;
    let directory: string;
    let key: string;

    beforeEach(() => {
      storage = options.open();
      directory = `orgs/org1/streams-${crypto.randomUUID()}/`;
      key = `${directory}a.txt`;
    });

    async function listedKeys(prefix: string): Promise<string[]> {
      return (await storage.list(prefix)).items.map((item) => item.key);
    }

    it("returns the same six bytes that arrived in three chunks", async () => {
      await expect(
        storage.putStream(
          key,
          closedSource(bytes("ab"), bytes("cd"), bytes("ef")),
          text(6),
        ),
      ).resolves.toBeUndefined();

      const stored = await storage.getStream(key);

      expect(stored!.body).toBeInstanceOf(ReadableStream);
      expect(stored!.contentLength).toBe(6);
      expect(stored!.contentType).toBe(options.storedContentType);
      expect(await readBytes(stored!.body)).toEqual([
        97, 98, 99, 100, 101, 102,
      ]);
      expect(await storage.size(key)).toBe(6);
      expect(await listedKeys(directory)).toEqual([key]);
    });

    it("delivers the body in Uint8Array chunks and keeps binary bytes", async () => {
      await storage.putStream(
        key,
        closedSource(new Uint8Array([0, 255, 1]), new Uint8Array([254, 128])),
        text(5),
      );

      const stored = await storage.getStream(key);
      const reader = stored!.body.getReader();
      const first = await reader.read();

      expect(first.value).toBeInstanceOf(Uint8Array);
      await reader.cancel();
      const again = await storage.getStream(key);
      expect(await readBytes(again!.body)).toEqual([0, 255, 1, 254, 128]);
    });

    it("shares objects between the stream functions and put and get", async () => {
      await storage.putStream(key, closedSource(bytes("abcdef")), text(6));
      await storage.put(`${directory}b.txt`, bytes("whole"), "text/plain");

      expect(Array.from((await storage.get(key))!.body)).toEqual([
        97, 98, 99, 100, 101, 102,
      ]);
      expect(await storedText(storage, `${directory}b.txt`)).toBe("whole");
    });

    it("does not count an empty chunk as data or as the end", async () => {
      await storage.putStream(
        key,
        closedSource(
          bytes(""),
          bytes("abc"),
          bytes(""),
          bytes("def"),
          bytes(""),
        ),
        text(6),
      );
      const tooLong = await outcomeOf(
        storage.putStream(
          `${directory}long.txt`,
          closedSource(bytes("abcdef"), bytes(""), bytes("g")),
          text(6),
        ),
      );

      expect(await storedText(storage, key)).toBe("abcdef");
      expect(tooLong).toBeInstanceOf(StorageLengthError);
      expect(await storage.getStream(`${directory}long.txt`)).toBeNull();
    });

    it("replaces a longer object with the bytes of a finished stream", async () => {
      await storage.put(key, bytes("0123456789"), "text/plain");

      await storage.putStream(key, closedSource(bytes("abcdef")), text(6));

      expect(await storedText(storage, key)).toBe("abcdef");
      expect(await storage.size(key)).toBe(6);
    });

    it("returns null for the stream and the size of a missing object", async () => {
      expect(await storage.getStream(key)).toBeNull();
      expect(await storage.size(key)).toBeNull();
    });

    it("refuses a longer source at once, names the error and cancels the source", async () => {
      const source = openSource();
      source.push("abcdefg");

      const error = await outcomeOf(
        storage.putStream(key, source.stream, text(6)),
      );

      expect(error).toBeInstanceOf(StorageLengthError);
      expect(error).toBeInstanceOf(Error);
      expect(error).toHaveProperty("name", "StorageLengthError");
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(await storage.getStream(key)).toBeNull();
    });

    it("refuses a seventh byte that comes later than the first six and cancels the source", async () => {
      const source = openSource();
      source.push("abcdef");
      const outcome = outcomeOf(storage.putStream(key, source.stream, text(6)));
      await delay(SETTLE_MS);
      source.push("g");

      expect(await outcome).toBeInstanceOf(StorageLengthError);
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(await storage.getStream(key)).toBeNull();
      expect(await listedKeys(directory)).toEqual([]);
    });

    it("does not store the object before the source has ended", async () => {
      const source = openSource();
      source.push("abcdef");
      const outcome = outcomeOf(storage.putStream(key, source.stream, text(6)));
      await delay(SETTLE_MS);

      expect(await storage.getStream(key)).toBeNull();
      expect(await storage.size(key)).toBeNull();

      source.close();
      expect(await outcome).toBe("stored");
      expect(await storedText(storage, key)).toBe("abcdef");
    });

    it.each(FAILING_WRITES)(
      "passes the error on and stores nothing when %s",
      async (_label, failing) => {
        const { stream, error } = failing();

        const outcome = await outcomeOf(
          storage.putStream(key, stream, text(6)),
        );

        expect(outcome).toEqual(error);
        expect(await storage.getStream(key)).toBeNull();
        expect(await listedKeys(directory)).toEqual([]);
      },
    );

    it("rejects with the very error object of the source", async () => {
      const source = openSource();
      const failure = new TypeError("client disconnected");
      source.push("abc");
      const outcome = outcomeOf(storage.putStream(key, source.stream, text(6)));
      await delay(20);
      source.fail(failure);

      expect(await outcome).toBe(failure);
    });

    it.each(FAILING_WRITES)(
      "keeps the old object when %s",
      async (_label, failing) => {
        await storage.put(key, bytes("old"), "text/plain");
        const { stream, error } = failing();

        const outcome = await outcomeOf(
          storage.putStream(key, stream, text(6)),
        );

        expect(outcome).toEqual(error);
        expect(await storedText(storage, key)).toBe("old");
        expect(await listedKeys(directory)).toEqual([key]);
      },
    );

    it("stores an object of zero bytes", async () => {
      await storage.putStream(key, closedSource(), text(0));

      const stored = await storage.getStream(key);

      expect(stored).not.toBeNull();
      expect(stored!.contentLength).toBe(0);
      expect(await readBytes(stored!.body)).toEqual([]);
      expect(await storage.size(key)).toBe(0);
    });

    it("refuses a byte when the length is zero", async () => {
      const outcome = await outcomeOf(
        storage.putStream(key, closedSource(bytes("a")), text(0)),
      );

      expect(outcome).toBeInstanceOf(StorageLengthError);
      expect(await storage.getStream(key)).toBeNull();
    });

    it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      "refuses the length %d before it reads the source, and cancels it",
      async (contentLength) => {
        await storage.put(key, bytes("old"), "text/plain");
        const source = openSource();

        const outcome = await outcomeOf(
          storage.putStream(key, source.stream, text(contentLength)),
        );

        expect(outcome).toBeInstanceOf(StorageLengthError);
        expect(source.pulled).not.toHaveBeenCalled();
        expect(source.cancelled).toHaveBeenCalledTimes(1);
        expect(await storedText(storage, key)).toBe("old");
      },
    );

    it.each([
      ["too long", 6],
      ["of an invalid length", -1],
    ])(
      "reports the length of a write that is %s even when the cancel of the source rejects",
      async (_label, contentLength) => {
        const source = openSource(new Error("cancel failed"));
        source.push("abcdefg");

        const { result, unhandled } = await withUnhandledRejections(() =>
          outcomeOf(storage.putStream(key, source.stream, text(contentLength))),
        );

        expect(result).toBeInstanceOf(StorageLengthError);
        expect(source.cancelled).toHaveBeenCalledTimes(1);
        expect(unhandled).toEqual([]);
        expect(await storage.getStream(key)).toBeNull();
      },
    );

    it("stores an empty object when its silent source ends after 200 ms", async () => {
      const source = openSource();
      const outcome = outcomeOf(storage.putStream(key, source.stream, text(0)));
      await delay(200);
      source.close();

      expect(await settledWithinASecond(outcome)).toBe("stored");
      expect(await storage.size(key)).toBe(0);
    });

    it("refuses a byte that comes after 200 ms when the length is zero", async () => {
      const source = openSource();
      const outcome = outcomeOf(storage.putStream(key, source.stream, text(0)));
      await delay(200);
      source.push("a");

      expect(await settledWithinASecond(outcome)).toBeInstanceOf(
        StorageLengthError,
      );
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(await storage.getStream(key)).toBeNull();
    });

    it("does not read the source when the signal was aborted before the call", async () => {
      await storage.put(key, bytes("old"), "text/plain");
      const source = openSource();
      const reason = new Error("the upload was stopped");

      const outcome = await settledWithinASecond(
        outcomeOf(
          storage.putStream(key, source.stream, {
            ...text(6),
            signal: AbortSignal.abort(reason),
          }),
        ),
      );

      expect(outcome).toBe(reason);
      expect(source.pulled).not.toHaveBeenCalled();
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(await storedText(storage, key)).toBe("old");
    });

    it.each([
      ["before the first byte", [], 6],
      ["after the first chunk", ["abc"], 6],
      ["after all the promised bytes", ["abc", "def"], 6],
      ["while an empty object waits for its end", [], 0],
    ])(
      "stops a silent write with the reason of the signal %s",
      async (_label, chunks, contentLength) => {
        await storage.put(`${directory}old.txt`, bytes("old"), "text/plain");
        const abort = new AbortController();
        const reason = new Error("the upload was stopped");
        const fresh = openSource();
        const replacing = openSource();
        for (const chunk of chunks) {
          fresh.push(chunk);
          replacing.push(chunk);
        }
        const options = { ...text(contentLength), signal: abort.signal };
        const outcomes = Promise.all([
          outcomeOf(storage.putStream(key, fresh.stream, options)),
          outcomeOf(
            storage.putStream(`${directory}old.txt`, replacing.stream, options),
          ),
        ]);
        await delay(SETTLE_MS);
        abort.abort(reason);

        const settled = await settledWithinASecond(outcomes);

        expect(settled).toEqual([reason, reason]);
        expect(settled[0]).toBe(reason);
        expect(settled[1]).toBe(reason);
        expect(fresh.cancelled.mock.calls).toEqual([[reason]]);
        expect(replacing.cancelled.mock.calls).toEqual([[reason]]);
        expect(await storage.getStream(key)).toBeNull();
        expect(await storedText(storage, `${directory}old.txt`)).toBe("old");
        expect(await listedKeys(directory)).toEqual([`${directory}old.txt`]);
      },
    );

    it("rejects with an AbortError when the signal has no reason of its own", async () => {
      const abort = new AbortController();
      const source = openSource();
      source.push("abc");
      const outcome = outcomeOf(
        storage.putStream(key, source.stream, {
          ...text(6),
          signal: abort.signal,
        }),
      );
      await delay(20);
      abort.abort();

      const settled = await settledWithinASecond(outcome);

      expect(settled).toBe(abort.signal.reason);
      expect(settled).toHaveProperty("name", "AbortError");
    });

    it("keeps the reason of the signal when the cancel of the source rejects", async () => {
      const abort = new AbortController();
      const reason = new Error("the upload was stopped");
      const source = openSource(new Error("cancel failed"));
      source.push("abc");

      const { result, unhandled } = await withUnhandledRejections(async () => {
        const outcome = outcomeOf(
          storage.putStream(key, source.stream, {
            ...text(6),
            signal: abort.signal,
          }),
        );
        await delay(20);
        abort.abort(reason);
        return settledWithinASecond(outcome);
      });

      expect(result).toBe(reason);
      expect(unhandled).toEqual([]);
    });

    it.each([
      ["a successful write", "abcdef", "stored"],
      [
        "a failed write",
        "abcdefg",
        expect.objectContaining({ name: "StorageLengthError" }),
      ],
    ])(
      "leaves no abort listener on the signal after %s",
      async (_label, content, expected) => {
        const { signal } = new AbortController();

        const outcome = await outcomeOf(
          storage.putStream(key, closedSource(bytes(content)), {
            ...text(6),
            signal,
          }),
        );

        expect(outcome).toEqual(expected);
        expect(getEventListeners(signal, "abort")).toEqual([]);
      },
    );

    it("changes nothing when the signal is aborted after the write", async () => {
      const abort = new AbortController();
      const source = openSource();
      source.push("abcdef");
      source.close();

      const { result, unhandled } = await withUnhandledRejections(async () => {
        const outcome = await outcomeOf(
          storage.putStream(key, source.stream, {
            ...text(6),
            signal: abort.signal,
          }),
        );
        abort.abort(new Error("too late"));
        return outcome;
      });

      expect(result).toBe("stored");
      expect(unhandled).toEqual([]);
      expect(source.cancelled).not.toHaveBeenCalled();
      expect(await storedText(storage, key)).toBe("abcdef");
    });

    it.each([
      ["first", []],
      ["second", ["abc"]],
    ])(
      "refuses a %s chunk that is a string instead of bytes",
      async (_label, before) => {
        const source = openSource();
        for (const chunk of before) {
          source.push(chunk);
        }
        source.pushRaw("abc");

        const outcome = await settledWithinASecond(
          outcomeOf(storage.putStream(key, source.stream, text(6))),
        );

        expect(outcome).toBeInstanceOf(TypeError);
        expect(outcome).toHaveProperty(
          "message",
          "Stream chunks must be Uint8Array",
        );
        expect(source.cancelled).toHaveBeenCalledTimes(1);
        expect(await storage.getStream(key)).toBeNull();
        expect(await listedKeys(directory)).toEqual([]);
      },
    );

    it("can read an object again after a reader cancelled its stream", async () => {
      await storage.put(key, bytes("abcdef"), "text/plain");
      const unread = await storage.getStream(key);

      await expect(unread!.body.cancel()).resolves.toBeUndefined();

      expect(await storedText(storage, key)).toBe("abcdef");
    });

    it("lists only finished objects while a write is running", async () => {
      await storage.put(`${directory}done.txt`, bytes("done"), "text/plain");
      const source = openSource();
      source.push("abc");
      const outcome = outcomeOf(storage.putStream(key, source.stream, text(6)));
      await delay(SETTLE_MS);

      const during = await listedKeys(directory);
      const prefixes = (await storage.listPrefixes(directory)).prefixes;
      source.push("def");
      source.close();

      expect(await outcome).toBe("stored");
      expect(during).toEqual([`${directory}done.txt`]);
      expect(prefixes).toEqual([]);
      expect(await listedKeys(directory)).toEqual([
        key,
        `${directory}done.txt`,
      ]);
    });

    it("lists objects whose own names look like temporary files", async () => {
      await storage.putStream(
        `${directory}a.tmp`,
        closedSource(bytes("a")),
        text(1),
      );
      await storage.putStream(
        `${directory}b.part`,
        closedSource(bytes("b")),
        text(1),
      );

      expect(await listedKeys(directory)).toEqual([
        `${directory}a.tmp`,
        `${directory}b.part`,
      ]);
    });

    it("keeps two overlapping writes of one key apart", async () => {
      const slow = openSource();
      slow.push("slo");
      const slowOutcome = outcomeOf(
        storage.putStream(key, slow.stream, text(6)),
      );
      await delay(20);

      await storage.putStream(key, closedSource(bytes("fast")), text(4));
      expect(await storedText(storage, key)).toBe("fast");

      slow.push("wer");
      slow.close();
      expect(await slowOutcome).toBe("stored");
      expect(await storedText(storage, key)).toBe("slower");
    });

    it("keeps the finished one of two overlapping writes when the other fails", async () => {
      const failing = openSource();
      failing.push("abc");
      const failingOutcome = outcomeOf(
        storage.putStream(key, failing.stream, text(6)),
      );
      await delay(20);
      await storage.putStream(key, closedSource(bytes("fast")), text(4));

      failing.fail(sourceError);

      expect(await failingOutcome).toBe(sourceError);
      expect(await storedText(storage, key)).toBe("fast");
      expect(await listedKeys(directory)).toEqual([key]);
    });

    test.prop([cutBytes], { numRuns: 25 })(
      "returns the source bytes for every way to cut them into chunks",
      async ({ whole, chunks }) => {
        await storage.putStream(
          key,
          closedSource(...chunks),
          text(whole.length),
        );

        const stored = await storage.getStream(key);

        expect(await readBytes(stored!.body)).toEqual(Array.from(whole));
      },
    );

    test.prop(
      [cutBytes, fc.integer({ min: -24, max: 24 }).filter((by) => by !== 0)],
      { numRuns: 25 },
    )(
      "refuses every length that differs from the number of bytes",
      async ({ whole, chunks }, by) => {
        const wrongKey = `${directory}wrong.txt`;

        const outcome = await outcomeOf(
          storage.putStream(
            wrongKey,
            closedSource(...chunks),
            text(whole.length + by),
          ),
        );

        expect(outcome).toBeInstanceOf(StorageLengthError);
        expect(await storage.getStream(wrongKey)).toBeNull();
      },
    );
  });
}
