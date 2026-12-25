// @vitest-environment node
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bytes,
  closedSource,
  openSource,
  settledWithinASecond,
} from "../services/__tests__/object-stream-contract";
import {
  CSV,
  getRequest,
  KEY,
  openLinksWorld,
  paramsOf,
  putRequest,
  tokenOf,
  wholeAnswer,
} from "./links-world";

const { registry } = vi.hoisted(() => ({
  registry: { modules: [{ key: "storage", nav: [], routePrefixes: [] }] },
}));

vi.mock("@/modules.data.generated", () => ({
  get modules() {
    return registry.modules;
  },
}));
vi.mock("@/env", () => ({
  env: {
    get APP_URL() {
      return process.env.APP_URL;
    },
    get BETTER_AUTH_SECRET() {
      return process.env.BETTER_AUTH_SECRET;
    },
  },
}));

const NOT_FOUND = { status: 404, headers: [], body: "" };
const THREE_BYTES = { "Content-Type": "text/csv", "Content-Length": "3" };
const STORAGE_MODULE = { key: "storage", nav: [], routePrefixes: [] };

type World = Awaited<ReturnType<typeof openLinksWorld>>;
type Loaded = Awaited<ReturnType<World["load"]>>;

let world: World;

beforeEach(async () => {
  registry.modules = [STORAGE_MODULE];
  world = await openLinksWorld();
});

afterEach(async () => {
  await world.close();
});

async function readToken({ api, org1 }: Loaded, key = KEY): Promise<string> {
  return tokenOf((await api.createReadLink(org1, key)).url);
}

async function writeToken({ api, org1 }: Loaded, key = KEY): Promise<string> {
  return tokenOf((await api.createWriteLink(org1, key, CSV)).url);
}

function store({ api, org1 }: Loaded, content: string): Promise<void> {
  return api.putObject(org1, KEY, bytes(content), "text/csv");
}

async function storedText({ api, org1 }: Loaded, key = KEY) {
  const stored = await api.getObject(org1, key);
  return stored === null ? null : new TextDecoder().decode(stored.body);
}

function get({ route }: Loaded, token: string): Promise<Response> {
  return route.GET(getRequest(token), paramsOf(token));
}

function put(
  { route }: Loaded,
  token: string,
  body: ReadableStream<Uint8Array> | string,
  headers: Record<string, string> = THREE_BYTES,
  signal?: AbortSignal,
): Promise<Response> {
  return route.PUT(putRequest(token, body, headers, signal), paramsOf(token));
}

describe("the methods of the route", () => {
  it("are GET and PUT and no other", async () => {
    const { route } = await world.load();

    const methods = [
      "DELETE",
      "GET",
      "HEAD",
      "OPTIONS",
      "PATCH",
      "POST",
      "PUT",
    ].filter((method) => method in route);

    expect(methods).toEqual(["GET", "PUT"]);
  });
});

describe("GET with a read link", () => {
  it("answers with the bytes as a private download", async () => {
    const loaded = await world.load();
    await store(loaded, "old");

    const response = await get(loaded, await readToken(loaded));

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("old");
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-length": "3",
      "content-type": "application/octet-stream",
      "content-disposition": "attachment",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
  });

  it("answers for an object of zero bytes", async () => {
    const loaded = await world.load();
    await store(loaded, "");

    const response = await get(loaded, await readToken(loaded));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("0");
    expect(await response.text()).toBe("");
  });

  it("answers more than once", async () => {
    const loaded = await world.load();
    await store(loaded, "old");
    const token = await readToken(loaded);

    await (await get(loaded, token)).text();
    const second = await get(loaded, token);

    expect(await second.text()).toBe("old");
  });

  it.each([
    ["2026-12-25T12:14:59.999Z", 200],
    ["2026-12-25T12:15:00.001Z", 404],
    ["2026-12-25T12:15:01.000Z", 404],
    ["2027-12-25T12:00:00.000Z", 404],
  ])("made at noon answers at %s with %d", async (time, status) => {
    const loaded = await world.load();
    await store(loaded, "old");
    const token = await readToken(loaded);

    vi.setSystemTime(new Date(time));
    const response = await get(loaded, token);
    await response.body?.cancel();

    expect(response.status).toBe(status);
  });
});

