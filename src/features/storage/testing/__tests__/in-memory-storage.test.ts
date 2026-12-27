// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { createInMemoryStorage } from "../in-memory-storage";

const bytes = (text: string) => new TextEncoder().encode(text);

const JAN = new Date("2026-01-01T00:00:00.000Z");
const FEB = new Date("2026-02-01T00:00:00.000Z");
const MAR = new Date("2026-03-01T00:00:00.000Z");
const APR = new Date("2026-04-01T00:00:00.000Z");
const MAY = new Date("2026-05-01T00:00:00.000Z");

function seedFiveUnderX(storage: ReturnType<typeof createInMemoryStorage>) {
  storage.seed("orgs/o1/x/e.txt", MAY);
  storage.seed("orgs/o1/x/b.txt", FEB);
  storage.seed("orgs/o1/x/d.txt", APR);
  storage.seed("orgs/o1/x/a.txt", JAN);
  storage.seed("orgs/o1/x/c.txt", MAR);
  storage.seed("orgs/o1/y/a.txt", JAN);
  storage.seed("orgs/o2/x/a.txt", JAN);
  storage.seed("orgs/o1/xa.txt", JAN);
}

describe("in-memory storage put, get and delete", () => {
  it("returns the stored body and content type after put", async () => {
    const storage = createInMemoryStorage();
    const body = bytes("id,total\n1,10\n");

    await storage.put("orgs/o1/exports/a.csv", body, "text/csv");

    expect(await storage.get("orgs/o1/exports/a.csv")).toEqual({
      body: bytes("id,total\n1,10\n"),
      contentType: "text/csv",
    });
  });

  it("returns null for a key that was never stored", async () => {
    const storage = createInMemoryStorage();

    expect(await storage.get("missing")).toBeNull();
  });

  it("resolves when deleting a key that does not exist", async () => {
    const storage = createInMemoryStorage();

    await expect(storage.delete("missing")).resolves.toBeUndefined();
  });

  it("returns null after the stored key is deleted", async () => {
    const storage = createInMemoryStorage();
    await storage.put("orgs/o1/exports/a.csv", bytes("a"), "text/csv");

    await storage.delete("orgs/o1/exports/a.csv");

    expect(await storage.get("orgs/o1/exports/a.csv")).toBeNull();
    expect(storage.keys()).toEqual([]);
  });

  it("deletes only the given key", async () => {
    const storage = createInMemoryStorage();
    await storage.put("orgs/o1/exports/a.csv", bytes("a"), "text/csv");
    await storage.put("orgs/o1/exports/b.csv", bytes("b"), "text/csv");

    await storage.delete("orgs/o1/exports/a.csv");

    expect(storage.keys()).toEqual(["orgs/o1/exports/b.csv"]);
  });

  it("replaces the body and content type when the same key is put again", async () => {
    const storage = createInMemoryStorage();
    await storage.put("orgs/o1/exports/a.csv", bytes("first"), "text/csv");

    await storage.put("orgs/o1/exports/a.csv", bytes("second"), "text/plain");

    expect(await storage.get("orgs/o1/exports/a.csv")).toEqual({
      body: bytes("second"),
      contentType: "text/plain",
    });
    expect(storage.keys()).toEqual(["orgs/o1/exports/a.csv"]);
  });

  it("keeps the content type of each key separately", async () => {
    const storage = createInMemoryStorage();
    await storage.put("orgs/o1/exports/a.csv", bytes("a"), "text/csv");
    await storage.put("orgs/o1/exports/b.png", bytes("b"), "image/png");

    expect((await storage.get("orgs/o1/exports/a.csv"))?.contentType).toBe(
      "text/csv",
    );
    expect((await storage.get("orgs/o1/exports/b.png"))?.contentType).toBe(
      "image/png",
    );
  });

  it("makes a seeded key readable", async () => {
    const storage = createInMemoryStorage();

    storage.seed("orgs/o1/exports/a.csv", JAN);

    expect(await storage.get("orgs/o1/exports/a.csv")).not.toBeNull();
  });

  it("returns every stored and seeded key in key order", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/o2/b.txt", JAN);
    await storage.put("orgs/o1/c.txt", bytes("c"), "text/plain");
    storage.seed("global/a.txt", JAN);

    expect(storage.keys()).toEqual([
      "global/a.txt",
      "orgs/o1/c.txt",
      "orgs/o2/b.txt",
    ]);
  });

  it("starts empty", () => {
    expect(createInMemoryStorage().keys()).toEqual([]);
  });

  it("does not share objects between two storages", async () => {
    const first = createInMemoryStorage();
    const second = createInMemoryStorage();

    await first.put("orgs/o1/exports/a.csv", bytes("a"), "text/csv");

    expect(await second.get("orgs/o1/exports/a.csv")).toBeNull();
    expect(second.keys()).toEqual([]);
  });
});

