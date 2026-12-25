// @vitest-environment node
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import { createS3Storage } from "../s3-storage";
import {
  bytes,
  CANCEL_CASES,
  closedSource,
  describeObjectStreams,
  FAILING_WRITES,
  openSource,
  outcomeOf,
  readBytes,
  settledWithinASecond,
  text,
  withUnhandledRejections,
} from "./object-stream-contract";
import { describeIfAbsentWrites } from "./if-absent-contract";

const CHUNK = new Uint8Array(65536).fill(97);
const KEY = "orgs/org1/exports/a.txt";

type Answer = (request: IncomingMessage, response: ServerResponse) => void;
type SavedObject = { body: Buffer; contentType: string | undefined };

const objects = new Map<string, SavedObject>();
const requests: string[] = [];
const putHeaders: IncomingMessage["headers"][] = [];
let receivedBytes = 0;
const openUploads = new Set<IncomingMessage>();
let answer: Answer | undefined;
let server: Server;
let storage: ObjectStorage;

function sendError(
  response: ServerResponse,
  status: number,
  code: string,
): void {
  response.writeHead(status, { "Content-Type": "application/xml" });
  response.end(`<Error><Code>${code}</Code><Message>${code}</Message></Error>`);
}

function sendList(url: URL, response: ServerResponse): void {
  const prefix = url.searchParams.get("prefix") ?? "";
  const matching = [...objects.keys()]
    .filter((key) => key.startsWith(prefix))
    .sort();
  const contents = matching
    .map(
      (key) =>
        `<Contents><Key>${key}</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>`,
    )
    .join("");
  response.writeHead(200, { "Content-Type": "application/xml" });
  response.end(
    `<ListBucketResult><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`,
  );
}

function isTaken(request: IncomingMessage, key: string): boolean {
  return request.headers["if-none-match"] === "*" && objects.has(key);
}

function receiveObject(
  request: IncomingMessage,
  response: ServerResponse,
  key: string,
): void {
  const chunks: Buffer[] = [];
  openUploads.add(request);
  putHeaders.push(request.headers);
  if (isTaken(request, key)) {
    sendError(response, 412, "PreconditionFailed");
  }
  request.on("data", (chunk: Buffer) => {
    receivedBytes += chunk.byteLength;
    chunks.push(chunk);
  });
  request.on("error", () => undefined);
  request.on("close", () => {
    openUploads.delete(request);
  });
  request.on("end", () => {
    if (response.writableEnded) {
      return;
    }
    if (isTaken(request, key)) {
      sendError(response, 412, "PreconditionFailed");
      return;
    }
    objects.set(key, {
      body: Buffer.concat(chunks),
      contentType: request.headers["content-type"],
    });
    response.writeHead(200, { ETag: '"etag"' });
    response.end();
  });
}

function sendObject(
  request: IncomingMessage,
  response: ServerResponse,
  key: string,
): void {
  const saved = objects.get(key);
  if (saved === undefined) {
    if (request.method === "HEAD") {
      response.writeHead(404);
      response.end();
      return;
    }
    sendError(response, 404, "NoSuchKey");
    return;
  }
  response.writeHead(200, {
    "Content-Length": saved.body.byteLength,
    ...(saved.contentType === undefined
      ? {}
      : { "Content-Type": saved.contentType }),
  });
  response.end(request.method === "HEAD" ? undefined : saved.body);
}

function handle(request: IncomingMessage, response: ServerResponse): void {
  requests.push(
    `${request.method} ${new URL(request.url ?? "/", "http://127.0.0.1").pathname}`,
  );
  if (answer !== undefined) {
    answer(request, response);
    return;
  }
  serve(request, response);
}

function serve(request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const key = decodeURIComponent(url.pathname.replace(/^\/bucket\/?/, ""));
  if (request.method === "PUT") {
    receiveObject(request, response, key);
    return;
  }
  if (request.method === "DELETE") {
    objects.delete(key);
    response.writeHead(204);
    response.end();
    return;
  }
  if (key === "") {
    sendList(url, response);
    return;
  }
  sendObject(request, response, key);
}

