// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { createClock, createHexRandom, seqsFor } from "./collector-helpers";

vi.mock("@/modules.data.generated", () => {
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    {
      key: "devtools",
      public: true,
      nav: [],
      routePrefixes: ["/gato-devtools"],
    },
    { key: "jobs", nav: [], routePrefixes: ["/admin/jobs"] },
  ];
  return { modules };
});

type Attribution = {
  session: string | null;
  page: string | null;
  requestId: string | null;
};

const NO_ATTRIBUTION: Attribution = {
  session: null,
  page: null,
  requestId: null,
};

async function setup(
  overrides: {
    secretValues?: () => ReadonlyMap<string, string>;
    sqlParams?: () => boolean;
  } = {},
) {
  const { createCollector } = await import("../collector");
  const { createSink } = await import("../sink");
  const clock = createClock();
  const collector = createCollector({
    now: clock.now,
    random: createHexRandom(),
  });
  const onUnknownKind = vi.fn();
  const state: { attribute: () => Promise<Attribution> } = {
    attribute: async () => NO_ATTRIBUTION,
  };
  const sink = createSink(collector, {
    secretValues: overrides.secretValues ?? (() => new Map()),
    attribute: () => state.attribute(),
    sqlParams: overrides.sqlParams ?? (() => false),
    onUnknownKind,
  });
  const sessionA = collector.openSession();
  state.attribute = async () => ({
    session: sessionA,
    page: null,
    requestId: null,
  });
  return { collector, sink, onUnknownKind, state, sessionA };
}

type Harness = Awaited<ReturnType<typeof setup>>;

function storedFor(harness: Harness, session: string) {
  return harness.collector.entriesFor(session, {
    since: 0,
    limit: 10_000,
    loopback: true,
  }).entries;
}

describe("sink redaction before storing", () => {
  it("stores a command's password redacted and keeps the other fields", async () => {
    const harness = await setup();

    harness.sink.record("command", {
      input: { password: "hunter2-pass", name: "Ann" },
    });
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      input: { password: "[REDACTED]", name: "Ann" },
    });
  });

  it("leaves no unredacted copy in anything a reader or a listener can see", async () => {
    const harness = await setup();
    const heard: unknown[] = [];
    harness.collector.subscribe((entry) => heard.push(entry));

    harness.sink.record("command", { input: { password: "hunter2-pass" } });
    harness.sink.record("log", {
      level: "info",
      message: "m",
      attributes: { apiKey: "key-abcdef-123" },
    });
    await harness.collector.settled();

    const everything = JSON.stringify([
      storedFor(harness, harness.sessionA),
      heard,
      harness.collector.entriesFor(harness.sessionA, {
        since: 0,
        limit: 100,
        loopback: false,
      }),
    ]);
    expect(everything).not.toContain("hunter2-pass");
    expect(everything).not.toContain("key-abcdef-123");
    expect(everything).toContain("[REDACTED]");
  });

  it("replaces a secret env value anywhere in the data with its variable name", async () => {
    const harness = await setup({
      secretValues: () => new Map([["s3cr3t-value-123", "BETTER_AUTH_SECRET"]]),
    });

    harness.sink.record("command", {
      error: "failed: s3cr3t-value-123 rejected",
      nested: { list: ["s3cr3t-value-123"] },
    });
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      error: "failed: [REDACTED:BETTER_AUTH_SECRET] rejected",
      nested: { list: ["[REDACTED:BETTER_AUTH_SECRET]"] },
    });
  });

  it("redacts events and logs as well", async () => {
    const harness = await setup();

    harness.sink.record("event", {
      name: "user.created",
      payload: { token: "tok-12345678" },
    });
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      name: "user.created",
      payload: { token: "[REDACTED]" },
    });
  });

  it("cuts a 40000 character string to 2000 characters before the byte cap, and stores the entry", async () => {
    const harness = await setup();

    harness.sink.record("command", { text: "x".repeat(40_000) });
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      text: `${"x".repeat(2000)}[TRUNCATED 38000]`,
    });
  });

  it("stores an entry whose redacted strings total over 32768 bytes as truncated data with a preview", async () => {
    const harness = await setup();
    const data = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`k${index}`, "x".repeat(2000)]),
    );

    harness.sink.record("command", data);
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      truncated: true,
      bytes: 40_171,
      preview: `{"k0":"${"x".repeat(193)}`,
    });
  });

  it("stores an entry of six 2000 character multibyte keys as truncated data with a preview", async () => {
    const harness = await setup();
    const data = Object.fromEntries(
      Array.from({ length: 6 }, (_, index) => [`k${index}`, "漢".repeat(2000)]),
    );

    harness.sink.record("command", data);
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      truncated: true,
      bytes: 36_049,
      preview: `{"k0":"${"漢".repeat(193)}`,
    });
  });
});

