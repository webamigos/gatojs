import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OptionPage } from "../option-page";
import { createOptionSearch, SEARCH_DELAY_MS } from "../option-search";
import { pendingServer, type PendingRequest } from "./pending-server.fixture";

const ANN = { value: "1", label: "Ann" };
const ADA = { value: "2", label: "Ada" };

async function pass(milliseconds: number) {
  await vi.advanceTimersByTimeAsync(milliseconds);
}

async function answer(request: PendingRequest, page: OptionPage) {
  request.answer(page);
  await pass(0);
}

async function fail(request: PendingRequest) {
  request.fail();
  await pass(0);
}

async function openedWithAdaAndAnn() {
  const server = pendingServer();
  const field = createOptionSearch();
  field.open(server.search, "");
  await answer(server.request(0), { options: [ADA, ANN], hasMore: true });
  return { server, field };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createOptionSearch: opening the list", () => {
  it("has no options and is ready before the list was opened", () => {
    expect(createOptionSearch().state()).toEqual({
      phase: "ready",
      options: [],
      hasMore: false,
    });
  });

  it("searches at once and shows the answer", async () => {
    const server = pendingServer();
    const field = createOptionSearch();

    field.open(server.search, "");

    expect(server.queries()).toEqual([""]);
    expect(server.request(0).signal.aborted).toBe(false);
    expect(field.state()).toMatchObject({ phase: "searching", options: [] });

    await answer(server.request(0), { options: [ADA, ANN], hasMore: true });

    expect(field.state()).toEqual({
      phase: "ready",
      options: [
        { value: "2", label: "Ada" },
        { value: "1", label: "Ann" },
      ],
      hasMore: true,
    });
    expect(server.request(0).signal.aborted).toBe(false);
  });

  it("searches for the text that opened the list, without a delay", () => {
    const server = pendingServer();
    const field = createOptionSearch();

    field.open(server.search, "a");

    expect(server.queries()).toEqual(["a"]);
  });

  it("searches without the spaces around the text that opened the list, and the same text changes nothing", async () => {
    const server = pendingServer();
    const field = createOptionSearch();

    field.open(server.search, " ann ");
    expect(server.queries()).toEqual(["ann"]);
    const before = field.state();
    field.type(server.search, "ann");
    await pass(1_000);

    expect(server.queries()).toEqual(["ann"]);
    expect(server.request(0).signal.aborted).toBe(false);
    expect(field.state()).toBe(before);
  });

  it("starts without the old options after it was closed", async () => {
    const { server, field } = await openedWithAdaAndAnn();
    field.close();

    field.open(server.search, "");

    expect(field.state()).toMatchObject({ phase: "searching", options: [] });
    expect(server.queries()).toEqual(["", ""]);
  });

  it("opening again during the delay drops the search for the typed text", async () => {
    const { server, field } = await openedWithAdaAndAnn();
    field.type(server.search, "ann");

    field.open(server.search, "");
    await pass(1_000);

    expect(server.queries()).toEqual(["", ""]);
    expect(server.request(1).signal.aborted).toBe(false);
  });

  it("opening again while a search runs aborts it and shows only the new answer", async () => {
    const server = pendingServer();
    const field = createOptionSearch();
    field.open(server.search, "ann");

    field.open(server.search, "");
    expect(server.request(0).signal.aborted).toBe(true);
    await answer(server.request(1), { options: [ADA], hasMore: false });
    await answer(server.request(0), { options: [ANN], hasMore: false });

    expect(field.state()).toEqual({
      phase: "ready",
      options: [{ value: "2", label: "Ada" }],
      hasMore: false,
    });
  });
});

