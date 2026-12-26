// @vitest-environment node
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const UPLOAD_ID = "11111111-1111-4111-8111-111111111111";
const KEY = "orgs/org-a/scan/11111111-1111-4111-8111-111111111111.pdf";

const { state } = vi.hoisted(() => ({
  state: {
    organizationId: null as string | null,
    visibility: "ORGANIZATION",
    size: 6,
  },
}));

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () =>
        state.organizationId === null
          ? null
          : {
              user: { id: "user-1", role: "user" },
              session: { activeOrganizationId: state.organizationId },
            },
    },
  },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: {
      findFirst: async () => ({
        role: "member",
        organization: { timezone: null },
      }),
    },
    organization: {
      findUnique: async () => ({ id: state.organizationId, timezone: null }),
    },
    upload: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === "11111111-1111-4111-8111-111111111111"
          ? {
              id: where.id,
              organizationId: "org-a",
              key: "orgs/org-a/scan/11111111-1111-4111-8111-111111111111.pdf",
              fileName: "report.pdf",
              mimeType: "application/pdf",
              size: state.size,
              visibility: state.visibility,
            }
          : null,
    },
  },
}));

import {
  createInMemoryStorage,
  useInMemoryStorage as installStorage,
} from "@/features/storage/testing";
import { keepUntilTestEnds } from "@/test/keep-until-test-ends";
import { GET } from "../route";

const bytes = (text: string) => new TextEncoder().encode(text);
const opened = vi.fn<(key: string) => void>();
const cancelled = vi.fn<() => void>();
const LARGE = { contentLength: 1_048_577 };

let reset: () => void;

function openStorage(
  body: () => ReadableStream<Uint8Array>,
  length: { contentLength: number | undefined } = { contentLength: 6 },
) {
  state.size = length.contentLength ?? 6;
  reset = installStorage({
    ...createInMemoryStorage(),
    get: () => Promise.reject(new Error("the whole object was read")),
    getStream: async (key) => {
      opened(key);
      return { body: body(), contentType: "text/html", ...length };
    },
  }).reset;
}

async function nextTurns(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

function wholeObject(): ReadableStream<Uint8Array> {
  return new Blob([bytes("abcdef")]).stream();
}

function objectThatStopsAfterThreeBytes(): ReadableStream<Uint8Array> {
  let sent = false;
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (sent) {
          return new Promise(() => undefined);
        }
        sent = true;
        controller.enqueue(bytes("abc"));
      },
      cancel: () => cancelled(),
    },
    { highWaterMark: 0 },
  );
}

async function get(id = UPLOAD_ID, signal?: AbortSignal): Promise<Response> {
  const request = keepUntilTestEnds(
    new Request(`http://localhost/api/uploads/${id}`, { signal }),
  );
  return keepUntilTestEnds(
    await GET(request, { params: Promise.resolve({ id }) }),
  );
}

function openStorageSlowly(
  body: () => ReadableStream<Uint8Array>,
  length: { contentLength: number },
) {
  state.size = length.contentLength;
  let finishOpening: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    finishOpening = resolve;
  });
  reset = installStorage({
    ...createInMemoryStorage(),
    getStream: async (key) => {
      opened(key);
      await ready;
      return { body: body(), contentType: "text/html", ...length };
    },
  }).reset;
  return { finishOpening };
}

beforeEach(() => {
  state.organizationId = "org-a";
  state.visibility = "ORGANIZATION";
  state.size = 6;
});

afterEach(() => {
  reset();
});