function newStorage(): ObjectStorage {
  const { port } = server.address() as AddressInfo;
  return createS3Storage({
    STORAGE_PROVIDER: "s3",
    S3_ENDPOINT: `http://127.0.0.1:${port}`,
    S3_REGION: "auto",
    S3_ACCESS_KEY_ID: "key",
    S3_SECRET_ACCESS_KEY: "secret",
    S3_BUCKET: "bucket",
    S3_FORCE_PATH_STYLE: true,
  });
}

beforeAll(async () => {
  server = createServer(handle);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  storage = newStorage();
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  objects.clear();
  requests.length = 0;
  putHeaders.length = 0;
  receivedBytes = 0;
  for (const unfinished of openUploads) {
    unfinished.destroy();
  }
  openUploads.clear();
  answer = undefined;
});

describeObjectStreams({
  label: "s3 over HTTP",
  open: () => storage,
  storedContentType: "text/plain",
});

describeIfAbsentWrites({
  label: "s3 over HTTP",
  open: () => storage,
  refusesBeforeTheEnd: true,
  letsOthersWriteMeanwhile: true,
  raceRounds: 10,
});

describe("S3 storage putStream with ifAbsent over HTTP", () => {
  it("asks the bucket itself to refuse a taken key, only with the option", async () => {
    await storage.putStream(KEY, closedSource(bytes("abcdef")), {
      ...text(6),
      ifAbsent: true,
    });
    await storage.putStream(KEY, closedSource(bytes("ghijkl")), text(6));

    expect(putHeaders.map((headers) => headers["if-none-match"])).toEqual([
      "*",
      undefined,
    ]);
  });

  it("passes on a refusal that is not about a taken key", async () => {
    answer = (request, response) => {
      request.resume();
      request.on("end", () => sendError(response, 403, "AccessDenied"));
    };

    const outcome = await outcomeOf(
      storage.putStream(KEY, closedSource(bytes("abcdef")), {
        ...text(6),
        ifAbsent: true,
      }),
    );

    expect(outcome).toHaveProperty("name", "AccessDenied");
  });
});