describe("createOptionSearch: typing", () => {
  it("searches once, 250 ms after the last key, and keeps the old options until then", async () => {
    const { server, field } = await openedWithAdaAndAnn();
    const old = [
      { value: "2", label: "Ada" },
      { value: "1", label: "Ann" },
    ];

    field.type(server.search, "a");
    expect(field.state()).toMatchObject({ phase: "searching", options: old });
    await pass(100);
    field.type(server.search, "an");
    await pass(100);
    field.type(server.search, "ann");

    await pass(249);
    expect(server.queries()).toEqual([""]);
    expect(field.state()).toMatchObject({ phase: "searching", options: old });

    await pass(1);
    expect(server.queries()).toEqual(["", "ann"]);
    expect(field.state()).toMatchObject({ phase: "searching", options: old });

    await pass(1_000);
    expect(server.queries()).toEqual(["", "ann"]);
  });

  it("waits a quarter of a second", () => {
    expect(SEARCH_DELAY_MS).toBe(250);
  });

  it("searches without the spaces around the text", async () => {
    const { server, field } = await openedWithAdaAndAnn();

    field.type(server.search, " ann ");
    await pass(250);

    expect(server.queries()).toEqual(["", "ann"]);
  });

  it("a space added while the text is searched changes nothing", async () => {
    const { server, field } = await openedWithAdaAndAnn();
    field.type(server.search, " ann ");
    await pass(250);
    const before = field.state();

    field.type(server.search, "ann ");
    await pass(1_000);

    expect(server.queries()).toEqual(["", "ann"]);
    expect(server.request(1).signal.aborted).toBe(false);
    expect(field.state()).toBe(before);
  });

  it("a space added after the answer changes nothing", async () => {
    const { server, field } = await openedWithAdaAndAnn();
    field.type(server.search, " ann ");
    await pass(250);
    await answer(server.request(1), { options: [ANN], hasMore: false });
    const before = field.state();
    expect(before.phase).toBe("ready");

    field.type(server.search, "ann ");
    await pass(1_000);

    expect(server.queries()).toEqual(["", "ann"]);
    expect(field.state()).toBe(before);
  });

  it("a letter typed and deleted during the delay does not leave the list searching", async () => {
    const { server, field } = await openedWithAdaAndAnn();

    field.type(server.search, "a");
    field.type(server.search, "");
    await pass(250);
    await answer(server.request(server.queries().length - 1), {
      options: [ADA, ANN],
      hasMore: true,
    });

    expect(server.queries()).not.toContain("a");
    expect(field.state()).toEqual({
      phase: "ready",
      options: [
        { value: "2", label: "Ada" },
        { value: "1", label: "Ann" },
      ],
      hasMore: true,
    });
  });

  it("uses the search function handed in with the last key", async () => {
    const { server, field } = await openedWithAdaAndAnn();
    const newServer = pendingServer();

    field.type(server.search, "a");
    field.type(newServer.search, "an");
    await pass(250);

    expect(server.queries()).toEqual([""]);
    expect(newServer.queries()).toEqual(["an"]);
  });
});

describe("createOptionSearch: a late answer to an older text", () => {
  async function anRunsAndAnnWasTyped() {
    const server = pendingServer();
    const field = createOptionSearch();
    field.open(server.search, "an");
    expect(server.request(0).signal.aborted).toBe(false);
    field.type(server.search, "ann");
    return { server, field };
  }

  it("the older search is aborted by the key, not 250 ms later", async () => {
    const { server } = await anRunsAndAnnWasTyped();

    expect(server.request(0).signal.aborted).toBe(true);
    expect(server.queries()).toEqual(["an"]);
  });

  it.each([
    [
      "answer",
      (late: PendingRequest) => answer(late, { options: [ADA], hasMore: true }),
    ],
    ["failure", fail],
  ])("a late %s during the delay changes nothing", async (_label, arrive) => {
    const { server, field } = await anRunsAndAnnWasTyped();
    const before = field.state();

    await arrive(server.request(0));

    expect(field.state()).toBe(before);
    expect(before).toMatchObject({ phase: "searching", options: [] });
    await pass(250);
    expect(server.queries()).toEqual(["an", "ann"]);
  });

  it.each([
    [
      "answer",
      (late: PendingRequest) => answer(late, { options: [ADA], hasMore: true }),
    ],
    ["failure", fail],
  ])(
    "a late %s before the new answer changes nothing",
    async (_label, arrive) => {
      const { server, field } = await anRunsAndAnnWasTyped();
      await pass(250);
      const before = field.state();

      await arrive(server.request(0));
      expect(field.state()).toBe(before);
      expect(before).toMatchObject({ phase: "searching", options: [] });

      await answer(server.request(1), { options: [ANN], hasMore: false });
      expect(field.state()).toEqual({
        phase: "ready",
        options: [{ value: "1", label: "Ann" }],
        hasMore: false,
      });
    },
  );

  it.each([
    [
      "answer",
      (late: PendingRequest) => answer(late, { options: [ADA], hasMore: true }),
    ],
    ["failure", fail],
  ])(
    "a late %s after the new answer changes nothing",
    async (_label, arrive) => {
      const { server, field } = await anRunsAndAnnWasTyped();
      await pass(250);
      await answer(server.request(1), { options: [ANN], hasMore: false });

      await arrive(server.request(0));

      expect(field.state()).toEqual({
        phase: "ready",
        options: [{ value: "1", label: "Ann" }],
        hasMore: false,
      });
    },
  );
});

