import { setTimeout as delay } from "node:timers/promises";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: {} }));

import { organizationScope } from "@/features/storage/api";
import {
  createInMemoryStorage,
  useInMemoryStorage as installStorage,
} from "@/features/storage/testing";
import {
  contentOfBody,
  contentOfFile,
  IncompleteBodyError,
} from "../upload-content";

const bytes = (text: string) => new TextEncoder().encode(text);
const HEAD = 1_048_576;

function closedSource(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
}

function openSource() {
  const pulled = vi.fn<() => void>();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>(
    {
      start(created) {
        controller = created;
      },
      pull() {
        pulled();
      },
    },
    { highWaterMark: 0 },
  );
  return {
    stream,
    pulled,
    push: (chunk: Uint8Array) => controller.enqueue(chunk),
    close: () => controller.close(),
    fail: (error: Error) => controller.error(error),
  };
}

function settledWithinASecond<T>(promise: Promise<T>) {
  return Promise.race([promise, delay(1000, "still waiting after one second")]);
}

function received(body: ReadableStream<Uint8Array>, size: number) {
  return contentOfBody(body, size, new AbortController().signal);
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => "no failure",
    (error: unknown) => error,
  );
}

describe("contentOfFile", () => {
  it("gives at most the first 1048576 bytes as the start", async () => {
    const content = new Uint8Array(HEAD + 1).fill(97);
    content[HEAD] = 98;

    const start = await contentOfFile(new File([content], "a.txt")).readStart();

    expect(start.byteLength).toBe(1_048_576);
    expect(start.includes(98)).toBe(false);
  });

  it("gives the whole file as the start when it is short", async () => {
    const content = contentOfFile(new File(["abc"], "a.txt"));

    expect([...(await content.readStart())]).toEqual([97, 98, 99]);
  });
});

describe("contentOfBody that is read whole", () => {
  it("refuses a body that ends before its declared length", async () => {
    const failure = await failureOf(
      received(closedSource(bytes("abc")), 5).readAll(),
    );

    expect(failure).toBeInstanceOf(IncompleteBodyError);
    expect(failure).toMatchObject({
      name: "IncompleteBodyError",
      message: "The body does not match its declared length",
    });
  });

  it("refuses a body that is longer than its declared length", async () => {
    await expect(
      received(closedSource(bytes("abc"), bytes("def")), 5).readAll(),
    ).rejects.toBeInstanceOf(IncompleteBodyError);
  });

  it.each(["readStart", "readAll"] as const)(
    "reports a body that breaks during %s with the cause",
    async (method) => {
      const reset = new Error("connection reset");
      const source = openSource();
      source.push(bytes("abc"));
      const failure = failureOf(received(source.stream, 5)[method]());
      await vi.waitFor(() => expect(source.pulled).toHaveBeenCalled());

      source.fail(reset);

      expect(await failure).toBeInstanceOf(IncompleteBodyError);
      expect((await failure) as Error).toHaveProperty("cause", reset);
    },
  );

  test.prop([fc.array(fc.uint8Array({ maxLength: 16 }), { maxLength: 8 })])(
    "gives every byte once, also after its start was read",
    async (chunks) => {
      const sent = Buffer.concat(chunks);
      const content = received(
        closedSource(...chunks.map((chunk) => new Uint8Array(chunk))),
        sent.byteLength,
      );

      await content.readStart();

      expect([...(await content.readAll())]).toEqual([...sent]);
    },
  );
});

describe("contentOfBody whose rest is dropped", () => {
  it("asks for nothing more once the declared length has arrived", async () => {
    const source = openSource();
    source.push(bytes("abc"));
    const content = received(source.stream, 3);
    await content.readStart();

    const outcome = await settledWithinASecond(
      content.dropRest().then(() => "dropped"),
    );

    expect(outcome).toBe("dropped");
    expect(source.pulled).not.toHaveBeenCalled();
  });

  it("ends without an error when the body breaks", async () => {
    const source = openSource();
    source.push(new Uint8Array(HEAD));
    const content = received(source.stream, HEAD + 6);
    await content.readStart();
    source.push(bytes("abc"));
    const dropped = content.dropRest().then(() => "dropped");
    await vi.waitFor(() => expect(source.pulled).toHaveBeenCalled());

    source.fail(new Error("connection reset"));

    expect(await settledWithinASecond(dropped)).toBe("dropped");
  });
});

describe("contentOfBody that is written to the storage", () => {
  let reset: () => void = () => undefined;

  afterEach(() => reset());

  it("asks the sender for nothing before the storage reads", async () => {
    const source = openSource();
    let startReading: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      startReading = resolve;
    });
    const opened = vi.fn<() => void>();
    let stored: number[] = [];
    reset = installStorage({
      ...createInMemoryStorage(),
      putStream: async (_key, body) => {
        opened();
        await reading;
        stored = [...(await new Response(body).bytes())];
      },
    }).reset;
    const scope = organizationScope({ organizationId: "org-a" });

    const written = received(source.stream, 3).write(
      scope,
      "orgs/org-a/table/a.csv",
      "text/csv",
    );
    await vi.waitFor(() => expect(opened).toHaveBeenCalled());
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(source.pulled).not.toHaveBeenCalled();
    startReading();
    await vi.waitFor(() => expect(source.pulled).toHaveBeenCalled());
    source.push(bytes("abc"));
    source.close();
    await written;

    expect(stored).toEqual([97, 98, 99]);
  });
});