describe("sink truncated previews", () => {
  it("builds the preview from the redacted data, never from the raw secret", async () => {
    const harness = await setup();
    const data = {
      password: "hunter2",
      ...Object.fromEntries(
        Array.from({ length: 20 }, (_, index) => [
          `k${index}`,
          "x".repeat(2000),
        ]),
      ),
    };

    harness.sink.record("command", data);
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      truncated: true,
      bytes: 40_195,
      preview: `{"password":"[REDACTED]","k0":"${"x".repeat(169)}`,
    });
    expect(JSON.stringify(entry)).not.toContain("hunter2");
  });

  it("redacts a secret value from the environment inside the preview", async () => {
    const harness = await setup({
      secretValues: () => new Map([["s3cr3t-value-123", "AUTH_SECRET"]]),
    });
    const data = {
      note: "s3cr3t-value-123",
      ...Object.fromEntries(
        Array.from({ length: 20 }, (_, index) => [
          `k${index}`,
          "x".repeat(2000),
        ]),
      ),
    };

    harness.sink.record("command", data);
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    const { preview } = entry.data as { preview: string };
    expect(preview.startsWith('{"note":"[REDACTED:AUTH_SECRET]","k0":"')).toBe(
      true,
    );
    expect(preview).not.toContain("s3cr3t-value-123");
    expect(preview).toHaveLength(200);
  });
});

describe("sink query params", () => {
  const queryData = {
    sql: "select 1",
    durationMs: 3,
    target: null,
    params: [1, "a"],
  };

  it("drops params of a query entry by default and keeps the rest", async () => {
    const harness = await setup();

    harness.sink.record("query", queryData);
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({
      sql: "select 1",
      durationMs: 3,
      target: null,
    });
    expect(entry.data).not.toHaveProperty("params");
  });

  it("keeps params when sqlParams() is true", async () => {
    const harness = await setup({ sqlParams: () => true });

    harness.sink.record("query", queryData);
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual(queryData);
  });

  it("keeps a params field of another kind even when sqlParams() is false", async () => {
    const harness = await setup();

    harness.sink.record("command", { params: [1] });
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toEqual({ params: [1] });
  });

  it("still redacts params that are kept", async () => {
    const harness = await setup({ sqlParams: () => true });

    harness.sink.record("query", {
      ...queryData,
      params: ["Bearer eyJa.eyJb.sig"],
    });
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry.data).toMatchObject({ params: ["Bearer [REDACTED:JWT]"] });
  });
});

describe("sink kinds", () => {
  it("stores a core kind and a kind of an installed module", async () => {
    const harness = await setup();

    harness.sink.record("command", { n: 1 });
    harness.sink.record("jobs.enqueue", { n: 2 });
    harness.sink.record("jobs.a.b", { n: 3 });
    await harness.collector.settled();

    expect(
      storedFor(harness, harness.sessionA).map((entry) => entry.kind),
    ).toEqual(["command", "jobs.enqueue", "jobs.a.b"]);
    expect(harness.onUnknownKind).not.toHaveBeenCalled();
  });

  it("drops an unknown kind and a kind of a module that is not installed, reporting each once", async () => {
    const harness = await setup();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      harness.sink.record("nope", { n: attempt });
      harness.sink.record("ghost.x", { n: attempt });
    }
    harness.sink.record("command", { n: 99 });
    await harness.collector.settled();

    expect(
      storedFor(harness, harness.sessionA).map((entry) => entry.kind),
    ).toEqual(["command"]);
    expect(harness.onUnknownKind).toHaveBeenCalledTimes(2);
    expect(harness.onUnknownKind).toHaveBeenCalledWith("nope");
    expect(harness.onUnknownKind).toHaveBeenCalledWith("ghost.x");
  });

  it("drops a dotted kind whose prefix is a core kind, not a module", async () => {
    const harness = await setup();

    harness.sink.record("command.extra", { n: 1 });
    await harness.collector.settled();

    expect(storedFor(harness, harness.sessionA)).toEqual([]);
    expect(harness.onUnknownKind).toHaveBeenCalledWith("command.extra");
  });
});

