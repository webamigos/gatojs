// @vitest-environment node
import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLocalStorage, InvalidStorageKeyError } from "../local-storage";

const bytes = (text: string) => new TextEncoder().encode(text);

const runsAsRoot = process.getuid?.() === 0;

let root: string;
let outside: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "gato-list-root-"));
  outside = await mkdtemp(path.join(tmpdir(), "gato-list-outside-"));
});

afterEach(async () => {
  await chmod(path.join(root, "orgs/a"), 0o755).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe("local storage list", () => {
  it("returns every object under the prefix recursively, sorted by key, without a cursor", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/a/y/2.txt", bytes("2"), "text/plain");
    await storage.put("orgs/a/x/1.txt", bytes("1"), "text/plain");
    await storage.put("orgs/b/3.txt", bytes("3"), "text/plain");

    const page = await storage.list("orgs/a/");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/a/x/1.txt",
      "orgs/a/y/2.txt",
    ]);
    expect(page.items[0]?.lastModified).toBeInstanceOf(Date);
    expect(page.items[1]?.lastModified).toBeInstanceOf(Date);
    expect(page.cursor).toBeUndefined();
  });

  it("sorts by full key rather than by directory walk order", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/a/x/1.txt", bytes("1"), "text/plain");
    await storage.put("orgs/a/x.txt", bytes("2"), "text/plain");
    await storage.put("orgs/a/x-y.txt", bytes("3"), "text/plain");

    const page = await storage.list("orgs/a/");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/a/x-y.txt",
      "orgs/a/x.txt",
      "orgs/a/x/1.txt",
    ]);
  });

  it("returns an empty page for a prefix without a directory", async () => {
    const storage = createLocalStorage(root);

    expect(await storage.list("orgs/missing/")).toEqual({ items: [] });
  });

  it("returns an empty page when the prefix points at a file", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/a/file.txt", bytes("1"), "text/plain");

    expect(await storage.list("orgs/a/file.txt/")).toEqual({ items: [] });
  });

  it("reports the file mtime as lastModified", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/a/old.txt", bytes("1"), "text/plain");
    const moment = new Date("2026-01-01T00:00:00.000Z");
    await utimes(path.join(root, "orgs/a/old.txt"), moment, moment);

    const page = await storage.list("orgs/a/");

    expect(page.items[0]?.lastModified).toEqual(
      new Date("2026-01-01T00:00:00.000Z"),
    );
  });

  it("returns at most 1000 items per page and resumes from the cursor", async () => {
    const storage = createLocalStorage(root);
    const directory = path.join(root, "orgs/a");
    await mkdir(directory, { recursive: true });
    await Promise.all(
      Array.from({ length: 1001 }, (_, index) =>
        writeFile(
          path.join(directory, `${String(index).padStart(4, "0")}.txt`),
          "x",
        ),
      ),
    );

    const first = await storage.list("orgs/a/");

    expect(first.items).toHaveLength(1000);
    expect(first.items[0]?.key).toBe("orgs/a/0000.txt");
    expect(first.items[999]?.key).toBe("orgs/a/0999.txt");
    expect(first.cursor).toBe("orgs/a/0999.txt");

    const second = await storage.list("orgs/a/", { cursor: first.cursor });

    expect(second.items.map((item) => item.key)).toEqual(["orgs/a/1000.txt"]);
    expect(second.cursor).toBeUndefined();
  });

  it("returns only keys greater than the cursor", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/a/x/1.txt", bytes("1"), "text/plain");
    await storage.put("orgs/a/y/2.txt", bytes("2"), "text/plain");
    await storage.put("orgs/a/z/3.txt", bytes("3"), "text/plain");

    const page = await storage.list("orgs/a/", { cursor: "orgs/a/x/1.txt" });

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/a/y/2.txt",
      "orgs/a/z/3.txt",
    ]);
  });

  it.each([
    ["../"],
    [".."],
    ["orgs/../../"],
    ["orgs/..\\..\\"],
    ["/etc/"],
    ["orgs/\0/"],
  ])("rejects the prefix %j with InvalidStorageKeyError", async (prefix) => {
    const storage = createLocalStorage(root);

    await expect(storage.list(prefix)).rejects.toBeInstanceOf(
      InvalidStorageKeyError,
    );
  });

  it("does not list files behind a symlinked directory that points outside the root", async () => {
    const storage = createLocalStorage(root);
    await writeFile(path.join(outside, "secret.txt"), "secret");
    await storage.put("orgs/a/own.txt", bytes("1"), "text/plain");
    await symlink(outside, path.join(root, "orgs/a/link"));

    const page = await storage.list("orgs/a/");

    expect(page.items.map((item) => item.key)).toEqual(["orgs/a/own.txt"]);
  });

  it("does not list through a prefix whose directory is a symlink pointing outside the root", async () => {
    const storage = createLocalStorage(root);
    await writeFile(path.join(outside, "secret.txt"), "secret");
    await mkdir(path.join(root, "orgs"), { recursive: true });
    await symlink(outside, path.join(root, "orgs/escape"));

    const keys = await storage.list("orgs/escape/").then(
      (page) => page.items.map((item) => item.key),
      () => [],
    );

    expect(keys).toEqual([]);
  });
});