describe("PUT with a write link", () => {
  it("stores the body under the key of the link and answers with an empty 200", async () => {
    const loaded = await world.load();
    const link = await loaded.api.createWriteLink(loaded.org1, KEY, CSV);

    const response = await put(
      loaded,
      tokenOf(link.url),
      closedSource(bytes("ab"), bytes("cde")),
      { ...link.headers, "Content-Length": "5" },
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(await storedText(loaded)).toBe("abcde");
    expect(await world.files()).toEqual(["orgs/org1/exports/a.csv"]);
  });

  it("stores an empty body", async () => {
    const loaded = await world.load();

    const response = await put(
      loaded,
      await writeToken(loaded),
      closedSource(),
      { "Content-Type": "text/csv", "Content-Length": "0" },
    );

    expect(response.status).toBe(200);
    expect(await storedText(loaded)).toBe("");
  });

  it.each([
    ["2026-12-25T12:14:59.999Z", 200, ["orgs/org1/exports/a.csv"]],
    ["2026-12-25T12:15:01.000Z", 404, []],
  ])(
    "made at noon answers at %s with %d",
    async (time, status, expectedFiles) => {
      const loaded = await world.load();
      const token = await writeToken(loaded);

      vi.setSystemTime(new Date(time));

      expect((await put(loaded, token, "abc")).status).toBe(status);
      expect(await world.files()).toEqual(expectedFiles);
    },
  );

  it.each([
    ["a declared length above the limit", "6", 413],
    ["a much larger declared length", "9007199254740991", 413],
    ["no declared length", undefined, 411],
    ["a length that is a word", "abc", 400],
    ["a negative length", "-1", 400],
    ["a fractional length", "1.5", 400],
    ["a length with an exponent", "1e0", 400],
    ["a hexadecimal length", "0x3", 400],
  ])("refuses %s before it reads the body", async (_label, length, status) => {
    const loaded = await world.load();
    const source = openSource();

    const response = await settledWithinASecond(
      put(loaded, await writeToken(loaded), source.stream, {
        "Content-Type": "text/csv",
        ...(length === undefined ? {} : { "Content-Length": length }),
      }),
    );

    expect(response).toHaveProperty("status", status);
    expect(source.pulled).not.toHaveBeenCalled();
    expect(await world.files()).toEqual([]);
  });

  it.each([
    ["longer", "abcdef", "5"],
    ["longer, within the limit,", "abcd", "3"],
    ["shorter", "ab", "3"],
  ])(
    "stores nothing when the body is %s than declared",
    async (_label, content, length) => {
      const loaded = await world.load();

      const response = await put(
        loaded,
        await writeToken(loaded),
        closedSource(bytes(content)),
        { "Content-Type": "text/csv", "Content-Length": length },
      );

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(await world.files()).toEqual([]);
    },
  );

  it.each([
    ["another type", { "Content-Type": "text/plain" }],
    ["another parameter", { "Content-Type": "text/csv; charset=utf-8" }],
    ["no type", {}],
  ])("refuses %s without reading the body", async (_label, type) => {
    const loaded = await world.load();
    const source = openSource();

    const response = await settledWithinASecond(
      put(loaded, await writeToken(loaded), source.stream, {
        ...type,
        "Content-Length": "3",
      }),
    );

    expect(response).toHaveProperty("status", 403);
    expect(source.pulled).not.toHaveBeenCalled();
    expect(await world.files()).toEqual([]);
  });

  it("refuses a second write to the key, and keeps the first object", async () => {
    const loaded = await world.load();
    const token = await writeToken(loaded);
    await put(loaded, token, "abc");

    const sameLink = await put(loaded, token, "xyz");
    const newLink = await put(loaded, await writeToken(loaded), "xyz");

    expect(sameLink.status).toBe(409);
    expect(newLink.status).toBe(409);
    expect(await storedText(loaded)).toBe("abc");
    expect(await world.files()).toEqual(["orgs/org1/exports/a.csv"]);
  });

  it("lets exactly one of two writes that start together win, with its whole body", async () => {
    const loaded = await world.load();

    for (let round = 0; round < 40; round += 1) {
      const key = `orgs/org1/exports/race-${round}.csv`;
      const token = await writeToken(loaded, key);

      const [first, second] = await Promise.all([
        put(loaded, token, closedSource(bytes("a"), bytes("bc"))),
        put(loaded, token, closedSource(bytes("vw"), bytes("xyz")), {
          "Content-Type": "text/csv",
          "Content-Length": "5",
        }),
      ]);

      const statuses = [first.status, second.status];
      expect([
        [200, 409],
        [409, 200],
      ]).toContainEqual(statuses);
      expect(await storedText(loaded, key)).toBe(
        first.status === 200 ? "abc" : "vwxyz",
      );
    }
  });

  it("stores nothing when the caller hangs up while the body is silent", async () => {
    const loaded = await world.load();
    const token = await writeToken(loaded);
    const caller = new AbortController();
    const source = openSource();
    source.push("a");
    const outcome = put(
      loaded,
      token,
      source.stream,
      THREE_BYTES,
      caller.signal,
    ).then(
      (response) => response.status,
      () => "rejected",
    );
    await vi.waitFor(async () => expect(await world.files()).toHaveLength(1));
    await delay(20);
    caller.abort();

    const settled = await settledWithinASecond(outcome);

    expect(settled).not.toBe("still waiting after one second");
    expect(settled).not.toBe(200);
    expect(await world.files()).toEqual([]);
    expect((await put(loaded, token, "abc")).status).toBe(200);
  });
});

describe("PUT when the caller hangs up", () => {
  // WHY: Next.js aborts request.signal with an error of this name, and
  // Node.js then fails the body with ECONNRESET.
  const responseAborted = () =>
    Object.assign(new Error(), { name: "ResponseAborted" });
  const connectionReset = () =>
    Object.assign(new Error("aborted"), { code: "ECONNRESET" });

  type Source = ReturnType<typeof openSource>;
  const hangUps: [string, (caller: AbortController, source: Source) => void][] =
    [
      ["the signal has no reason", (caller) => caller.abort()],
      [
        "the signal has the reason of Next.js",
        (caller) => caller.abort(responseAborted()),
      ],
      [
        "the body fails right after the signal",
        (caller, source) => {
          caller.abort(responseAborted());
          source.fail(connectionReset());
        },
      ],
    ];

  it.each(hangUps)(
    "answers with an empty 499 and stores nothing when %s",
    async (_label, hangUp) => {
      const loaded = await world.load();
      const token = await writeToken(loaded);
      const caller = new AbortController();
      const source = openSource();
      source.push("a");
      const outcome = put(
        loaded,
        token,
        source.stream,
        THREE_BYTES,
        caller.signal,
      ).then(
        async (response) => [response.status, await response.text()],
        (error: unknown) => ["rejected", error],
      );
      await vi.waitFor(async () => expect(await world.files()).toHaveLength(1));
      await delay(20);
      hangUp(caller, source);

      expect(await settledWithinASecond(outcome)).toEqual([499, ""]);
      expect(await world.files()).toEqual([]);
    },
  );

  it("answers with an empty 499 when the caller is gone before the write starts", async () => {
    const loaded = await world.load();
    const token = await writeToken(loaded);

    const outcome = await put(
      loaded,
      token,
      closedSource(bytes("abc")),
      THREE_BYTES,
      AbortSignal.abort(responseAborted()),
    ).then(
      async (response) => [response.status, await response.text()],
      (error: unknown) => ["rejected", error],
    );

    expect(outcome).toEqual([499, ""]);
    expect(await world.files()).toEqual([]);
  });
});

describe("the same 404 for every reason", () => {
  it.each([
    ["an empty token", ""],
    ["a word", "abc"],
    ["dots", "..."],
    ["a path", "../../orgs/org1/exports/a.csv"],
    ["a zero byte", "a\u0000b"],
    ["letters outside ASCII", "za\u017c\u00f3\u0142\u0107"],
    ["a lone percent sign", "%"],
    ["an empty JSON object", "e30.e30"],
    ["a long token", "a".repeat(20000)],
  ])("%s", async (_label, token) => {
    const loaded = await world.load();
    await store(loaded, "old");
    const request = () => getRequest("x");

    const read = await loaded.route.GET(request(), paramsOf(token));
    const write = await loaded.route.PUT(
      putRequest("x", "abc", THREE_BYTES),
      paramsOf(token),
    );

    expect(await wholeAnswer(read)).toEqual(NOT_FOUND);
    expect(await wholeAnswer(write)).toEqual(NOT_FOUND);
    expect(await storedText(loaded)).toBe("old");
  });

  it("a write link used to read an object that exists", async () => {
    const loaded = await world.load();
    await store(loaded, "old");

    const response = await get(loaded, await writeToken(loaded));

    expect(await wholeAnswer(response)).toEqual(NOT_FOUND);
  });

  it("a read link used to write to a free key, with the body unread", async () => {
    const loaded = await world.load();
    const source = openSource();

    const response = await settledWithinASecond(
      put(loaded, await readToken(loaded), source.stream),
    );

    expect(await wholeAnswer(response as Response)).toEqual(NOT_FOUND);
    expect(source.pulled).not.toHaveBeenCalled();
    expect(await world.files()).toEqual([]);
  });

  it("a read link used to write without a length", async () => {
    const loaded = await world.load();

    const response = await put(
      loaded,
      await readToken(loaded),
      closedSource(bytes("abc")),
      {},
    );

    expect(await wholeAnswer(response)).toEqual(NOT_FOUND);
  });

  it("an expired link, for a read and for a write", async () => {
    const loaded = await world.load();
    await store(loaded, "old");
    const read = await readToken(loaded);
    const write = await writeToken(loaded, "orgs/org1/exports/b.csv");
    vi.setSystemTime(new Date("2026-12-25T12:15:01.000Z"));

    expect(await wholeAnswer(await get(loaded, read))).toEqual(NOT_FOUND);
    expect(await wholeAnswer(await put(loaded, write, "abc"))).toEqual(
      NOT_FOUND,
    );
  });

  it("a missing object", async () => {
    const loaded = await world.load();

    const response = await get(loaded, await readToken(loaded));

    expect(await wholeAnswer(response)).toEqual(NOT_FOUND);
  });

  it("a storage that is not local, for a link that was valid on local", async () => {
    const onLocal = await world.load();
    await store(onLocal, "old");
    const read = await readToken(onLocal);
    const write = await writeToken(onLocal, "orgs/org1/exports/b.csv");
    vi.stubEnv("STORAGE_PROVIDER", "s3");
    vi.stubEnv("S3_ENDPOINT", "http://127.0.0.1:9");
    vi.stubEnv("S3_ACCESS_KEY_ID", "test-access-key");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "test-".padEnd(40, "s"));
    vi.stubEnv("S3_BUCKET", "bucket");
    const onS3 = await world.load();

    expect(await wholeAnswer(await get(onS3, read))).toEqual(NOT_FOUND);
    expect(await wholeAnswer(await put(onS3, write, "abc"))).toEqual(NOT_FOUND);
    expect(await wholeAnswer(await get(onS3, "abc"))).toEqual(NOT_FOUND);
    expect(await world.files()).toEqual(["orgs/org1/exports/a.csv"]);
  });

  it("a storage module that is off, for a valid link", async () => {
    const enabled = await world.load();
    await store(enabled, "old");
    const read = await readToken(enabled);
    const write = await writeToken(enabled, "orgs/org1/exports/b.csv");
    registry.modules = [];
    const disabled = await world.load();

    expect(await wholeAnswer(await get(disabled, read))).toEqual(NOT_FOUND);
    expect(await wholeAnswer(await put(disabled, write, "abc"))).toEqual(
      NOT_FOUND,
    );
    expect(await world.files()).toEqual(["orgs/org1/exports/a.csv"]);
  });
});
