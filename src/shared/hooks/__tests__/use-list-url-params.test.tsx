import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import { slowPages } from "@/test/slow-pages";

const { stableRouter, currentSearch } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "", params: new URLSearchParams() },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    if (currentSearch.params.toString() !== currentSearch.value) {
      currentSearch.params = new URLSearchParams(currentSearch.value);
    }
    return currentSearch.params;
  },
}));

import { type ListUrlParams, useListUrlParams } from "../use-list-url-params";

function pushedUrl(): URL {
  expect(stableRouter.push).toHaveBeenCalledTimes(1);
  return new URL(String(stableRouter.push.mock.calls[0][0]), "http://test");
}

beforeEach(() => {
  currentSearch.value = "";
});

describe("useListUrlParams", () => {
  it("does not navigate by itself", () => {
    const { result } = renderHook(() => useListUrlParams("/users"));

    expect(result.current.update).toBeTypeOf("function");
    expect(stableRouter.push).not.toHaveBeenCalled();
  });

  it("update changes the given path and keeps the other parameters", () => {
    currentSearch.value = "search=jan&page=2";
    const { result } = renderHook(() => useListUrlParams("/users"));

    act(() => result.current.update((params) => params.set("page", "3")));

    const url = pushedUrl();
    expect(url.pathname).toBe("/users");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      search: "jan",
      page: "3",
    });
  });

  it("setFilter sets the filter, drops the page and keeps the rest", () => {
    currentSearch.value = "search=jan&page=3";
    const { result } = renderHook(() => useListUrlParams("/users"));

    act(() => result.current.setFilter("status", "suspended"));

    const url = pushedUrl();
    expect(url.pathname).toBe("/users");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      search: "jan",
      status: "suspended",
    });
  });

  it.each([[null], [undefined], [""], ["all"]])(
    "setFilter with %j removes the filter and the page",
    (value) => {
      currentSearch.value = "status=suspended&search=jan&page=3";
      const { result } = renderHook(() => useListUrlParams("/users"));

      act(() => result.current.setFilter("status", value));

      expect(Object.fromEntries(pushedUrl().searchParams)).toEqual({
        search: "jan",
      });
    },
  );

  it("keeps a value with characters that have a meaning in an address", () => {
    const { result } = renderHook(() => useListUrlParams("/users"));

    act(() => result.current.setFilter("search", "a&page=9#%+b"));

    expect(Object.fromEntries(pushedUrl().searchParams)).toEqual({
      search: "a&page=9#%+b",
    });
  });

  it("clear goes to the path without parameters", () => {
    currentSearch.value = "search=jan&status=suspended&page=2";
    const { result } = renderHook(() => useListUrlParams("/users"));

    act(() => result.current.clear());

    expect(stableRouter.push.mock.calls).toEqual([["/users"]]);
  });

  it("clear goes to the given address instead", () => {
    currentSearch.value = "tab=accounts&action=user.removed";
    const { result } = renderHook(() =>
      useListUrlParams("/audit-log", "/audit-log?tab=accounts"),
    );

    act(() => result.current.clear());

    expect(stableRouter.push.mock.calls).toEqual([["/audit-log?tab=accounts"]]);
  });
});

describe("useListUrlParams: the last parameter is removed", () => {
  it.each([
    ["page=2", (list: ListUrlParams) => list.setFilter("status", "all")],
    [
      "status=suspended",
      (list: ListUrlParams) => list.setFilter("status", null),
    ],
    [
      "search=jan",
      (list: ListUrlParams) => list.update((params) => params.delete("search")),
    ],
    ["", (list: ListUrlParams) => list.update(() => {})],
  ])(
    "from %j the address is /users without a question mark",
    (search, remove) => {
      currentSearch.value = search;
      const { result } = renderHook(() => useListUrlParams("/users"));

      act(() => remove(result.current));

      expect(stableRouter.push.mock.calls).toEqual([["/users"]]);
    },
  );
});

describe("useListUrlParams: isPending", () => {
  function State({ label }: { label: string }) {
    const list = useListUrlParams("/users");
    return (
      <>
        <p>{`${label}: ${list.isPending ? "pending" : "ready"}`}</p>
        <button
          onClick={() => list.update((params) => params.set("page", "2"))}
        >
          update
        </button>
        <button onClick={() => list.setFilter("status", "suspended")}>
          setFilter
        </button>
        <button onClick={() => list.clear()}>clear</button>
      </>
    );
  }

  it.each(["update", "setFilter", "clear"])(
    "%s is pending until the next page arrives",
    async (action) => {
      const { Pages, arrive } = slowPages<{ label: string }>(stableRouter);
      render(
        <Pages first={{ label: "old page" }}>
          {({ label }) => <State label={label} />}
        </Pages>,
      );
      expect(screen.getByText("old page: ready")).toBeInTheDocument();

      await act(async () =>
        screen.getByRole("button", { name: action }).click(),
      );
      expect(screen.getByText("old page: pending")).toBeInTheDocument();

      await arrive({ label: "new page" });
      expect(screen.getByText("new page: ready")).toBeInTheDocument();
    },
  );
});

