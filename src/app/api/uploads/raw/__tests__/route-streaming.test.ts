// @vitest-environment node
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { world } = await vi.hoisted(async () => ({
  world: (await import("./upload-world")).createUploadWorld(),
}));

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(world.intl);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => world.session.value } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: world.prisma }));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: async (entry: unknown) => {
    world.auditEntries.push(entry);
  },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: world.logger }));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("./upload-world")).uploadModules,
}));
vi.mock("@/server-registry.generated", () => world.serverRegistry());

import {
  createInMemoryStorage,
  type InMemoryStorage,
  useInMemoryStorage as installStorage,
} from "@/features/storage/testing";
import { noise } from "./office-files";
import { POST } from "../route";
import {
  bytesOf,
  endlessChunks,
  PDF,
  rawRequest,
  silence,
  trackedBody,
} from "./upload-requests";
import { NO_TRACES } from "./upload-world";

const HEAD_AND_MORE = 1_179_648;
const CSV_HEADERS = { "x-file-name": "table.csv" };

function openWith(
  faults: (memory: InMemoryStorage) => Partial<InMemoryStorage>,
) {
  const memory = createInMemoryStorage();
  world.open(installStorage({ ...memory, ...faults(memory) }));
}

beforeEach(() => {
  world.open(installStorage());
});

afterEach(() => {
  world.close();
});

function settledWithinTwoSeconds(answer: Promise<Response>) {
  return Promise.race([
    answer.then(
      () => "settled",
      () => "settled",
    ),
    delay(2000, "still waiting"),
  ]);
}

async function storedDigest(): Promise<string> {
  const stored = await world.storage().get(world.rows[0]!.key as string);
  return createHash("sha256").update(stored!.body).digest("hex");
}

const digestOf = (content: Uint8Array) =>
  createHash("sha256").update(content).digest("hex");

function pdfOf(length: number): Uint8Array {
  const content = noise(length);
  content.set(PDF);
  return content;
}

async function pngPhoto(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 60, height: 40, channels: 3, background: "#0a78c8" },
    })
      .png()
      .toBuffer(),
  );
}

describe("the bytes that reach the storage", () => {
  it("starts to write before the end of the body has arrived", async () => {
    let writeStarted: (value: "started") => void = () => undefined;
    const started = new Promise<"started">((resolve) => {
      writeStarted = resolve;
    });
    openWith((memory) => ({
      putStream: (...args) => {
        writeStarted("started");
        return memory.putStream(...args);
      },
    }));
    const content = pdfOf(HEAD_AND_MORE + 5);
    let sendTheRest: (value: Uint8Array) => void = () => undefined;
    const rest = new Promise<Uint8Array>((resolve) => {
      sendTheRest = resolve;
    });
    const body = trackedBody([content.slice(0, HEAD_AND_MORE), () => rest]);

    const answer = POST(
      rawRequest({
        body: body.stream,
        headers: { "content-length": String(HEAD_AND_MORE + 5) },
      }),
    );
    const first = await Promise.race([started, delay(3000, "read to the end")]);
    sendTheRest(content.slice(HEAD_AND_MORE));

    expect(first).toBe("started");
    expect((await answer).status).toBe(201);
    expect(world.rows[0]).toMatchObject({ size: 1_179_653 });
    expect(await storedDigest()).toBe(digestOf(content));
  });

  it("recognizes a type that is only visible after thousands of chunks of one byte", async () => {
    const content = pdfOf(2_000_000);
    const chunks = [
      ...Array.from(content.subarray(0, 5000), (byte) => Uint8Array.of(byte)),
      content.slice(5000, 900_000),
      content.slice(900_000, 1_048_576),
      content.slice(1_048_576, 1_048_577),
      content.slice(1_048_577),
    ];

    const response = await POST(
      rawRequest({
        body: trackedBody(chunks).stream,
        headers: { "content-length": "2000000" },
      }),
    );

    expect(response.status).toBe(201);
    expect(world.rows[0]).toMatchObject({ mimeType: "application/pdf" });
    expect(await storedDigest()).toBe(digestOf(content));
  });

  it("ignores empty chunks before and between the bytes", async () => {
    const nothing = new Uint8Array();

    const response = await POST(
      rawRequest({
        body: trackedBody([
          nothing,
          PDF.slice(0, 3),
          nothing,
          PDF.slice(3),
          nothing,
        ]).stream,
        headers: { "content-length": "29" },
      }),
    );

    expect(response.status).toBe(201);
    expect(await storedDigest()).toBe(digestOf(PDF));
  });

  it("stores a large file that arrives as one chunk", async () => {
    const content = pdfOf(3_000_000);

    const response = await POST(rawRequest({ body: content }));

    expect(response.status).toBe(201);
    expect(await storedDigest()).toBe(digestOf(content));
  });

  it("finds the zero byte and the first characters of a text format across chunks of one byte", async () => {
    const calendar = bytesOf("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n");
    const spoiled = bytesOf("BEGIN:VCALENDAR\r\nVERSION:2.0\r\0");
    const send = (content: Uint8Array) =>
      POST(
        rawRequest({
          body: trackedBody(Array.from(content, (byte) => Uint8Array.of(byte)))
            .stream,
          query: "?purpose=calendar",
          headers: { "content-length": "30", "x-file-name": "plan.ics" },
        }),
      );

    const refused = await send(spoiled);
    const accepted = await send(calendar);

    expect(refused.status).toBe(415);
    expect(accepted.status).toBe(201);
    expect(world.rows).toHaveLength(1);
    expect(await storedDigest()).toBe(digestOf(calendar));
  });
});

