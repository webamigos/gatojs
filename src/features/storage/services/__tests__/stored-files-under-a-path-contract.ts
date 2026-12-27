import { beforeEach, describe, expect, it } from "vitest";
import type {
  ObjectPage,
  ObjectStorage,
  StoredObjectInfo,
} from "../../contracts/storage.types";
import { createScopedStorage } from "../scoped-storage";
import { InvalidStorageKeyError, StorageScopeError } from "../storage-errors";
import { globalScope, organizationScope } from "../storage-key";

export const A = organizationScope({ organizationId: "org1" });
export const B = organizationScope({ organizationId: "org2" });

const MOST_PAGES_IN_A_TEST = 10;

export const HOSTILE_PATHS = [
  "",
  "/",
  "//",
  ".",
  "..",
  "../rec1",
  "../../org2/reports/rec1",
  "rec1/..",
  "rec1/../rec10",
  "rec1/./b",
  "/rec1",
  "rec1/",
  "rec1//b",
  "rec1\\b",
  "..\\rec1",
  "rec1\0",
  "rec 1",
  " ",
  "rec1*",
  "%2e%2e",
];

export function keysOf(items: StoredObjectInfo[]): string[] {
  return items.map((item) => item.key);
}

export async function everyPage(
  readPage: (cursor: string | undefined) => Promise<ObjectPage>,
): Promise<ObjectPage[]> {
  const pages: ObjectPage[] = [];
  let cursor: string | undefined;
  do {
    const page = await readPage(cursor);
    pages.push(page);
    cursor = page.cursor;
  } while (cursor !== undefined && pages.length < MOST_PAGES_IN_A_TEST);
  return pages;
}