describe("local storage list prefix semantics and paging edges", () => {
  it("treats a prefix without a trailing slash as a plain string prefix", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/a/1.txt", bytes("1"), "text/plain");
    await storage.put("orgs/ab/2.txt", bytes("2"), "text/plain");
    await storage.put("orgs/b/3.txt", bytes("3"), "text/plain");

    const page = await storage.list("orgs/a");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/a/1.txt",
      "orgs/ab/2.txt",
    ]);
  });

  it("treats a listPrefixes prefix without a trailing slash as a plain string prefix", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/a/1.txt", bytes("1"), "text/plain");
    await storage.put("orgs/ab/2.txt", bytes("2"), "text/plain");
    await storage.put("orgs/b/3.txt", bytes("3"), "text/plain");

    const page = await storage.listPrefixes("orgs/a");

    expect(page.prefixes).toEqual(["orgs/a/", "orgs/ab/"]);
  });

  it("returns exactly 1000 objects as one page without a cursor property", async () => {
    const storage = createLocalStorage(root);
    const directory = path.join(root, "orgs/a");
    await mkdir(directory, { recursive: true });
    await Promise.all(
      Array.from({ length: 1000 }, (_, index) =>
        writeFile(
          path.join(directory, `${String(index).padStart(4, "0")}.txt`),
          "x",
        ),
      ),
    );

    const page = await storage.list("orgs/a/");

    expect(page.items).toHaveLength(1000);
    expect(page).not.toHaveProperty("cursor");
  });

  it("returns the last page of 1001 objects without a cursor property", async () => {
    const storage = createLocalStorage(root);
    const directory = path.join(root, "orgs/a");
    await mkdir(directory, { recursive: true });
    await Promise.all(
      Array.from({ length: 1001 }, (_, index) =>
        writeFile(
          path.join(directory, `${String(index).padStart(4, "0")}.txt`),
          "x",
        ),
      ),
    );

    const first = await storage.list("orgs/a/");
    const second = await storage.list("orgs/a/", { cursor: first.cursor });

    expect(second.items).toHaveLength(1);
    expect(second).not.toHaveProperty("cursor");
  });

  it("returns exactly 1000 prefixes as one page without a cursor property", async () => {
    const storage = createLocalStorage(root);
    await Promise.all(
      Array.from({ length: 1000 }, (_, index) =>
        mkdir(path.join(root, "orgs", `o${String(index).padStart(4, "0")}`), {
          recursive: true,
        }),
      ),
    );

    const page = await storage.listPrefixes("orgs/");

    expect(page.prefixes).toHaveLength(1000);
    expect(page).not.toHaveProperty("cursor");
  });

  it("returns the last prefix page without a cursor property", async () => {
    const storage = createLocalStorage(root);
    await Promise.all(
      Array.from({ length: 1001 }, (_, index) =>
        mkdir(path.join(root, "orgs", `o${String(index).padStart(4, "0")}`), {
          recursive: true,
        }),
      ),
    );

    const first = await storage.listPrefixes("orgs/");
    const second = await storage.listPrefixes("orgs/", {
      cursor: first.cursor,
    });

    expect(second.prefixes).toEqual(["orgs/o1000/"]);
    expect(second).not.toHaveProperty("cursor");
  });

  it.skipIf(runsAsRoot)(
    "rethrows errors other than a missing directory",
    async () => {
      const storage = createLocalStorage(root);
      await storage.put("orgs/a/sub/1.txt", bytes("1"), "text/plain");
      await chmod(path.join(root, "orgs/a"), 0o000);

      await expect(storage.list("orgs/a/sub/")).rejects.toMatchObject({
        code: "EACCES",
      });
      await expect(storage.listPrefixes("orgs/a/sub/")).rejects.toMatchObject({
        code: "EACCES",
      });
    },
  );
});