describe("in-memory storage list", () => {
  it("returns five seeded keys in pages of 2, 2 and 1 in key order with the seeded dates", async () => {
    const storage = createInMemoryStorage();
    seedFiveUnderX(storage);

    const first = await storage.list("orgs/o1/x/");
    const second = await storage.list("orgs/o1/x/", { cursor: first.cursor });
    const third = await storage.list("orgs/o1/x/", { cursor: second.cursor });

    expect(first.items).toEqual([
      { key: "orgs/o1/x/a.txt", lastModified: JAN, size: 0 },
      { key: "orgs/o1/x/b.txt", lastModified: FEB, size: 0 },
    ]);
    expect(first.cursor).toEqual(expect.any(String));
    expect(second.items).toEqual([
      { key: "orgs/o1/x/c.txt", lastModified: MAR, size: 0 },
      { key: "orgs/o1/x/d.txt", lastModified: APR, size: 0 },
    ]);
    expect(second.cursor).toEqual(expect.any(String));
    expect(third.items).toEqual([
      { key: "orgs/o1/x/e.txt", lastModified: MAY, size: 0 },
    ]);
    expect(third.cursor).toBeUndefined();
  });

  it("uses the page size from the options", async () => {
    const storage = createInMemoryStorage({ pageSize: 3 });
    seedFiveUnderX(storage);

    const first = await storage.list("orgs/o1/x/");
    const second = await storage.list("orgs/o1/x/", { cursor: first.cursor });

    expect(first.items.map((item) => item.key)).toEqual([
      "orgs/o1/x/a.txt",
      "orgs/o1/x/b.txt",
      "orgs/o1/x/c.txt",
    ]);
    expect(second.items.map((item) => item.key)).toEqual([
      "orgs/o1/x/d.txt",
      "orgs/o1/x/e.txt",
    ]);
    expect(second.cursor).toBeUndefined();
  });

  it("returns one page without a cursor when the keys fit in it", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/o1/x/b.txt", FEB);
    storage.seed("orgs/o1/x/a.txt", JAN);

    const page = await storage.list("orgs/o1/x/");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/o1/x/a.txt",
      "orgs/o1/x/b.txt",
    ]);
    expect(page.cursor).toBeUndefined();
  });

  it("returns an empty page without a cursor for a prefix with no keys", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/o1/x/a.txt", JAN);

    const page = await storage.list("orgs/o9/");

    expect(page.items).toEqual([]);
    expect(page.cursor).toBeUndefined();
  });

  it("lists only keys that start with the prefix", async () => {
    const storage = createInMemoryStorage({ pageSize: 10 });
    seedFiveUnderX(storage);

    const page = await storage.list("orgs/o1/y/");

    expect(page.items).toEqual([
      { key: "orgs/o1/y/a.txt", lastModified: JAN, size: 0 },
    ]);
  });

  it("lists a key written with put", async () => {
    const storage = createInMemoryStorage();
    await storage.put("orgs/o1/exports/a.csv", bytes("a"), "text/csv");

    const page = await storage.list("orgs/o1/exports/");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/o1/exports/a.csv",
    ]);
    expect(page.items[0]?.lastModified).toBeInstanceOf(Date);
  });

  test.prop([
    fc.uniqueArray(fc.stringMatching(/^[a-z0-9]{1,6}(\/[a-z0-9]{1,6}){0,2}$/), {
      minLength: 0,
      maxLength: 25,
    }),
    fc.integer({ min: 1, max: 6 }),
  ])(
    "walking every page returns each key under the prefix exactly once, in ascending order",
    async (names, pageSize) => {
      const storage = createInMemoryStorage({ pageSize });
      for (const name of names) {
        storage.seed(`orgs/o1/x/${name}`, JAN);
      }
      storage.seed("orgs/o2/x/outside", JAN);

      const walked: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await storage.list("orgs/o1/x/", { cursor });
        expect(page.items.length).toBeLessThanOrEqual(pageSize);
        walked.push(...page.items.map((item) => item.key));
        cursor = page.cursor;
        pages += 1;
      } while (cursor !== undefined && pages <= names.length + 1);

      expect(cursor).toBeUndefined();
      expect(walked).toHaveLength(names.length);
      expect(new Set(walked)).toEqual(
        new Set(names.map((name) => `orgs/o1/x/${name}`)),
      );
      for (let index = 1; index < walked.length; index += 1) {
        expect(walked[index - 1]! < walked[index]!).toBe(true);
      }
    },
  );
});