describe("S3 storage putStream over HTTP", () => {
  it("sends one PUT with the length and the content type", async () => {
    await storage.putStream(
      KEY,
      closedSource(bytes("abc"), bytes("def")),
      text(6),
    );

    expect(requests).toEqual(["PUT /bucket/orgs/org1/exports/a.txt"]);
    expect(putHeaders[0]).toMatchObject({
      "content-length": "6",
      "content-type": "text/plain",
    });
  });

  it("holds back the last bytes while the source is still open", async () => {
    const source = openSource();
    source.push("abcdef");
    const outcome = outcomeOf(storage.putStream(KEY, source.stream, text(6)));
    await delay(200);

    expect(receivedBytes).toBeLessThan(6);
    expect([...objects.keys()]).toEqual([]);

    source.close();
    expect(await outcome).toBe("stored");
    expect(objects.get(KEY)!.body.toString()).toBe("abcdef");
  });

  it.each(FAILING_WRITES)(
    "never completes the upload and closes its connection when %s",
    async (_label, failing) => {
      const { stream, error } = failing();

      const outcome = await outcomeOf(storage.putStream(KEY, stream, text(6)));

      expect(outcome).toEqual(error);
      await vi.waitFor(() => expect(openUploads.size).toBe(0));
      await delay(50);
      expect([...objects.keys()]).toEqual([]);
      expect(requests.filter((line) => line.startsWith("DELETE"))).toEqual([]);
    },
  );

  it.each([-1, 1.5, Number.NaN])(
    "sends no request for the length %d",
    async (contentLength) => {
      const outcome = await outcomeOf(
        storage.putStream(
          KEY,
          closedSource(bytes("abcdef")),
          text(contentLength),
        ),
      );

      expect(outcome).toHaveProperty("name", "StorageLengthError");
      expect(requests).toEqual([]);
    },
  );

  it("sends the first bytes before the source has ended", async () => {
    const source = openSource();
    source.push("a".repeat(65536));
    source.push("b".repeat(65536));
    source.push("c".repeat(65536));
    const outcome = outcomeOf(
      storage.putStream(KEY, source.stream, text(262144)),
    );

    await vi.waitFor(() => expect(receivedBytes).toBeGreaterThan(0));

    source.push("d".repeat(65536));
    source.close();
    expect(await outcome).toBe("stored");
    expect(objects.get(KEY)!.body.byteLength).toBe(262144);
  });

  it("stops reading the source while the bucket does not take the bytes", async () => {
    let pulledBytes = 0;
    const source = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          await new Promise((resolve) => setImmediate(resolve));
          pulledBytes += 65536;
          controller.enqueue(CHUNK);
        },
      },
      { highWaterMark: 0 },
    );
    let stalled: IncomingMessage | undefined;
    answer = (request) => {
      stalled = request;
      request.on("error", () => undefined);
      request.pause();
    };

    const outcome = outcomeOf(storage.putStream(KEY, source, text(268435456)));
    await vi.waitFor(() => expect(stalled).toBeDefined());
    await delay(1000);
    const pulledWhileStalled = pulledBytes;
    stalled!.destroy();

    expect(await outcome).toBeInstanceOf(Error);
    expect(pulledWhileStalled).toBeLessThan(33554432);
  });

  it("passes on a refusal of the bucket", async () => {
    answer = (request, response) => {
      request.resume();
      request.on("end", () => sendError(response, 403, "AccessDenied"));
    };

    const outcome = await outcomeOf(
      storage.putStream(KEY, closedSource(bytes("abcdef")), text(6)),
    );

    expect(outcome).toHaveProperty("name", "AccessDenied");
  });
});

describe("S3 storage putStream and the answer of the bucket", () => {
  it.each([
    ["the source is still silent", ["abc", "d"]],
    ["the source has sent its bytes but has not ended", ["abc", "def"]],
  ])(
    "does not trust a 200 that comes after three bytes while %s",
    async (_label, chunks) => {
      let connectionClosed = false;
      answer = (request, response) => {
        let received = 0;
        request.on("error", () => undefined);
        request.socket.on("close", () => {
          connectionClosed = true;
        });
        request.on("data", (chunk: Buffer) => {
          received += chunk.byteLength;
          if (received >= 3 && !response.writableEnded) {
            response.writeHead(200, { ETag: '"etag"' });
            response.end();
          }
        });
      };
      const source = openSource();
      for (const chunk of chunks) {
        source.push(chunk);
      }

      const outcome = await settledWithinASecond(
        outcomeOf(storage.putStream(KEY, source.stream, text(6))),
      );

      expect(outcome).toHaveProperty("name", "StorageIncompleteWriteError");
      expect(outcome).toHaveProperty(
        "message",
        "Storage confirmed a write before it received the whole object",
      );
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(connectionClosed).toBe(true));
    },
  );

  it("accepts a 200 that comes some time after the last byte", async () => {
    answer = (request, response) => {
      request.resume();
      request.on("end", () => {
        setTimeout(() => response.writeHead(200).end(), 100);
      });
    };

    const outcome = await settledWithinASecond(
      outcomeOf(
        storage.putStream(
          KEY,
          closedSource(bytes("abc"), bytes("def")),
          text(6),
        ),
      ),
    );

    expect(outcome).toBe("stored");
  });

  it("sends no request for an empty object before its source has ended", async () => {
    const source = openSource();
    const outcome = outcomeOf(storage.putStream(KEY, source.stream, text(0)));
    await delay(200);
    const requestsWhileOpen = [...requests];
    source.close();

    expect(await settledWithinASecond(outcome)).toBe("stored");
    expect(requestsWhileOpen).toEqual([]);
    expect(requests).toEqual(["PUT /bucket/orgs/org1/exports/a.txt"]);
    expect(putHeaders[0]).toMatchObject({ "content-length": "0" });
  });

  it("sends no request at all for an empty object whose source sends a byte", async () => {
    const source = openSource();
    const outcome = outcomeOf(storage.putStream(KEY, source.stream, text(0)));
    await delay(200);
    source.push("a");

    expect(await settledWithinASecond(outcome)).toHaveProperty(
      "name",
      "StorageLengthError",
    );
    expect(requests).toEqual([]);
  });
});