describe("createOptionSearch: a failed search", () => {
  async function annFailed() {
    const { server, field } = await openedWithAdaAndAnn();
    field.type(server.search, " ann ");
    await pass(250);
    await fail(server.request(1));
    return { server, field };
  }

  it("shows no options", async () => {
    const { field } = await annFailed();

    expect(field.state()).toEqual({
      phase: "failed",
      options: [],
      hasMore: false,
    });
  });

  it("trying again searches for the same text at once", async () => {
    const { server, field } = await annFailed();

    field.retry(server.search);

    expect(server.queries()).toEqual(["", "ann", "ann"]);
    expect(server.request(2).signal.aborted).toBe(false);
    expect(field.state()).toMatchObject({ phase: "searching", options: [] });

    await answer(server.request(2), { options: [ANN], hasMore: false });

    expect(field.state()).toEqual({
      phase: "ready",
      options: [{ value: "1", label: "Ann" }],
      hasMore: false,
    });
    await pass(1_000);
    expect(server.queries()).toEqual(["", "ann", "ann"]);
  });

  it("the same text does not search again, another text does after 250 ms", async () => {
    const { server, field } = await annFailed();
    const before = field.state();

    field.type(server.search, "ann");
    await pass(1_000);
    expect(field.state()).toBe(before);
    expect(server.queries()).toEqual(["", "ann"]);

    field.type(server.search, "an");
    expect(field.state()).toMatchObject({ phase: "searching", options: [] });
    await pass(249);
    expect(server.queries()).toEqual(["", "ann"]);
    await pass(1);
    expect(server.queries()).toEqual(["", "ann", "an"]);
  });
});

describe("createOptionSearch: closing the list", () => {
  it.each([
    [
      "answer",
      (late: PendingRequest) =>
        answer(late, { options: [ANN], hasMore: false }),
    ],
    ["failure", fail],
  ])(
    "aborts the running search, ignores its %s and keeps the options for the closing list",
    async (_label, arrive) => {
      const { server, field } = await openedWithAdaAndAnn();
      field.type(server.search, "ann");
      await pass(250);

      field.close();
      expect(server.request(1).signal.aborted).toBe(true);
      const closed = field.state();
      await arrive(server.request(1));

      expect(field.state()).toBe(closed);
      expect(closed.options).toEqual([
        { value: "2", label: "Ada" },
        { value: "1", label: "Ann" },
      ]);
    },
  );

  it("during the delay sends no search", async () => {
    const { server, field } = await openedWithAdaAndAnn();
    field.type(server.search, "ann");
    await pass(100);

    field.close();
    await pass(1_000);

    expect(server.queries()).toEqual([""]);
  });
});

describe("createOptionSearch: listeners", () => {
  it("are called with each change of the state, until they are unsubscribed", async () => {
    const server = pendingServer();
    const field = createOptionSearch();
    const seen: string[] = [];
    const unsubscribe = field.subscribe(() => seen.push(field.state().phase));
    expect(seen).toEqual([]);

    field.open(server.search, "");
    expect(seen).toEqual(["searching"]);
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });
    expect(seen).toEqual(["searching", "ready"]);

    unsubscribe();
    field.type(server.search, "ann");
    await pass(250);
    await fail(server.request(1));
    expect(field.state().phase).toBe("failed");
    expect(seen).toEqual(["searching", "ready"]);
  });

  it("one that is unsubscribed does not take the others with it", () => {
    const field = createOptionSearch();
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribeFirst = field.subscribe(first);
    field.subscribe(second);

    unsubscribeFirst();
    field.open(pendingServer().search, "");

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("get the same object until something changes", async () => {
    const fresh = createOptionSearch();
    expect(fresh.state()).toBe(fresh.state());

    const { server, field } = await openedWithAdaAndAnn();
    const before = field.state();
    await pass(1_000);
    expect(field.state()).toBe(before);

    field.type(server.search, "ann");
    expect(field.state()).not.toBe(before);
  });
});
