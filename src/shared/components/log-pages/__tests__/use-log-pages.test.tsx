import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

import coreMessages from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import type { LogPage } from "../merge-log-pages";
import { useLogPages } from "../use-log-pages";

type Page = LogPage<{ id: string }>;

const NEWEST: Page = { items: [{ id: "3" }, { id: "2" }], nextCursor: "2" };

const loadOlder = vi.fn<(cursor: string) => Promise<Page>>();
const onLastPage = vi.fn<(firstAddedId: string | undefined) => void>();

function InEnglish({ children }: { children: ReactNode }) {
  return (
    <TestIntlProvider locale="en" messages={coreMessages}>
      {children}
    </TestIntlProvider>
  );
}

function renderPages(newest: Page) {
  return renderHook((current: Page) => useLogPages(current, loadOlder), {
    initialProps: newest,
    wrapper: InEnglish,
  });
}

beforeEach(() => {
  loadOlder.mockReset();
  onLastPage.mockReset();
  toastError.mockReset();
});

describe("useLogPages", () => {
  it("starts with the newest page and reads nothing", () => {
    const { result } = renderPages(NEWEST);

    expect(result.current).toMatchObject({
      items: [{ id: "3" }, { id: "2" }],
      nextCursor: "2",
      loading: false,
    });
    expect(loadOlder).not.toHaveBeenCalled();
  });

  it("adds a page behind the rows and goes on from its cursor", async () => {
    loadOlder.mockResolvedValue({ items: [{ id: "1" }], nextCursor: "1" });
    const { result } = renderPages(NEWEST);

    await act(() => result.current.loadNext("2", onLastPage));

    expect(loadOlder.mock.calls).toEqual([["2"]]);
    expect(result.current).toMatchObject({
      items: [{ id: "3" }, { id: "2" }, { id: "1" }],
      nextCursor: "1",
      loading: false,
    });
    expect(onLastPage).not.toHaveBeenCalled();
  });

  it("keeps the pages that were loaded before", async () => {
    loadOlder
      .mockResolvedValueOnce({ items: [{ id: "1" }], nextCursor: "1" })
      .mockResolvedValueOnce({ items: [{ id: "0" }], nextCursor: null });
    const { result } = renderPages(NEWEST);

    await act(() => result.current.loadNext("2", onLastPage));
    await act(() => result.current.loadNext("1", onLastPage));

    expect(result.current).toMatchObject({
      items: [{ id: "3" }, { id: "2" }, { id: "1" }, { id: "0" }],
      nextCursor: null,
    });
  });

  it.each([
    ["the first added row", NEWEST, [{ id: "1" }, { id: "0" }], "1"],
    ["the last row when the page is empty", NEWEST, [], "2"],
    ["no row of an empty log", { items: [], nextCursor: "2" }, [], undefined],
  ])("names %s once the last page came", async (_name, newest, items, id) => {
    loadOlder.mockResolvedValue({ items, nextCursor: null });
    const { result } = renderPages(newest);

    await act(() => result.current.loadNext("2", onLastPage));

    expect(onLastPage.mock.calls).toEqual([[id]]);
  });

  it("is loading until the page came", async () => {
    const answer = Promise.withResolvers<Page>();
    loadOlder.mockReturnValue(answer.promise);
    const { result } = renderPages(NEWEST);

    let finished: Promise<void> | undefined;
    act(() => {
      finished = result.current.loadNext("2", onLastPage);
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      answer.resolve({ items: [], nextCursor: null });
      await finished;
    });
    expect(result.current.loading).toBe(false);
  });

  it("that cannot read a page keeps the rows, says so and can try again", async () => {
    loadOlder
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: [{ id: "1" }], nextCursor: null });
    const { result } = renderPages(NEWEST);

    await act(() => result.current.loadNext("2", onLastPage));

    expect(toastError.mock.calls).toEqual([
      ["Connection error. Please try again."],
    ]);
    expect(onLastPage).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      items: [{ id: "3" }, { id: "2" }],
      nextCursor: "2",
      loading: false,
    });

    await act(() => result.current.loadNext("2", onLastPage));

    expect(result.current.items).toEqual([
      { id: "3" },
      { id: "2" },
      { id: "1" },
    ]);
  });

  it("keeps the loaded rows when a refresh brings a new one above", async () => {
    loadOlder.mockResolvedValue({ items: [{ id: "1" }], nextCursor: null });
    const { result, rerender } = renderPages(NEWEST);
    await act(() => result.current.loadNext("2", onLastPage));

    rerender({ items: [{ id: "4" }, { id: "3" }], nextCursor: "3" });

    expect(result.current).toMatchObject({
      items: [{ id: "4" }, { id: "3" }, { id: "2" }, { id: "1" }],
      nextCursor: null,
    });
  });

  it("drops the loaded rows when a refresh shares none with them", async () => {
    loadOlder.mockResolvedValue({ items: [{ id: "1" }], nextCursor: null });
    const { result, rerender } = renderPages(NEWEST);
    await act(() => result.current.loadNext("2", onLastPage));

    rerender({ items: [{ id: "9" }, { id: "8" }], nextCursor: "8" });

    expect(result.current).toMatchObject({
      items: [{ id: "9" }, { id: "8" }],
      nextCursor: "8",
    });
  });
});
