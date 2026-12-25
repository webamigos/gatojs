// @vitest-environment node
import { createHash } from "node:crypto";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredObjectStream } from "../../contracts/storage.types";
import { streamToCaller } from "../answer-stream";
import {
  bytes,
  CANCEL_CASES,
  closedSource,
  openSource,
  readBytes,
} from "./object-stream-contract";

const LARGE = 1_048_577;
const LARGE_OR_UNKNOWN: [string, number | undefined][] = [
  ["1048577 bytes", 1_048_577],
  ["an unknown length", undefined],
];

const unhandled = vi.fn<(reason: unknown) => void>();

beforeEach(() => {
  process.on("unhandledRejection", unhandled);
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "Date",
      "performance",
    ],
    now: new Date("2026-12-25T12:00:00.000Z"),
  });
});

afterEach(async () => {
  await settle();
  vi.useRealTimers();
  process.off("unhandledRejection", unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function pass(milliseconds: number): Promise<void> {
  await settle();
  await vi.advanceTimersByTimeAsync(milliseconds);
  await settle();
}

function stored(
  body: ReadableStream<Uint8Array>,
  contentLength: number | undefined,
): StoredObjectStream {
  return { body, contentType: "text/plain", contentLength };
}

function stream(
  body: ReadableStream<Uint8Array>,
  contentLength: number | undefined,
  signal = new AbortController().signal,
): Promise<ReadableStream<Uint8Array>> {
  return streamToCaller(stored(body, contentLength), signal);
}

function watch<T>(promise: Promise<T>) {
  const seen = { state: "pending", error: undefined as unknown };
  promise.then(
    () => {
      seen.state = "fulfilled";
    },
    (error: unknown) => {
      seen.state = "rejected";
      seen.error = error;
    },
  );
  return seen;
}

function digestOf(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}

async function collected(
  answer: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  return new Uint8Array(await new Response(answer).arrayBuffer());
}

function patterned(length: number): Uint8Array {
  return new Uint8Array(length).map((_, index) => index % 251);
}

function countingSource(total: number) {
  const seen = { given: 0, ended: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (seen.given === total) {
          seen.ended = true;
          controller.close();
          return;
        }
        const size = Math.min(65_536, total - seen.given);
        controller.enqueue(new Uint8Array(size).fill(97));
        seen.given += size;
      },
    },
    { highWaterMark: 0 },
  );
  return { body, seen };
}

function textOf(result: ReadableStreamReadResult<Uint8Array>): string {
  return new TextDecoder().decode(result.value);
}

describe("streamToCaller with a small object", () => {
  it.each([0, 1, 1_048_576])(
    "has read all %d bytes from the source before it resolves",
    async (length) => {
      const { body, seen } = countingSource(length);

      const answer = await stream(body, length);

      expect(seen).toEqual({ given: length, ended: true });
      expect((await collected(answer)).byteLength).toBe(length);
    },
  );

  it("does not resolve at 1048576 bytes while the source is still open", async () => {
    const source = openSource();
    source.pushRaw(new Uint8Array(1_048_576));
    const outcome = watch(stream(source.stream, 1_048_576));

    await settle();
    expect(outcome.state).toBe("pending");
    source.close();
    await settle();

    expect(outcome.state).toBe("fulfilled");
  });

  it("gives the same bytes, in the same order", async () => {
    const content = patterned(1_048_576);
    const source = closedSource(
      content.slice(0, 1),
      new Uint8Array(),
      content.slice(1, 700_000),
      content.slice(700_000),
    );

    const answer = await stream(source, 1_048_576);

    expect(digestOf(await collected(answer))).toBe(digestOf(content));
  });

  it("waits for a storage that is silent for five minutes", async () => {
    const source = openSource();
    const answer = stream(source.stream, 6);
    const outcome = watch(answer);
    source.push("abc");

    await pass(300_000);
    expect(outcome.state).toBe("pending");
    expect(source.cancelled).not.toHaveBeenCalled();
    source.push("def");
    source.close();

    expect(await readBytes(await answer)).toEqual([97, 98, 99, 100, 101, 102]);
  });

  it("keeps the bytes for a caller who takes the first one after ten minutes", async () => {
    const answer = await stream(closedSource(bytes("abc"), bytes("def")), 6);

    await pass(600_000);

    expect(await readBytes(answer)).toEqual([97, 98, 99, 100, 101, 102]);
  });

  it.each([
    ["before the first byte", []],
    ["after some bytes", ["abc"]],
  ])(
    "rejects with the error of a source that fails %s",
    async (_label, sent) => {
      const failure = new Error("connection reset");
      const source = openSource();
      const outcome = watch(stream(source.stream, 6));
      sent.forEach(source.push);
      await settle();
      expect(outcome.state).toBe("pending");

      source.fail(failure);
      await settle();

      expect(outcome.state).toBe("rejected");
      expect(outcome.error).toBe(failure);
    },
  );
});

describe("streamToCaller with a large or an unknown length", () => {
  it.each(LARGE_OR_UNKNOWN)(
    "resolves for %s before the source has sent a byte",
    async (_label, contentLength) => {
      const source = openSource();
      const outcome = watch(stream(source.stream, contentLength));

      await settle();

      expect(outcome.state).toBe("fulfilled");
    },
  );

  it.each(LARGE_OR_UNKNOWN)(
    "gives the bytes of %s as they arrive",
    async (_label, contentLength) => {
      const source = openSource();
      const reader = (await stream(source.stream, contentLength)).getReader();

      source.push("abc");
      expect(textOf(await reader.read())).toBe("abc");
      source.push("def");
      expect(textOf(await reader.read())).toBe("def");
      source.close();

      expect((await reader.read()).done).toBe(true);
    },
  );

  it.each(LARGE_OR_UNKNOWN)(
    "gives the same bytes for %s",
    async (_label, contentLength) => {
      const content = patterned(1_048_577);
      const source = closedSource(
        content.slice(0, 1_000_000),
        content.slice(1_000_000, 1_048_576),
        content.slice(1_048_576),
      );

      const answer = await stream(source, contentLength);

      expect(digestOf(await collected(answer))).toBe(digestOf(content));
    },
  );

  it("does not read a large object ahead of a caller who takes nothing", async () => {
    const { body, seen } = countingSource(20_971_520);

    const answer = await stream(body, 20_971_520);
    await settle();

    expect(seen.given).toBeLessThanOrEqual(1_048_576);
    await answer.cancel();
  });

  it("passes the error of the source to the caller", async () => {
    const failure = new Error("connection reset");
    const source = openSource();
    const reader = (await stream(source.stream, LARGE)).getReader();
    source.push("abc");
    await reader.read();

    source.fail(failure);

    await expect(reader.read()).rejects.toBe(failure);
  });

  it("cancels the source when the caller cancels the answer", async () => {
    const source = openSource();
    source.push("abc");
    const reader = (await stream(source.stream, LARGE)).getReader();
    await reader.read();

    await reader.cancel();
    await settle();

    expect(source.cancelled).toHaveBeenCalledTimes(1);
  });
});

describe("streamToCaller with a caller who stops taking bytes", () => {
  async function threeChunksReady(contentLength: number | undefined) {
    const source = openSource();
    source.push("a");
    source.push("b");
    source.push("c");
    const answer = await stream(source.stream, contentLength);
    return { source, reader: answer.getReader() };
  }

  async function failureOf(
    reader: ReadableStreamDefaultReader<Uint8Array>,
  ): Promise<unknown> {
    try {
      for (;;) {
        if ((await reader.read()).done) {
          return "ended without an error";
        }
      }
    } catch (error) {
      return error;
    }
  }

  it.each(LARGE_OR_UNKNOWN)(
    "gives up an object of %s at 60 seconds after the last byte taken, not at 59",
    async (_label, contentLength) => {
      const { source, reader } = await threeChunksReady(contentLength);
      await reader.read();

      await pass(59_000);
      expect(source.cancelled).not.toHaveBeenCalled();
      await pass(1_000);

      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(await failureOf(reader)).toMatchObject({
        message: "The caller took no byte for 60 seconds",
      });
    },
  );

  it("gives up at 60 seconds when the caller never takes the first byte", async () => {
    const { source, reader } = await threeChunksReady(LARGE);

    await pass(59_000);
    expect(source.cancelled).not.toHaveBeenCalled();
    await pass(1_000);

    expect(source.cancelled).toHaveBeenCalledTimes(1);
    expect(await failureOf(reader)).toBeInstanceOf(Error);
  });

  it.each(CANCEL_CASES)(
    "leaves no unhandled rejection with %s",
    async (_label, cancelFailure) => {
      const source = openSource(cancelFailure);
      source.push("a");
      source.push("b");
      const answer = await stream(source.stream, LARGE);

      await pass(60_000);

      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(await failureOf(answer.getReader())).toBeInstanceOf(Error);
    },
  );

  it("does not give up on a byte taken every 59 seconds for five minutes", async () => {
    const source = openSource();
    ["a", "b", "c", "d", "e", "f"].forEach(source.push);
    source.close();
    const reader = (await stream(source.stream, LARGE)).getReader();
    const taken: string[] = [];

    for (let turn = 0; turn < 6; turn += 1) {
      await pass(59_000);
      taken.push(textOf(await reader.read()));
    }

    expect(taken).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect((await reader.read()).done).toBe(true);
    expect(source.cancelled).not.toHaveBeenCalled();
  });

  it("does not take a slow storage for a slow caller who waits", async () => {
    const source = openSource();
    const reader = (await stream(source.stream, LARGE)).getReader();
    const first = reader.read();

    await pass(600_000);
    expect(source.cancelled).not.toHaveBeenCalled();
    source.push("a");

    expect(textOf(await first)).toBe("a");
  });

  it("starts to count only when a byte is ready", async () => {
    const source = openSource();
    const reader = (await stream(source.stream, LARGE)).getReader();
    await pass(600_000);
    expect(source.cancelled).not.toHaveBeenCalled();
    source.push("a");
    source.push("b");

    await pass(59_000);
    expect(source.cancelled).not.toHaveBeenCalled();
    await pass(1_000);

    expect(source.cancelled).toHaveBeenCalledTimes(1);
    expect(await failureOf(reader)).toBeInstanceOf(Error);
  });

  it("does not add the wait for the storage to the wait for the caller", async () => {
    const source = openSource();
    const reader = (await stream(source.stream, LARGE)).getReader();
    source.push("a");
    await pass(40_000);
    await reader.read();
    const second = reader.read();
    await pass(40_000);
    source.push("b");
    await second;
    source.push("c");

    await pass(59_000);

    expect(source.cancelled).not.toHaveBeenCalled();
    expect(textOf(await reader.read())).toBe("c");
  });

  const ENDINGS: [
    string,
    (
      source: ReturnType<typeof openSource>,
      reader: ReadableStreamDefaultReader<Uint8Array>,
      caller: AbortController,
    ) => unknown,
  ][] = [
    ["the end of the object", (source) => source.close()],
    ["an error of the storage", (source) => source.fail(new Error("reset"))],
    ["a cancelled answer", (_source, reader) => reader.cancel()],
    ["a caller who leaves", (_source, _reader, caller) => caller.abort()],
  ];

  it.each(ENDINGS)("leaves no timer behind after %s", async (_label, end) => {
    const caller = new AbortController();
    const source = openSource();
    source.push("a");
    const answer = await stream(source.stream, LARGE, caller.signal);
    const reader = answer.getReader();
    await reader.read();

    await end(source, reader, caller);
    await reader.read().catch(() => undefined);
    await settle();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("streamToCaller with a caller who leaves", () => {
  const LENGTHS: [string, number | undefined][] = [
    ["a small object", 6],
    ...LARGE_OR_UNKNOWN,
  ];

  it.each(LENGTHS)(
    "before the call cancels the source of %s and does not wait for it",
    async (_label, contentLength) => {
      const source = openSource();
      source.push("abc");

      const outcome = watch(
        stream(source.stream, contentLength, AbortSignal.abort()),
      );
      await settle();

      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(outcome.state).not.toBe("pending");
    },
  );

  it.each(CANCEL_CASES)(
    "while a small object is read cancels %s and does not wait for the rest",
    async (_label, cancelFailure) => {
      const caller = new AbortController();
      const source = openSource(cancelFailure);
      source.push("abc");
      const outcome = watch(stream(source.stream, 6, caller.signal));
      await settle();
      expect(source.cancelled).not.toHaveBeenCalled();

      caller.abort();
      await settle();

      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(outcome.state).not.toBe("pending");
    },
  );

  it.each(CANCEL_CASES)(
    "before the first byte of a large object is taken cancels %s",
    async (_label, cancelFailure) => {
      const caller = new AbortController();
      const source = openSource(cancelFailure);
      source.push("abc");
      await stream(source.stream, LARGE, caller.signal);
      await settle();
      expect(source.cancelled).not.toHaveBeenCalled();

      caller.abort();
      await settle();

      expect(source.cancelled).toHaveBeenCalledTimes(1);
    },
  );

  it.each(CANCEL_CASES)(
    "while a read of a large object waits cancels %s once and fails the read",
    async (_label, cancelFailure) => {
      const caller = new AbortController();
      const source = openSource(cancelFailure);
      source.push("abc");
      const answer = await stream(source.stream, LARGE, caller.signal);
      const reader = answer.getReader();
      await reader.read();
      const waiting = watch(reader.read());
      await settle();
      expect(waiting.state).toBe("pending");
      const left = new Error("the caller left");

      caller.abort(left);
      await settle();
      await reader.cancel().catch(() => undefined);
      await settle();

      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(waiting.state).toBe("rejected");
      expect(waiting.error).toBe(left);
    },
  );

  it.each(LENGTHS)(
    "after the last byte of %s changes nothing",
    async (_label, contentLength) => {
      const caller = new AbortController();
      const source = openSource();
      source.push("abcdef");
      source.close();
      const answer = await stream(source.stream, contentLength, caller.signal);
      const content = await readBytes(answer);

      caller.abort();
      await settle();

      expect(content).toEqual([97, 98, 99, 100, 101, 102]);
      expect(source.cancelled).not.toHaveBeenCalled();
    },
  );
});

describe("streamToCaller for any object", () => {
  test.prop(
    [
      fc.array(fc.uint8Array({ maxLength: 64 }), { maxLength: 12 }),
      fc.constantFrom("known", "unknown", "large"),
    ],
    { numRuns: 100 },
  )("gives exactly the bytes of the source", async (chunks, kind) => {
    const content = Buffer.concat(chunks);
    const lengths = {
      known: content.byteLength,
      unknown: undefined,
      large: LARGE,
    };

    const answer = await stream(
      closedSource(...chunks.map((chunk) => new Uint8Array(chunk))),
      lengths[kind as keyof typeof lengths],
    );

    expect(await readBytes(answer)).toEqual([...content]);
  });
});