describe("local storage listPrefixes", () => {
  it("returns the direct child directories as full prefixes, sorted", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/b/3.txt", bytes("3"), "text/plain");
    await storage.put("orgs/a/x/1.txt", bytes("1"), "text/plain");
    await storage.put("orgs/a/y/2.txt", bytes("2"), "text/plain");

    const page = await storage.listPrefixes("orgs/");

    expect(page).toEqual({ prefixes: ["orgs/a/", "orgs/b/"] });
  });

  it("does not return files that sit directly under the prefix", async () => {
    const storage = createLocalStorage(root);
    await storage.put("orgs/loose.txt", bytes("1"), "text/plain");
    await storage.put("orgs/a/1.txt", bytes("1"), "text/plain");

    const page = await storage.listPrefixes("orgs/");

    expect(page.prefixes).toEqual(["orgs/a/"]);
  });

  it("returns an empty page for a missing directory", async () => {
    const storage = createLocalStorage(root);

    expect(await storage.listPrefixes("orgs/")).toEqual({ prefixes: [] });
  });

  it("returns at most 1000 prefixes per page and resumes from the cursor", async () => {
    const storage = createLocalStorage(root);
    await Promise.all(
      Array.from({ length: 1001 }, async (_, index) => {
        const directory = path.join(
          root,
          "orgs",
          `o${String(index).padStart(4, "0")}`,
        );
        await mkdir(directory, { recursive: true });
        await writeFile(path.join(directory, "f.txt"), "x");
      }),
    );

    const first = await storage.listPrefixes("orgs/");

    expect(first.prefixes).toHaveLength(1000);
    expect(first.prefixes[0]).toBe("orgs/o0000/");
    expect(first.prefixes[999]).toBe("orgs/o0999/");
    expect(first.cursor).toBeDefined();

    const second = await storage.listPrefixes("orgs/", {
      cursor: first.cursor,
    });

    expect(second.prefixes).toEqual(["orgs/o1000/"]);
    expect(second.cursor).toBeUndefined();
  });

  it.each([["../"], ["orgs/../../"], ["/etc/"], ["orgs/\0/"]])(
    "rejects the prefix %j with InvalidStorageKeyError",
    async (prefix) => {
      const storage = createLocalStorage(root);

      await expect(storage.listPrefixes(prefix)).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
    },
  );

  it("does not list directories behind a symlink that points outside the root", async () => {
    const storage = createLocalStorage(root);
    await mkdir(path.join(outside, "hidden"), { recursive: true });
    await writeFile(path.join(outside, "hidden/secret.txt"), "secret");
    await storage.put("orgs/a/1.txt", bytes("1"), "text/plain");
    await symlink(outside, path.join(root, "orgs/escape"));

    const page = await storage.listPrefixes("orgs/");

    expect(page.prefixes).toEqual(["orgs/a/"]);
  });
});
