import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { loadPage, type PageWindow } from "../load-page";

function rowsNamed(prefix: string, length: number): string[] {
  return Array.from({ length }, (_, index) => `${prefix}${index + 1}`);
}

function groupOf(rows: readonly string[]) {
  return {
    count: vi.fn(async () => rows.length),
    find: vi.fn(async ({ skip, take }: PageWindow) => {
      if (skip < 0 || take < 1) {
        throw new Error(`refused window: skip ${skip}, take ${take}`);
      }
      return rows.slice(skip, skip + take);
    }),
  };
}

describe("loadPage with one group", () => {
  it("reads the last, partly filled page", async () => {
    const group = groupOf(rowsNamed("a", 120));

    const result = await loadPage({ page: 3, pageSize: 50, groups: [group] });

    expect(group.find.mock.calls).toEqual([[{ skip: 100, take: 50 }]]);
    expect(result.items).toHaveLength(20);
    expect(result.items[0]).toBe("a101");
    expect(result.items[19]).toBe("a120");
    expect(result).toMatchObject({
      totalItems: 120,
      totalPages: 3,
      currentPage: 3,
      pageSize: 50,
    });
  });

  it("shows the last page when the page is after the end", async () => {
    const group = groupOf(rowsNamed("a", 120));

    const result = await loadPage({ page: 9, pageSize: 50, groups: [group] });

    expect(group.find).toHaveBeenLastCalledWith({ skip: 100, take: 50 });
    expect(result.items).toHaveLength(20);
    expect(result.items[0]).toBe("a101");
    expect(result).toMatchObject({
      totalItems: 120,
      totalPages: 3,
      currentPage: 3,
    });
  });

  it("does not open an empty page after a full last page", async () => {
    const group = groupOf(rowsNamed("a", 100));

    const result = await loadPage({ page: 3, pageSize: 50, groups: [group] });

    expect(result.items).toHaveLength(50);
    expect(result.items[0]).toBe("a51");
    expect(result).toMatchObject({ totalPages: 2, currentPage: 2 });
  });

  it("reads a full last page only once", async () => {
    const group = groupOf(rowsNamed("a", 100));

    const result = await loadPage({ page: 2, pageSize: 50, groups: [group] });

    expect(group.find.mock.calls).toEqual([[{ skip: 50, take: 50 }]]);
    expect(result).toMatchObject({ totalPages: 2, currentPage: 2 });
  });

  it.each([[1], [4]])(
    "without rows gives an empty page 1 for page %i",
    async (page) => {
      const result = await loadPage({
        page,
        pageSize: 50,
        groups: [groupOf([])],
      });

      expect(result).toEqual({
        items: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        pageSize: 50,
      });
    },
  );

  it.each([[1], [9]])(
    "reads an empty list only once for page %i",
    async (page) => {
      const group = groupOf([]);

      const result = await loadPage({ page, pageSize: 50, groups: [group] });

      expect(group.find).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        items: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        pageSize: 50,
      });
    },
  );

  it("starts the count and the read together", async () => {
    const count = Promise.withResolvers<number>();
    const rows = Promise.withResolvers<string[]>();
    const group = {
      count: vi.fn(() => count.promise),
      find: vi.fn(() => rows.promise),
    };

    const loading = loadPage({ page: 1, pageSize: 50, groups: [group] });
    await vi.waitFor(() => {
      expect(group.count).toHaveBeenCalledTimes(1);
      expect(group.find).toHaveBeenCalledTimes(1);
    });
    count.resolve(1);
    rows.resolve(["a1"]);

    await expect(loading).resolves.toMatchObject({
      items: ["a1"],
      totalItems: 1,
    });
  });
});