describe("S3 storage putStream with a signal", () => {
  it("sends no request when the signal was aborted before the call", async () => {
    const reason = new Error("the upload was stopped");

    const outcome = await outcomeOf(
      storage.putStream(KEY, closedSource(bytes("abcdef")), {
        ...text(6),
        signal: AbortSignal.abort(reason),
      }),
    );

    expect(outcome).toBe(reason);
    expect(requests).toEqual([]);
  });

  it("closes the connection of the upload when the signal stops it", async () => {
    const abort = new AbortController();
    const reason = new Error("the upload was stopped");
    const source = openSource();
    source.push("abc");
    source.push("d");
    const outcome = outcomeOf(
      storage.putStream(KEY, source.stream, {
        ...text(6),
        signal: abort.signal,
      }),
    );
    await vi.waitFor(() => expect(openUploads.size).toBe(1));
    abort.abort(reason);

    expect(await settledWithinASecond(outcome)).toBe(reason);
    await vi.waitFor(() => expect(openUploads.size).toBe(0));
    expect([...objects.keys()]).toEqual([]);
  });

  it("stops waiting for the answer of the bucket after the last byte", async () => {
    let received = false;
    answer = (request) => {
      request.resume();
      request.on("end", () => {
        received = true;
      });
    };
    const abort = new AbortController();
    const reason = new Error("the upload was stopped");
    const outcome = outcomeOf(
      storage.putStream(KEY, closedSource(bytes("abcdef")), {
        ...text(6),
        signal: abort.signal,
      }),
    );
    await vi.waitFor(() => expect(received).toBe(true));
    abort.abort(reason);

    expect(await settledWithinASecond(outcome)).toBe(reason);
  });
});

describe.each(CANCEL_CASES)(
  "a failed S3 putStream with %s",
  (_label, cancelFailure) => {
    it("cancels the open source and passes on a 403 of the bucket", async () => {
      answer = (_request, response) => sendError(response, 403, "AccessDenied");
      const source = openSource(cancelFailure);
      source.push("abc");
      source.push("de");

      const { result, unhandled } = await withUnhandledRejections(() =>
        outcomeOf(storage.putStream(KEY, source.stream, text(6))),
      );

      expect(result).toHaveProperty("name", "AccessDenied");
      expect(result).toHaveProperty("$metadata.httpStatusCode", 403);
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(unhandled).toEqual([]);
    });

    it("cancels the open source and passes on a broken connection", async () => {
      answer = (request) => request.socket.destroy();
      const source = openSource(cancelFailure);
      source.push("abc");
      source.push("de");

      const { result, unhandled } = await withUnhandledRejections(() =>
        outcomeOf(storage.putStream(KEY, source.stream, text(6))),
      );

      expect(result).toMatchObject({
        code: expect.stringMatching(/^(ECONNRESET|EPIPE)$/),
      });
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(unhandled).toEqual([]);
    });
  },
);