describe("a body that does not match its Content-Length", () => {
  it.each([
    ["shorter, within the first bytes", 29, "30"],
    ["shorter by one byte, after the type check", 1_300_000, "1300001"],
    ["longer, within the first bytes", 29, "28"],
    ["longer by one byte, after the type check", 1_300_000, "1299999"],
  ])("answers 400 when it is %s", async (_, length, declared) => {
    const content = pdfOf(length);

    const response = await POST(
      rawRequest({
        body: trackedBody([
          content.slice(0, 1_048_576),
          content.slice(1_048_576),
        ]).stream,
        headers: { "content-length": declared },
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_input" });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it.each([
    ["shorter", 1],
    ["longer", -1],
  ])(
    "answers 400 when the image of a purpose that resizes is %s",
    async (_, difference) => {
      const photo = await pngPhoto();

      const response = await POST(
        rawRequest({
          body: trackedBody([photo]).stream,
          query: "?purpose=photo",
          headers: {
            "content-length": String(photo.byteLength + difference),
            "x-file-name": "photo.png",
          },
        }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_input" });
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each(["photo", "table"])(
    "stops reading an endless body for the purpose %s soon after its Content-Length",
    async (purpose) => {
      const photo = await pngPhoto();
      function* endless() {
        if (purpose === "photo") {
          yield photo;
        }
        yield* endlessChunks(65_536);
      }
      const body = trackedBody(endless());

      const response = await POST(
        rawRequest({
          body: body.stream,
          query: `?purpose=${purpose}`,
          headers: {
            "content-length": "1000000",
            "x-file-name": purpose === "photo" ? "photo.png" : "table.csv",
          },
        }),
      );

      expect(response.status).toBe(400);
      expect(body.seen.bytes).toBeLessThan(1_300_000);
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );
});

describe("a sender that goes away", () => {
  const SEVERED = new Error("aborted");

  it.each([
    ["before the type is known", "?purpose=table", 10, "2000000"],
    ["after the write started", "?purpose=table", HEAD_AND_MORE, "2000000"],
    ["while an image is read into memory", "?purpose=photo", 10, "1000000"],
  ])("leaves no row and no object %s", async (_, query, sent, length) => {
    const caller = new AbortController();
    const body = trackedBody([new Uint8Array(sent).fill(97), silence]);
    const answer = POST(
      rawRequest({
        body: body.stream,
        query,
        headers: { ...CSV_HEADERS, "content-length": length },
        signal: caller.signal,
      }),
    );
    await vi.waitFor(() => expect(body.seen.bytes).toBe(sent));
    await delay(50);

    body.fail(SEVERED);
    caller.abort();

    expect(await settledWithinTwoSeconds(answer)).toBe("settled");
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it("stops the write when only the signal of the request tells it", async () => {
    const caller = new AbortController();
    const body = trackedBody([new Uint8Array(HEAD_AND_MORE).fill(97), silence]);
    const answer = POST(
      rawRequest({
        body: body.stream,
        query: "?purpose=table",
        headers: { ...CSV_HEADERS, "content-length": "2000000" },
        signal: caller.signal,
      }),
    );
    await vi.waitFor(() => expect(body.seen.bytes).toBe(HEAD_AND_MORE));
    await delay(50);

    caller.abort();

    expect(await settledWithinTwoSeconds(answer)).toBe("settled");
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it.each([
    ["before the type is known", "?purpose=table", 10, "2000000"],
    ["after the write started", "?purpose=table", HEAD_AND_MORE, "2000000"],
    ["while an image is read into memory", "?purpose=photo", 10, "1000000"],
  ])(
    "is answered with 499 and an empty body %s",
    async (_, query, sent, length) => {
      const caller = new AbortController();
      const body = trackedBody([new Uint8Array(sent).fill(97), silence]);
      const answer = POST(
        rawRequest({
          body: body.stream,
          query,
          headers: { ...CSV_HEADERS, "content-length": length },
          signal: caller.signal,
        }),
      );
      await vi.waitFor(() => expect(body.seen.bytes).toBe(sent));
      await delay(50);

      body.fail(SEVERED);
      caller.abort();

      const response = await answer;
      expect(response.status).toBe(499);
      expect(await response.text()).toBe("");
      expect(world.traces()).toEqual(NO_TRACES);
      expect(world.loggedErrors).toEqual([]);
    },
  );

  it("is answered with 499 and an empty body when only the signal of the request tells it", async () => {
    const caller = new AbortController();
    const body = trackedBody([new Uint8Array(HEAD_AND_MORE).fill(97), silence]);
    const answer = POST(
      rawRequest({
        body: body.stream,
        query: "?purpose=table",
        headers: { ...CSV_HEADERS, "content-length": "2000000" },
        signal: caller.signal,
      }),
    );
    await vi.waitFor(() => expect(body.seen.bytes).toBe(HEAD_AND_MORE));
    await delay(50);

    caller.abort();

    const response = await answer;
    expect(response.status).toBe(499);
    expect(await response.text()).toBe("");
    expect(world.traces()).toEqual(NO_TRACES);
    expect(world.loggedErrors).toEqual([]);
  });

  it("writes no row before the object is complete", async () => {
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    openWith((memory) => ({
      putStream: async (...args) => {
        await memory.putStream(...args);
        await finished;
      },
    }));
    const answer = POST(rawRequest({ body: PDF }));
    await delay(100);
    const rowsDuringTheWrite = world.rows.length;

    finish();

    expect((await answer).status).toBe(201);
    expect(rowsDuringTheWrite).toBe(0);
    expect(world.rows).toHaveLength(1);
  });
});

describe("a storage or a database that fails", () => {
  const RESET = new Error("connection reset");

  it("answers 500 and deletes the object that the storage kept although it reported a failure", async () => {
    openWith((memory) => ({
      putStream: async (...args) => {
        await memory.putStream(...args);
        throw RESET;
      },
    }));

    const response = await POST(rawRequest({ body: PDF }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "storage_failed" });
    expect(world.traces()).toEqual(NO_TRACES);
    expect(world.loggedErrors).toContainEqual([
      expect.any(String),
      expect.objectContaining({ organizationId: "org-a", err: RESET }),
    ]);
  });

  it("does the same for the resized image of a purpose that resizes", async () => {
    openWith((memory) => ({
      put: async (...args) => {
        await memory.put(...args);
        throw RESET;
      },
      putStream: async (...args) => {
        await memory.putStream(...args);
        throw RESET;
      },
    }));

    const response = await POST(
      rawRequest({
        body: await pngPhoto(),
        query: "?purpose=photo",
        headers: { "x-file-name": "photo.png" },
      }),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "storage_failed" });
    expect(world.traces()).toEqual(NO_TRACES);
  });

  it("answers 500 without waiting for the rest of the body when the storage refuses at once", async () => {
    openWith(() => ({ putStream: () => Promise.reject(RESET) }));
    const body = trackedBody([new Uint8Array(HEAD_AND_MORE).fill(97), silence]);

    const response = await POST(
      rawRequest({
        body: body.stream,
        query: "?purpose=table",
        headers: { ...CSV_HEADERS, "content-length": "2000000" },
      }),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "storage_failed" });
    expect(world.traces()).toEqual(NO_TRACES);
  }, 5000);

  it("still answers 500 when the object cannot be deleted either, and logs both failures", async () => {
    const cleanupFailed = new Error("delete refused");
    openWith((memory) => ({
      putStream: async (...args) => {
        await memory.putStream(...args);
        throw RESET;
      },
      delete: () => Promise.reject(cleanupFailed),
    }));

    const response = await POST(rawRequest({ body: PDF }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "storage_failed" });
    expect(world.rows).toEqual([]);
    const logged = world.loggedErrors.map(
      ([, details]) => (details as { err: unknown }).err,
    );
    expect(logged).toEqual([RESET, cleanupFailed]);
  });

  it("deletes the object and announces nothing when the row cannot be written", async () => {
    const insertFailed = new Error("insert failed");
    world.failures.insert = insertFailed;

    const response = await POST(rawRequest({ body: PDF }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "storage_failed" });
    expect(world.traces()).toEqual(NO_TRACES);
    expect(world.loggedErrors).toContainEqual([
      "upload record create failed",
      expect.objectContaining({ organizationId: "org-a", err: insertFailed }),
    ]);
  });
});