describe("loadPage with two groups", () => {
  it("does not read the second group when the first fills the page", async () => {
    const first = groupOf(rowsNamed("a", 60));
    const second = groupOf(rowsNamed("b", 5));

    const result = await loadPage({
      page: 1,
      pageSize: 50,
      groups: [first, second],
    });

    expect(first.find.mock.calls).toEqual([[{ skip: 0, take: 50 }]]);
    expect(second.find).not.toHaveBeenCalled();
    expect(result.items).toHaveLength(50);
    expect(result).toMatchObject({
      totalItems: 65,
      totalPages: 2,
      currentPage: 1,
      pageSize: 50,
    });
  });

  it("puts the end of the first group before the second", async () => {
    const first = groupOf(rowsNamed("a", 60));
    const second = groupOf(rowsNamed("b", 5));

    const result = await loadPage({
      page: 2,
      pageSize: 50,
      groups: [first, second],
    });

    expect(first.find.mock.calls).toEqual([[{ skip: 50, take: 10 }]]);
    expect(second.find.mock.calls).toEqual([[{ skip: 0, take: 5 }]]);
    expect(result.items).toEqual([
      "a51",
      "a52",
      "a53",
      "a54",
      "a55",
      "a56",
      "a57",
      "a58",
      "a59",
      "a60",
      "b1",
      "b2",
      "b3",
      "b4",
      "b5",
    ]);
  });

  it("does not read the first group when the page starts after it", async () => {
    const first = groupOf(rowsNamed("a", 100));
    const second = groupOf(rowsNamed("b", 5));

    const result = await loadPage({
      page: 3,
      pageSize: 50,
      groups: [first, second],
    });

    expect(first.find).not.toHaveBeenCalled();
    expect(second.find.mock.calls).toEqual([[{ skip: 0, take: 5 }]]);
    expect(result.items).toEqual(["b1", "b2", "b3", "b4", "b5"]);
    expect(result).toMatchObject({ totalItems: 105, currentPage: 3 });
  });

  it("skips the rows of the second group shown on earlier pages", async () => {
    const first = groupOf(rowsNamed("a", 10));
    const second = groupOf(rowsNamed("b", 100));

    const result = await loadPage({
      page: 2,
      pageSize: 25,
      groups: [first, second],
    });

    expect(first.find).not.toHaveBeenCalled();
    expect(second.find.mock.calls).toEqual([[{ skip: 15, take: 25 }]]);
    expect(result.items).toHaveLength(25);
    expect(result.items[0]).toBe("b16");
    expect(result.items[24]).toBe("b40");
  });

  it("does not read the second group when the first ends exactly with the page", async () => {
    const first = groupOf(rowsNamed("a", 50));
    const second = groupOf(rowsNamed("b", 5));

    const result = await loadPage({
      page: 1,
      pageSize: 50,
      groups: [first, second],
    });

    expect(second.find).not.toHaveBeenCalled();
    expect(result.items).toHaveLength(50);
    expect(result.totalPages).toBe(2);
  });

  it("reads only the second group when the first is empty", async () => {
    const first = groupOf([]);
    const second = groupOf(["b1", "b2"]);

    const result = await loadPage({
      page: 1,
      pageSize: 50,
      groups: [first, second],
    });

    expect(first.find).not.toHaveBeenCalled();
    expect(second.find.mock.calls).toEqual([[{ skip: 0, take: 2 }]]);
    expect(result.items).toEqual(["b1", "b2"]);
  });

  it("shows the last page when the page is after the end", async () => {
    const first = groupOf(rowsNamed("a", 60));
    const second = groupOf(rowsNamed("b", 5));

    const result = await loadPage({
      page: 9,
      pageSize: 50,
      groups: [first, second],
    });

    expect(first.find.mock.calls).toEqual([[{ skip: 50, take: 10 }]]);
    expect(second.find.mock.calls).toEqual([[{ skip: 0, take: 5 }]]);
    expect(result.items).toHaveLength(15);
    expect(result).toMatchObject({ totalPages: 2, currentPage: 2 });
  });

  it("reads nothing when both groups are empty", async () => {
    const first = groupOf([]);
    const second = groupOf([]);

    const result = await loadPage({
      page: 4,
      pageSize: 50,
      groups: [first, second],
    });

    expect(first.find).not.toHaveBeenCalled();
    expect(second.find).not.toHaveBeenCalled();
    expect(result).toEqual({
      items: [],
      totalItems: 0,
      totalPages: 0,
      currentPage: 1,
      pageSize: 50,
    });
  });

  it("starts both counts together and reads no rows before both are known", async () => {
    const firstCount = Promise.withResolvers<number>();
    const secondCount = Promise.withResolvers<number>();
    const first = {
      ...groupOf(["a1"]),
      count: vi.fn(() => firstCount.promise),
    };
    const second = {
      ...groupOf(["b1"]),
      count: vi.fn(() => secondCount.promise),
    };

    const loading = loadPage({
      page: 1,
      pageSize: 50,
      groups: [first, second],
    });
    await vi.waitFor(() => {
      expect(first.count).toHaveBeenCalledTimes(1);
      expect(second.count).toHaveBeenCalledTimes(1);
    });
    firstCount.resolve(1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(first.find).not.toHaveBeenCalled();
    expect(second.find).not.toHaveBeenCalled();
    secondCount.resolve(1);

    await expect(loading).resolves.toMatchObject({ items: ["a1", "b1"] });
  });

  test.prop([
    fc.integer({ min: 0, max: 40 }),
    fc.integer({ min: 0, max: 40 }),
    fc.integer({ min: 1, max: 15 }),
  ])(
    "every row is on exactly one page and in order",
    async (firstCount, secondCount, pageSize) => {
      const firstRows = rowsNamed("a", firstCount);
      const secondRows = rowsNamed("b", secondCount);
      const seen: string[] = [];
      let page = 1;
      let totalPages = 1;
      while (page <= totalPages) {
        const result = await loadPage({
          page,
          pageSize,
          groups: [groupOf(firstRows), groupOf(secondRows)],
        });
        expect(result.items.length).toBeLessThanOrEqual(pageSize);
        seen.push(...result.items);
        totalPages = result.totalPages;
        page += 1;
      }

      expect(seen).toEqual([...firstRows, ...secondRows]);
    },
  );
});

describe("loadPage when the database fails", () => {
  const failure = new Error("connection lost");

  it("passes on a failed count", async () => {
    const group = { ...groupOf(["a1"]), count: () => Promise.reject(failure) };

    await expect(
      loadPage({ page: 1, pageSize: 50, groups: [group] }),
    ).rejects.toBe(failure);
  });

  it("passes on a failed read", async () => {
    const group = { ...groupOf(["a1"]), find: () => Promise.reject(failure) };

    await expect(
      loadPage({ page: 1, pageSize: 50, groups: [group] }),
    ).rejects.toBe(failure);
  });

  it("passes on a failed count of the second group", async () => {
    const second = { ...groupOf(["b1"]), count: () => Promise.reject(failure) };

    await expect(
      loadPage({ page: 1, pageSize: 50, groups: [groupOf(["a1"]), second] }),
    ).rejects.toBe(failure);
  });

  it("passes on a failed read of the second group", async () => {
    const second = { ...groupOf(["b1"]), find: () => Promise.reject(failure) };

    await expect(
      loadPage({ page: 1, pageSize: 50, groups: [groupOf(["a1"]), second] }),
    ).rejects.toBe(failure);
  });
});