describe("useListUrlParams: two changes in a row", () => {
  type Change = (list: ListUrlParams) => void;
  const searchJan: Change = (list) =>
    list.update((params) => params.set("search", "jan"));
  const onlySuspended: Change = (list) => list.setFilter("status", "suspended");
  const byName: Change = (list) =>
    list.update((params) => params.set("sortBy", "name"));

  function Changes({ clearedHref }: { clearedHref?: string }) {
    const list = useListUrlParams("/users", clearedHref);
    return (
      <>
        <button onClick={() => searchJan(list)}>search</button>
        <button onClick={() => onlySuspended(list)}>suspended</button>
        <button onClick={() => byName(list)}>by name</button>
        <button onClick={() => list.clear()}>clear</button>
        <button
          onClick={() => {
            searchJan(list);
            onlySuspended(list);
          }}
        >
          both
        </button>
      </>
    );
  }

  function open(clearedHref?: string) {
    const { Pages, arrive } = slowPages<{ address: string }>(stableRouter);
    const tree = (address: string) => (
      <Pages first={{ address }}>
        {() => <Changes clearedHref={clearedHref} />}
      </Pages>
    );
    const { rerender } = render(tree(currentSearch.value));
    return {
      arriveAt: (address: string) => {
        currentSearch.value = address;
        return arrive({ address });
      },
      moveTo: (address: string) => {
        currentSearch.value = address;
        rerender(tree(address));
      },
    };
  }

  function click(name: string) {
    return act(async () => screen.getByRole("button", { name }).click());
  }

  function lastAddress(): [string, Record<string, string>] {
    const url = new URL(
      String(stableRouter.push.mock.lastCall?.[0]),
      "http://test",
    );
    return [url.pathname, Object.fromEntries(url.searchParams)];
  }

  it("the second change keeps the first one, which has not arrived yet", async () => {
    currentSearch.value = "pageSize=25&page=3";
    open();

    await click("search");
    await click("suspended");

    expect(stableRouter.push).toHaveBeenCalledTimes(2);
    expect(lastAddress()).toEqual([
      "/users",
      { pageSize: "25", search: "jan", status: "suspended" },
    ]);
  });

  it("two changes made by one click are both kept", async () => {
    open();

    await click("both");

    expect(lastAddress()).toEqual([
      "/users",
      { search: "jan", status: "suspended" },
    ]);
  });

  it("a change after both have arrived starts from the current address", async () => {
    const { arriveAt } = open();
    await click("suspended");
    await click("search");
    await arriveAt("status=suspended&search=jan&pageSize=100");

    await click("search");

    expect(lastAddress()).toEqual([
      "/users",
      { status: "suspended", search: "jan", pageSize: "100" },
    ]);
  });

  it("a change after another address has arrived instead starts from that address", async () => {
    const { arriveAt } = open();
    await click("search");
    await arriveAt("sortBy=name");

    await click("suspended");

    expect(lastAddress()).toEqual([
      "/users",
      { sortBy: "name", status: "suspended" },
    ]);
  });

  it("a change after going back to the first address does not bring the search back", async () => {
    const { arriveAt, moveTo } = open();
    await click("search");
    await arriveAt("search=jan");
    moveTo("");

    await click("suspended");

    expect(lastAddress()).toEqual(["/users", { status: "suspended" }]);
  });

  it.each([
    ["back once", ["search=jan"], { search: "jan", sortBy: "name" }],
    ["back twice", ["search=jan", ""], { sortBy: "name" }],
    [
      "back twice and forward once",
      ["search=jan", "", "search=jan"],
      { search: "jan", sortBy: "name" },
    ],
    [
      "back out of the list and forward to its first address",
      ["search=jan", "", "pageSize=25"],
      { pageSize: "25", sortBy: "name" },
    ],
  ])(
    "going %s after two finished changes: the next one starts from the shown address, not from the last request",
    async (_label, visited, params) => {
      const { arriveAt, moveTo } = open();
      await click("search");
      await arriveAt("search=jan");
      await click("suspended");
      moveTo("search=jan&status=suspended");
      for (const address of visited) {
        moveTo(address);
      }

      await click("by name");

      expect(lastAddress()).toEqual(["/users", params]);
    },
  );

  it("a change after the first one was given up starts from the address that stayed", async () => {
    const { arriveAt } = open();
    await click("search");
    await arriveAt("");

    await click("suspended");

    expect(lastAddress()).toEqual(["/users", { status: "suspended" }]);
  });

  it.each([
    [undefined, { status: "suspended" }],
    ["/users?tab=people", { tab: "people", status: "suspended" }],
  ])(
    "a change right after clear with the address %s keeps the list cleared",
    async (clearedHref, params) => {
      currentSearch.value = "search=jan&sortBy=name";
      open(clearedHref);

      await click("clear");
      await click("suspended");

      expect(lastAddress()).toEqual(["/users", params]);
    },
  );
});