describe("sink ordering and attribution", () => {
  it("returns synchronously and shows the entry only after settled()", async () => {
    const harness = await setup();

    const returned = harness.sink.record("command", { n: 1 });

    expect(returned).toBeUndefined();
    expect(storedFor(harness, harness.sessionA)).toEqual([]);
    await harness.collector.settled();
    expect(storedFor(harness, harness.sessionA)).toHaveLength(1);
  });

  it("keeps record order in seq even when attributions resolve in the opposite order", async () => {
    const harness = await setup();
    const resolvers: Array<(value: Attribution) => void> = [];
    harness.state.attribute = () =>
      new Promise<Attribution>((resolve) => {
        resolvers.push(resolve);
      });

    harness.sink.record("command", { n: 1 });
    harness.sink.record("command", { n: 2 });
    const settled = harness.collector.settled();
    const attribution = {
      session: harness.sessionA,
      page: null,
      requestId: null,
    };
    resolvers[1](attribution);
    await Promise.resolve();
    await Promise.resolve();
    resolvers[0](attribution);
    await settled;

    const entries = storedFor(harness, harness.sessionA);
    expect(entries.map((entry) => [entry.seq, entry.data])).toEqual([
      [1, { n: 1 }],
      [2, { n: 2 }],
    ]);
  });

  it("copies session, page and request id from the attribution", async () => {
    const harness = await setup();
    harness.state.attribute = async () => ({
      session: harness.sessionA,
      page: "/admin/users",
      requestId: "req-7",
    });

    harness.sink.record("command", { n: 1 });
    await harness.collector.settled();

    const [entry] = storedFor(harness, harness.sessionA);
    expect(entry).toMatchObject({
      session: harness.sessionA,
      page: "/admin/users",
      requestId: "req-7",
      kind: "command",
    });
  });

  it("files an unattributed entry where only a loopback reader sees it", async () => {
    const harness = await setup();
    harness.state.attribute = async () => NO_ATTRIBUTION;

    harness.sink.record("command", { n: 1 });
    await harness.collector.settled();

    expect(seqsFor(harness.collector, harness.sessionA, false)).toEqual([]);
    expect(seqsFor(harness.collector, harness.sessionA, true)).toEqual([1]);
  });

  it("lands an entry without a session in the session its request id was bound to", async () => {
    const harness = await setup();
    const sessionB = harness.collector.openSession();
    harness.collector.bindRequest("req-9", harness.sessionA);
    harness.state.attribute = async () => ({
      session: null,
      page: null,
      requestId: "req-9",
    });

    harness.sink.record("command", { n: 1 });
    await harness.collector.settled();

    expect(seqsFor(harness.collector, harness.sessionA, false)).toEqual([1]);
    expect(seqsFor(harness.collector, sessionB, true)).toEqual([]);
  });

  it("keeps two sessions' entries apart", async () => {
    const harness = await setup();
    const sessionB = harness.collector.openSession();
    const queue: Attribution[] = [
      { session: harness.sessionA, page: null, requestId: null },
      { session: sessionB, page: null, requestId: null },
    ];
    harness.state.attribute = async () => queue.shift() ?? NO_ATTRIBUTION;

    harness.sink.record("command", { n: 1 });
    harness.sink.record("command", { n: 2 });
    await harness.collector.settled();

    expect(
      harness.collector
        .entriesFor(harness.sessionA, { since: 0, limit: 10, loopback: false })
        .entries.map((entry) => entry.data),
    ).toEqual([{ n: 1 }]);
    expect(
      harness.collector
        .entriesFor(sessionB, { since: 0, limit: 10, loopback: false })
        .entries.map((entry) => entry.data),
    ).toEqual([{ n: 2 }]);
  });

  it("does not throw or leak a rejection when attribution fails", async () => {
    const harness = await setup();
    harness.state.attribute = async () => {
      throw new Error("headers unavailable");
    };

    expect(() => harness.sink.record("command", { n: 1 })).not.toThrow();
    await expect(harness.collector.settled()).resolves.toBeUndefined();
    expect(JSON.stringify(storedFor(harness, harness.sessionA))).not.toContain(
      "headers unavailable",
    );
  });
});