describe("S3 storage getStream over HTTP", () => {
  it("leaves the content type and the length undefined when the bucket does not send them", async () => {
    answer = (_request, response) => {
      response.writeHead(200);
      response.write("abc");
      response.end("def");
    };

    const stored = await storage.getStream(KEY);

    expect(stored!.contentType).toBeUndefined();
    expect(stored!.contentLength).toBeUndefined();
    expect(await readBytes(stored!.body)).toEqual([97, 98, 99, 100, 101, 102]);
  });

  it("returns the stream before the bucket has sent the whole object", async () => {
    let finish: (() => void) | undefined;
    answer = (_request, response) => {
      response.writeHead(200, { "Content-Length": 6 });
      response.write("abc");
      finish = () => response.end("def");
    };

    const stored = await storage.getStream(KEY);

    expect(stored!.contentLength).toBe(6);
    finish!();
    expect(await readBytes(stored!.body)).toEqual([97, 98, 99, 100, 101, 102]);
  });

  it.each(["in the middle", "before the first read"])(
    "closes the connection when the reader cancels %s",
    async (moment) => {
      let closed = false;
      answer = (_request, response) => {
        response.writeHead(200, { "Content-Length": 268435456 });
        response.write(CHUNK);
        response.on("close", () => {
          closed = true;
        });
      };
      const stored = await storage.getStream(KEY);
      const reader = stored!.body.getReader();
      if (moment === "in the middle") {
        await reader.read();
      }
      expect(closed).toBe(false);

      await reader.cancel();

      await vi.waitFor(() => expect(closed).toBe(true));
    },
  );

  it("answers short calls while 60 open streams have no reader", async () => {
    answer = (request, response) => {
      if (request.url?.includes("/large/")) {
        response.writeHead(200, { "Content-Length": 268435456 });
        response.write(CHUNK);
        return;
      }
      serve(request, response);
    };
    objects.set(KEY, {
      body: Buffer.from("abcdef"),
      contentType: "text/plain",
    });
    const opening = Array.from({ length: 60 }, (_, index) =>
      storage.getStream(`orgs/org1/large/${index}`),
    );
    try {
      const opened = await settledWithinASecond(Promise.all(opening));
      expect(opened).not.toBe("still waiting after one second");
      expect(opened).toHaveLength(60);

      const answers = await settledWithinASecond(
        Promise.all([
          storage.put("orgs/org1/exports/b.txt", bytes("b"), "text/plain"),
          storage.get(KEY),
          storage.size(KEY),
          storage.delete("orgs/org1/exports/b.txt"),
        ]),
      );

      expect(answers).toEqual([
        undefined,
        {
          body: expect.objectContaining({ byteLength: 6 }),
          contentType: "text/plain",
        },
        6,
        undefined,
      ]);
    } finally {
      await Promise.all(
        opening.map((stream) =>
          stream.then((stored) => stored!.body.cancel()).catch(() => undefined),
        ),
      );
    }
  });

  it("does not read a large object ahead of a paused reader", async () => {
    let sentBytes = 0;
    answer = (_request, response) => {
      response.writeHead(200, { "Content-Length": 268435456 });
      const send = () => {
        while (sentBytes < 268435456 && !response.destroyed) {
          sentBytes += 65536;
          if (!response.write(CHUNK)) {
            response.once("drain", send);
            return;
          }
        }
      };
      send();
    };
    const stored = await storage.getStream(KEY);
    const reader = stored!.body.getReader();
    await reader.read();
    await delay(1000);
    const sentWhilePaused = sentBytes;
    await reader.cancel();

    expect(sentWhilePaused).toBeLessThan(33554432);
  });

  it("fails the reader when the connection breaks in the middle", async () => {
    answer = (_request, response) => {
      response.writeHead(200, { "Content-Length": 6 });
      response.write("abc");
      setTimeout(() => response.destroy(), 20);
    };

    const stored = await storage.getStream(KEY);

    await expect(readBytes(stored!.body)).rejects.toThrow();
  });

  it.each([
    [403, "AccessDenied"],
    [404, "NoSuchBucket"],
  ])(
    "rejects instead of returning null for the answer %d %s",
    async (status, code) => {
      answer = (_request, response) => sendError(response, status, code);

      await expect(storage.getStream(KEY)).rejects.toHaveProperty("name", code);
    },
  );
});