describe("GET /api/uploads/[id] as a stream", () => {
  it("answers a private file with its length, the headers of today and every byte", async () => {
    openStorage(wholeObject);

    const response = await get();

    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      "content-length": "6",
      "content-type": "application/pdf",
      "content-disposition":
        "inline; filename=\"report.pdf\"; filename*=UTF-8''report.pdf",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "content-security-policy": "sandbox; default-src 'none'",
    });
    expect(await response.text()).toBe("abcdef");
    expect(opened.mock.calls).toEqual([[KEY]]);
  });

  it("answers a public file without a session, with a cache that lasts", async () => {
    openStorage(wholeObject);
    state.organizationId = null;
    state.visibility = "PUBLIC";

    const response = await get();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("6");
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(await response.text()).toBe("abcdef");
  });

  it("sends the first bytes before the storage has sent the rest", async () => {
    openStorage(objectThatStopsAfterThreeBytes, LARGE);

    const response = await Promise.race([get(), delay(2000, null)]);

    expect(response).not.toBeNull();
    const reader = response!.body!.getReader();
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toBe("abc");
    await reader.cancel();
  });

  it("has read a small object to its end before the answer starts, also when the caller takes no byte", async () => {
    const seen = { ended: false };
    const chunks = ["abc", "def"];
    openStorage(
      () =>
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              const next = chunks.shift();
              if (next === undefined) {
                seen.ended = true;
                controller.close();
                return;
              }
              controller.enqueue(bytes(next));
            },
          },
          { highWaterMark: 0 },
        ),
    );

    const response = await get();

    expect(seen.ended).toBe(true);
    expect(response.headers.get("content-length")).toBe("6");
    expect(await response.text()).toBe("abcdef");
  });

  it("cancels a large object at 60 seconds without a byte taken, not at 59", async () => {
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "Date",
        "performance",
      ],
    });
    try {
      openStorage(objectThatStopsAfterThreeBytes, LARGE);
      const response = await get();
      await nextTurns();

      await vi.advanceTimersByTimeAsync(59_000);
      await nextTurns();
      expect(cancelled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      await nextTurns();

      expect(cancelled).toHaveBeenCalledTimes(1);
      await expect(response.arrayBuffer()).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels the stream of the object when the caller hangs up", async () => {
    openStorage(objectThatStopsAfterThreeBytes, LARGE);
    const response = await Promise.race([get(), delay(2000, null)]);
    const reader = response!.body!.getReader();
    await reader.read();

    await reader.cancel();

    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it("does not invent a length that the storage does not know", async () => {
    openStorage(wholeObject, { contentLength: undefined });

    const response = await get();

    expect(response.status).toBe(200);
    expect([null, "6"]).toContain(response.headers.get("content-length"));
    expect(await response.text()).toBe("abcdef");
  });

  it("answers 404 with an empty body when the object is missing", async () => {
    reset = installStorage().reset;

    const response = await get();

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("content-disposition")).toBeNull();
  });

  it.each([
    ["without a session", null],
    ["to a user of another organization", "org-b"],
  ])(
    "answers 404 %s and does not open the object",
    async (_, organizationId) => {
      openStorage(wholeObject);
      state.organizationId = organizationId;

      const response = await get();

      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
      expect(opened).not.toHaveBeenCalled();
    },
  );

  it.each(["not-a-uuid", "33333333-3333-4333-8333-333333333333"])(
    "answers 404 for the id %s and does not open an object",
    async (id) => {
      openStorage(wholeObject);

      const response = await get(id);

      expect(response.status).toBe(404);
      expect(opened).not.toHaveBeenCalled();
    },
  );
});

describe("a caller of GET /api/uploads/[id] who leaves", () => {
  const unhandled = vi.fn<(reason: unknown) => void>();

  beforeEach(() => {
    process.on("unhandledRejection", unhandled);
  });

  afterEach(() => {
    process.off("unhandledRejection", unhandled);
  });

  it.each([
    ["small", { contentLength: 6 }],
    ["large", LARGE],
  ])(
    "while a %s object is being opened leaves no object stream open",
    async (_, length) => {
      const caller = new AbortController();
      const storage = openStorageSlowly(objectThatStopsAfterThreeBytes, length);
      const answer = get(UPLOAD_ID, caller.signal).catch(() => null);
      await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1));

      caller.abort();
      storage.finishOpening();
      await answer;

      await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
      await delay(20);
      expect(unhandled).not.toHaveBeenCalled();
    },
  );

  it("while a small object is read has the object stream cancelled", async () => {
    const caller = new AbortController();
    openStorage(objectThatStopsAfterThreeBytes);
    const answer = get(UPLOAD_ID, caller.signal).catch(() => null);
    await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(1));
    await delay(20);
    expect(cancelled).not.toHaveBeenCalled();

    caller.abort();

    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
    expect(await Promise.race([answer, delay(1000, "waiting")])).not.toBe(
      "waiting",
    );
    await delay(20);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("before the request is handled leaves no object stream open", async () => {
    openStorage(objectThatStopsAfterThreeBytes, LARGE);

    await get(UPLOAD_ID, AbortSignal.abort()).catch(() => null);
    await delay(20);

    expect(cancelled).toHaveBeenCalledTimes(opened.mock.calls.length);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("before the first byte is read has the object stream cancelled", async () => {
    const caller = new AbortController();
    openStorage(objectThatStopsAfterThreeBytes, LARGE);
    const response = await get(UPLOAD_ID, caller.signal);
    expect(response.status).toBe(200);
    expect(cancelled).not.toHaveBeenCalled();

    caller.abort();

    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
    await delay(20);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("in the middle has the object stream cancelled once, also when the server cancels the body too", async () => {
    const caller = new AbortController();
    openStorage(objectThatStopsAfterThreeBytes, LARGE);
    const response = await get(UPLOAD_ID, caller.signal);
    const reader = response.body!.getReader();
    await reader.read();

    caller.abort();
    await reader.cancel().catch(() => undefined);

    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
    await delay(20);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("after the last byte changes nothing", async () => {
    const caller = new AbortController();
    openStorage(
      () =>
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes("abcdef"));
            controller.close();
          },
          cancel: () => cancelled(),
        }),
    );
    const response = await get(UPLOAD_ID, caller.signal);
    const content = await response.text();

    caller.abort();
    await delay(20);

    expect(response.status).toBe(200);
    expect(content).toBe("abcdef");
    expect(cancelled).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });
});