describe("in-memory storage deleteStaleWrites", () => {
  it("answers 0 and keeps every object, because it has no temporary files", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/o1/exports/a.csv", JAN);

    expect(
      await storage.deleteStaleWrites(new Date("2030-01-01T00:00:00.000Z")),
    ).toBe(0);
    expect(storage.keys()).toEqual(["orgs/o1/exports/a.csv"]);
  });
});

describe("in-memory storage listPrefixes", () => {
  it("returns the second-level prefixes under orgs/ and ignores a key directly under orgs/", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/o2/exports/b.csv", JAN);
    storage.seed("orgs/o1/exports/a.csv", JAN);
    storage.seed("orgs/o1/editor-image/deep/c.png", JAN);
    storage.seed("orgs/top.txt", JAN);
    storage.seed("global/avatars/u1.png", JAN);

    const page = await storage.listPrefixes("orgs/");

    expect(page.prefixes).toEqual(["orgs/o1/", "orgs/o2/"]);
    expect(page.cursor).toBeUndefined();
  });

  it("returns no prefixes when only a key directly under the prefix exists", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/top.txt", JAN);

    const page = await storage.listPrefixes("orgs/");

    expect(page.prefixes).toEqual([]);
    expect(page.cursor).toBeUndefined();
  });

  it("returns the next level below a nested prefix, not deeper ones", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/o1/exports/2026/a.csv", JAN);
    storage.seed("orgs/o1/editor-image/b.png", JAN);

    const page = await storage.listPrefixes("orgs/o1/");

    expect(page.prefixes).toEqual([
      "orgs/o1/editor-image/",
      "orgs/o1/exports/",
    ]);
  });

  it("pages prefixes with the page size and does not repeat one", async () => {
    const storage = createInMemoryStorage();
    storage.seed("orgs/o3/a.txt", JAN);
    storage.seed("orgs/o1/a.txt", JAN);
    storage.seed("orgs/o2/a.txt", JAN);
    storage.seed("orgs/o2/b.txt", JAN);

    const first = await storage.listPrefixes("orgs/");
    const second = await storage.listPrefixes("orgs/", {
      cursor: first.cursor,
    });

    expect(first.prefixes).toEqual(["orgs/o1/", "orgs/o2/"]);
    expect(first.cursor).toEqual(expect.any(String));
    expect(second.prefixes).toEqual(["orgs/o3/"]);
    expect(second.cursor).toBeUndefined();
  });
});