describe("S3 storage and its connections", () => {
  const WAIT = { timeout: 10_000, interval: 25 };

  function openLargeReads(own: ObjectStorage, count: number) {
    answer = (request, response) => {
      if (request.url?.includes("/large/")) {
        response.writeHead(200, { "Content-Length": 268435456 });
        response.write(bytes("abc"));
        return;
      }
      serve(request, response);
    };
    return Array.from({ length: count }, (_, index) =>
      own.getStream(`orgs/org1/large/${index}`),
    );
  }

  function openWrites(own: ObjectStorage, count: number) {
    return Array.from({ length: count }, (_, index) => {
      const source = openSource();
      source.push("abc");
      const outcome = outcomeOf(
        own.putStream(`orgs/org1/open/${index}`, source.stream, text(6)),
      );
      return { source, outcome };
    });
  }

  const requestsTo = (part: string) =>
    requests.filter((line) => line.includes(part)).length;

  async function closeReads(
    reads: ReturnType<typeof openLargeReads>,
  ): Promise<void> {
    await Promise.all(
      reads.map(async (read) => (await read)!.body.cancel().catch(() => null)),
    );
  }

  async function closeWrites(
    writes: ReturnType<typeof openWrites>,
  ): Promise<void> {
    for (const { source } of writes) {
      source.fail(new Error("the test is over"));
    }
    await Promise.all(writes.map(({ outcome }) => outcome));
  }

  it("writes a stream and answers short calls while 500 reads are open", async () => {
    const own = newStorage();
    objects.set(KEY, { body: Buffer.from("old"), contentType: "text/plain" });
    const reads = openLargeReads(own, 500);
    await vi.waitFor(() => expect(requestsTo("/large/")).toBe(500), WAIT);

    try {
      const written = await settledWithinASecond(
        outcomeOf(
          own.putStream(
            "orgs/org1/exports/b.txt",
            closedSource(bytes("abcdef")),
            text(6),
          ),
        ),
      );
      const size = await settledWithinASecond(own.size(KEY));

      expect(written).toBe("stored");
      expect(size).toBe(3);
    } finally {
      await closeReads(reads);
    }
  }, 30_000);

  it("reads a stream and answers short calls while 500 writes are open", async () => {
    const own = newStorage();
    objects.set(KEY, { body: Buffer.from("old"), contentType: "text/plain" });
    const writes = openWrites(own, 500);
    await vi.waitFor(() => expect(requestsTo("/open/")).toBe(500), WAIT);

    try {
      const read = await settledWithinASecond(own.getStream(KEY));
      const size = await settledWithinASecond(own.size(KEY));

      expect(read).toHaveProperty("contentLength", 3);
      await (read as { body: ReadableStream }).body.cancel();
      expect(size).toBe(3);
    } finally {
      await closeWrites(writes);
    }
  }, 30_000);

  it("keeps the 501st read waiting until one of the 500 before it ends", async () => {
    const own = newStorage();
    const reads = openLargeReads(own, 501);
    await vi.waitFor(() => expect(requestsTo("/large/")).toBe(500), WAIT);
    await delay(200);
    const beforeOneEnds = requestsTo("/large/");

    await (await reads[0]!)!.body.cancel();

    expect(beforeOneEnds).toBe(500);
    await vi.waitFor(() => expect(requestsTo("/large/")).toBe(501), WAIT);
    await closeReads(reads);
  }, 30_000);

  it("keeps the 501st write waiting until one of the 500 before it ends", async () => {
    const own = newStorage();
    const writes = openWrites(own, 501);
    await vi.waitFor(() => expect(requestsTo("/open/")).toBe(500), WAIT);
    await delay(200);
    const beforeOneEnds = requestsTo("/open/");

    writes[0]!.source.fail(new Error("the sender went away"));

    expect(beforeOneEnds).toBe(500);
    await vi.waitFor(() => expect(requestsTo("/open/")).toBe(501), WAIT);
    await closeWrites(writes.slice(1));
  }, 30_000);
});