export function describeStoredFilesUnderAPath(options: {
  label: string;
  open: () => ObjectStorage | Promise<ObjectStorage>;
  pagesOfFiveFiles: number[];
  keepsFolderMarkers: boolean;
}): void {
  describe(`stored files under a path on ${options.label}`, () => {
    let provider: ObjectStorage;
    let storage: ReturnType<typeof createScopedStorage>;

    beforeEach(async () => {
      provider = await options.open();
      storage = createScopedStorage(provider);
    });

    async function write(key: string, content: string): Promise<void> {
      await provider.put(
        key,
        new TextEncoder().encode(content),
        "application/pdf",
      );
    }

    async function writeTheExample(): Promise<void> {
      await write("orgs/org1/reports/rec1/a.pdf", "abc");
      await write("orgs/org1/reports/rec1/b/c.pdf", "abcde");
      await write("orgs/org1/reports/rec10/d.pdf", "d");
      await write("orgs/org1/reports/e.pdf", "e");
      await write("orgs/org2/reports/rec1/z.pdf", "z");
    }

    async function writeFiveFilesUnderRec1(): Promise<void> {
      await write("orgs/org1/reports/rec1/1.pdf", "1");
      await write("orgs/org1/reports/rec1/2.pdf", "2");
      await write("orgs/org1/reports/rec1/3.pdf", "3");
      await write("orgs/org1/reports/rec1/b/4.pdf", "4");
      await write("orgs/org1/reports/rec1/b/5.pdf", "5");
      await write("orgs/org1/reports/rec10/d.pdf", "d");
      await write("orgs/org2/reports/rec1/z.pdf", "z");
    }

    async function storedKeys(): Promise<string[]> {
      const pages = await everyPage((cursor) => provider.list("", { cursor }));
      return pages.flatMap((page) => keysOf(page.items));
    }

    const THE_EXAMPLE = [
      "orgs/org1/reports/e.pdf",
      "orgs/org1/reports/rec1/a.pdf",
      "orgs/org1/reports/rec1/b/c.pdf",
      "orgs/org1/reports/rec10/d.pdf",
      "orgs/org2/reports/rec1/z.pdf",
    ];

    it("lists the files under the path with their sizes, at any depth", async () => {
      await writeTheExample();

      const page = await storage.listObjects(A, "reports", { under: "rec1" });

      expect(page.items).toEqual([
        {
          key: "orgs/org1/reports/rec1/a.pdf",
          size: 3,
          lastModified: expect.any(Date),
        },
        {
          key: "orgs/org1/reports/rec1/b/c.pdf",
          size: 5,
          lastModified: expect.any(Date),
        },
      ]);
      expect(page.cursor).toBeUndefined();
    });

    it("reports a file without content with the size 0", async () => {
      await write("orgs/org1/reports/rec1/empty.pdf", "");

      const page = await storage.listObjects(A, "reports", { under: "rec1" });

      expect(page.items.map((item) => item.size)).toEqual([0]);
    });

    it("lists the whole namespace of the organization without a path", async () => {
      await writeTheExample();

      const pages = await everyPage((cursor) =>
        storage.listObjects(A, "reports", { cursor }),
      );

      expect(pages.flatMap((page) => keysOf(page.items))).toEqual([
        "orgs/org1/reports/e.pdf",
        "orgs/org1/reports/rec1/a.pdf",
        "orgs/org1/reports/rec1/b/c.pdf",
        "orgs/org1/reports/rec10/d.pdf",
      ]);
    });

    it.each([
      ["a nested path", "rec1/b", ["orgs/org1/reports/rec1/b/c.pdf"]],
      ["a longer sibling", "rec10", ["orgs/org1/reports/rec10/d.pdf"]],
      ["a path without files", "nothing", []],
      ["the start of a segment", "rec", []],
      ["the name of a file", "rec1/a.pdf", []],
    ])("matches whole segments for %s", async (_label, under, expected) => {
      await writeTheExample();

      const page = await storage.listObjects(A, "reports", { under });

      expect(keysOf(page.items)).toEqual(expected);
      expect(page.cursor).toBeUndefined();
    });

    it("gives another organization only its own files for the same path", async () => {
      await writeTheExample();

      const page = await storage.listObjects(B, "reports", { under: "rec1" });

      expect(keysOf(page.items)).toEqual(["orgs/org2/reports/rec1/z.pdf"]);
    });

    it("keeps the global scope apart from the organizations", async () => {
      await writeTheExample();
      await write("global/reports/rec1/g.pdf", "g");

      const page = await storage.listObjects(globalScope(), "reports", {
        under: "rec1",
      });
      const deleted = await storage.deleteObjectsUnder(
        globalScope(),
        "reports",
        "rec1",
      );

      expect(keysOf(page.items)).toEqual(["global/reports/rec1/g.pdf"]);
      expect(deleted).toBe(1);
      expect(await storedKeys()).toEqual(THE_EXAMPLE);
    });

    it.each(HOSTILE_PATHS)("refuses to list under %j", async (under) => {
      await writeTheExample();

      await expect(
        storage.listObjects(A, "reports", { under }),
      ).rejects.toBeInstanceOf(InvalidStorageKeyError);
    });

    it("follows the cursor through every page of the path", async () => {
      await writeFiveFilesUnderRec1();

      const pages = await everyPage((cursor) =>
        storage.listObjects(A, "reports", { under: "rec1", cursor }),
      );

      expect(pages.map((page) => page.items.length)).toEqual(
        options.pagesOfFiveFiles,
      );
      expect(pages.flatMap((page) => keysOf(page.items))).toEqual([
        "orgs/org1/reports/rec1/1.pdf",
        "orgs/org1/reports/rec1/2.pdf",
        "orgs/org1/reports/rec1/3.pdf",
        "orgs/org1/reports/rec1/b/4.pdf",
        "orgs/org1/reports/rec1/b/5.pdf",
      ]);
      expect(pages.at(-1)?.cursor).toBeUndefined();
    });

    it("deletes the files under the path once and leaves every other file", async () => {
      await writeTheExample();

      expect(await storage.deleteObjectsUnder(A, "reports", "rec1")).toBe(2);
      expect(await storedKeys()).toEqual([
        "orgs/org1/reports/e.pdf",
        "orgs/org1/reports/rec10/d.pdf",
        "orgs/org2/reports/rec1/z.pdf",
      ]);
      expect(await storage.deleteObjectsUnder(A, "reports", "rec1")).toBe(0);
    });

    it.each(["nothing", "rec", "rec1/a.pdf"])(
      "deletes nothing under %j, which holds no files",
      async (path) => {
        await writeTheExample();

        expect(await storage.deleteObjectsUnder(A, "reports", path)).toBe(0);
        expect(await storedKeys()).toEqual(THE_EXAMPLE);
      },
    );

    it("lists and deletes a file with a space in its name, written by another tool", async () => {
      await write("orgs/org1/reports/rec1/my file.pdf", "abc");
      await write("orgs/org1/reports/rec10/my file.pdf", "d");

      const page = await storage.listObjects(A, "reports", { under: "rec1" });

      expect(keysOf(page.items)).toEqual([
        "orgs/org1/reports/rec1/my file.pdf",
      ]);
      expect(await storage.deleteObjectsUnder(A, "reports", "rec1")).toBe(1);
      expect(await storedKeys()).toEqual([
        "orgs/org1/reports/rec10/my file.pdf",
      ]);
    });

    it.runIf(options.keepsFolderMarkers)(
      "lists and deletes a folder marker written by another tool",
      async () => {
        await write("orgs/org1/reports/rec1/", "");
        await write("orgs/org1/reports/rec1/a.pdf", "abc");
        await write("orgs/org1/reports/rec10/", "");

        const page = await storage.listObjects(A, "reports", { under: "rec1" });

        expect(page.items.map(({ key, size }) => ({ key, size }))).toEqual([
          { key: "orgs/org1/reports/rec1/", size: 0 },
          { key: "orgs/org1/reports/rec1/a.pdf", size: 3 },
        ]);
        expect(await storage.deleteObjectsUnder(A, "reports", "rec1")).toBe(2);
        expect(await storedKeys()).toEqual(["orgs/org1/reports/rec10/"]);
      },
    );

    it("deletes the files of every page", async () => {
      await writeFiveFilesUnderRec1();

      expect(await storage.deleteObjectsUnder(A, "reports", "rec1")).toBe(5);
      expect(await storedKeys()).toEqual([
        "orgs/org1/reports/rec10/d.pdf",
        "orgs/org2/reports/rec1/z.pdf",
      ]);
    });

    it.each(HOSTILE_PATHS)(
      "refuses to delete under %j and keeps every file",
      async (path) => {
        await writeTheExample();

        await expect(
          storage.deleteObjectsUnder(A, "reports", path),
        ).rejects.toBeInstanceOf(InvalidStorageKeyError);

        expect(await storedKeys()).toEqual(THE_EXAMPLE);
      },
    );

    it("refuses an organization id that leads into another organization", async () => {
      await writeTheExample();
      const forged = organizationScope({ organizationId: "org1/../org2" });

      await expect(
        storage.listObjects(forged, "reports", { under: "rec1" }),
      ).rejects.toBeInstanceOf(StorageScopeError);
      await expect(
        storage.deleteObjectsUnder(forged, "reports", "rec1"),
      ).rejects.toBeInstanceOf(StorageScopeError);

      expect(await storedKeys()).toEqual(THE_EXAMPLE);
    });

    it("reports a deletion that fails half way, and the next call deletes the rest", async () => {
      await writeFiveFilesUnderRec1();
      const refused = new Error("the storage refused");
      let deletions = 0;
      const failing = createScopedStorage({
        ...provider,
        async delete(key) {
          deletions += 1;
          if (deletions === 3) {
            throw refused;
          }
          await provider.delete(key);
        },
      });

      await expect(
        failing.deleteObjectsUnder(A, "reports", "rec1"),
      ).rejects.toBe(refused);
      const left = await provider.list("orgs/org1/reports/rec1/");
      expect(left.items).not.toEqual([]);

      await storage.deleteObjectsUnder(A, "reports", "rec1");

      expect(await storedKeys()).toEqual([
        "orgs/org1/reports/rec10/d.pdf",
        "orgs/org2/reports/rec1/z.pdf",
      ]);
    });
  });
}
