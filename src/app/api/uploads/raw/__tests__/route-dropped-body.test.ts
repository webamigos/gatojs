// @vitest-environment node
import { setTimeout as delay } from "node:timers/promises";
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
  auth: { api: { getSession: () => world.readSession() } },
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
import { POST } from "../route";
import {
  bytesOf,
  HTML,
  PDF,
  rawRequest,
  silence,
  trackedBody,
} from "./upload-requests";
import { NO_TRACES } from "./upload-world";

const HEAD = 1_048_576;
const TOTAL = 4_194_304;
const CSV = { "x-file-name": "table.csv" };
const RESET = new Error("connection reset");

const unhandled = vi.fn<(reason: unknown) => void>();

function openWith(faults: Partial<InMemoryStorage> = {}): void {
  world.open(installStorage({ ...createInMemoryStorage(), ...faults }));
}

beforeEach(() => {
  process.on("unhandledRejection", unhandled);
  openWith();
});

afterEach(async () => {
  await delay(20);
  world.close();
  process.off("unhandledRejection", unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

function text(length: number): Uint8Array {
  return new Uint8Array(length).fill(97);
}

function bodyInTwoParts() {
  let sendTheRest: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    sendTheRest = resolve;
  });
  const body = trackedBody([
    text(HEAD),
    text(65_536),
    async () => {
      await released;
      return text(65_536);
    },
    text(TOTAL - HEAD - 131_072),
  ]);
  return { ...body, sendTheRest };
}

const NOT_ANSWERED = "no answer within two seconds";

function answerWithinTwoSeconds(answer: Promise<Response>) {
  return Promise.race([
    answer.then(async (response) => ({
      status: response.status,
      body: (await response.json()) as unknown,
    })),
    delay(2000, NOT_ANSWERED),
  ]);
}

async function failAfterTheFirstChunk(
  _key: string,
  body: ReadableStream<Uint8Array>,
): Promise<void> {
  const reader = body.getReader();
  await reader.read();
  reader.releaseLock();
  throw RESET;
}

const refusals: [
  string,
  Partial<InMemoryStorage>,
  { query: string; headers: Record<string, string> },
  { status: number; body: { error: string } },
][] = [
  [
    "the type is wrong",
    {},
    { query: "?purpose=scan", headers: {} },
    { status: 415, body: { error: "unsupported_type" } },
  ],
  [
    "the storage refuses at once",
    { putStream: () => Promise.reject(RESET) },
    { query: "?purpose=table", headers: CSV },
    { status: 500, body: { error: "storage_failed" } },
  ],
  [
    "the storage fails after the first bytes",
    { putStream: failAfterTheFirstChunk },
    { query: "?purpose=table", headers: CSV },
    { status: 500, body: { error: "storage_failed" } },
  ],
];

describe("a raw upload that is refused after a part of the body was read", () => {
  it.each(refusals)(
    "is answered before the rest arrives, and the rest is read and dropped, when %s",
    async (_, faults, { query, headers }, refusal) => {
      openWith(faults);
      const body = bodyInTwoParts();

      const answer = await answerWithinTwoSeconds(
        POST(
          rawRequest({
            body: body.stream,
            query,
            headers: { ...headers, "content-length": "4194304" },
          }),
        ),
      );

      expect(answer).toEqual(refusal);
      expect(body.seen.bytes).toBeLessThanOrEqual(1_114_112);
      body.sendTheRest();
      await vi.waitFor(() => expect(body.seen.bytes).toBe(4_194_304));
      expect(body.seen.cancelled).toBe(false);
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it("has read the whole body of a damaged image", async () => {
    const damaged = Uint8Array.of(
      ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      ...[0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52],
    );
    const body = trackedBody([damaged, text(500_000), text(99_984)]);

    const response = await POST(
      rawRequest({
        body: body.stream,
        query: "?purpose=photo",
        headers: { "content-length": "600000", "x-file-name": "photo.png" },
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_image" });
    await vi.waitFor(() => expect(body.seen.bytes).toBe(600_000));
    expect(body.seen.cancelled).toBe(false);
    expect(world.traces()).toEqual(NO_TRACES);
  });

  function slowBody() {
    function* chunks() {
      yield text(HEAD + 1);
      for (;;) {
        yield () => delay(2, text(1000));
      }
    }
    return trackedBody(chunks());
  }

  it.each([
    ["only the signal of the request tells it", null],
    ["the body breaks as well", new Error("aborted")],
  ])(
    "stops reading the rest when the caller goes away and %s",
    async (_, failure) => {
      const caller = new AbortController();
      const body = slowBody();
      const response = await POST(
        rawRequest({
          body: body.stream,
          headers: { "content-length": "4194304" },
          signal: caller.signal,
        }),
      );
      expect(response.status).toBe(415);
      await vi.waitFor(() =>
        expect(body.seen.bytes).toBeGreaterThan(HEAD + 3001),
      );

      caller.abort();
      if (failure !== null) {
        body.fail(failure);
      }
      await delay(20);
      const readWhenTheCallerLeft = body.seen.bytes;
      await delay(100);

      expect(body.seen.bytes).toBe(readWhenTheCallerLeft);
    },
  );

  it("does not wait for a rest that never comes", async () => {
    const body = trackedBody([text(HEAD + 1), silence]);

    const answer = await answerWithinTwoSeconds(
      POST(
        rawRequest({
          body: body.stream,
          headers: { "content-length": "4194304" },
        }),
      ),
    );

    expect(answer).toEqual({
      status: 415,
      body: { error: "unsupported_type" },
    });
  });
});

describe("a raw upload that is refused before the first read", () => {
  const refusedEarly: [
    string,
    Record<string, string | null>,
    string | undefined,
    () => void,
    number,
  ][] = [
    [
      "no Content-Length",
      { "content-length": null },
      undefined,
      () => undefined,
      411,
    ],
    ["no session", {}, undefined, () => world.signOut(), 401],
    [
      "no membership",
      {},
      undefined,
      () => world.signIn({ memberRole: null }),
      403,
    ],
    [
      "no confirmation in service mode",
      {},
      undefined,
      () => world.signInAsServiceAccount(),
      403,
    ],
    [
      "another Content-Type",
      { "content-type": "text/plain" },
      undefined,
      () => undefined,
      400,
    ],
    ["no file name", { "x-file-name": null }, undefined, () => undefined, 400],
    ["an unknown purpose", {}, "?purpose=nothing", () => undefined, 400],
    [
      "a file that is too large",
      { "content-length": "4194305" },
      undefined,
      () => undefined,
      413,
    ],
  ];

  it.each(refusedEarly)(
    "for %s leaves the body alone",
    async (_, headers, query, prepare, status) => {
      prepare();
      const body = trackedBody([HTML, PDF, bytesOf("the rest")]);

      const response = await POST(
        rawRequest({
          body: body.stream,
          query,
          headers: { "content-length": "68", ...headers },
        }),
      );
      await delay(30);

      expect(response.status).toBe(status);
      expect(body.seen).toEqual({ bytes: 0, cancelled: false });
    },
  );
});
