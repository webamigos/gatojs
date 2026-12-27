// @vitest-environment node
import type { FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import {
  bytes,
  closedSource,
  openSource,
  outcomeOf,
  settledWithinASecond,
  storedText,
  text,
} from "./object-stream-contract";

type FileSystem = typeof import("node:fs/promises");
type Faults = Partial<
  Pick<FileSystem, "link" | "open" | "readdir" | "rm" | "stat" | "writeFile">
>;

const { faults } = vi.hoisted(() => ({ faults: {} as Faults }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<FileSystem>();
  const faulty = {
    ...actual,
    link: (...args: Parameters<FileSystem["link"]>) =>
      (faults.link ?? actual.link)(...args),
    open: (...args: Parameters<FileSystem["open"]>) =>
      (faults.open ?? actual.open)(...args),
    readdir: (...args: Parameters<FileSystem["readdir"]>) =>
      (faults.readdir ?? actual.readdir)(...args),
    rm: (...args: Parameters<FileSystem["rm"]>) =>
      (faults.rm ?? actual.rm)(...args),
    stat: (...args: Parameters<FileSystem["stat"]>) =>
      (faults.stat ?? actual.stat)(...args),
    writeFile: (...args: Parameters<FileSystem["writeFile"]>) =>
      (faults.writeFile ?? actual.writeFile)(...args),
  };
  return { ...faulty, default: faulty };
});

const actual = await vi.importActual<FileSystem>("node:fs/promises");
const { createLocalStorage } = await import("../local-storage");

const KEY = "orgs/org1/exports/a.txt";

let root: string;
let storage: ObjectStorage;

beforeEach(async () => {
  root = await actual.mkdtemp(path.join(tmpdir(), "local-storage-faults-"));
  storage = createLocalStorage(root);
  await storage.put(KEY, bytes("old"), "text/plain");
});

afterEach(async () => {
  delete faults.link;
  delete faults.open;
  delete faults.readdir;
  delete faults.rm;
  delete faults.stat;
  delete faults.writeFile;
  await actual.rm(root, { recursive: true, force: true });
});

function diskError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

async function filesNextToTheObject(): Promise<string[]> {
  return actual.readdir(path.join(root, "orgs/org1/exports"));
}

function firstChunkOf(data: unknown): AsyncIterator<unknown> {
  return (data as AsyncIterable<unknown>)[Symbol.asyncIterator]();
}

describe("local storage when the disk fails in the middle", () => {
  it("reports the full disk when the source fails later, during the cleanup", async () => {
    const diskFull = diskError("ENOSPC");
    const source = openSource();
    source.push("abc");
    faults.writeFile = async (file, data) => {
      await actual.writeFile(file, "abc");
      const chunks = firstChunkOf(data);
      await chunks.next();
      await delay(20);
      await chunks.return?.();
      throw diskFull;
    };
    const removed = vi.fn<() => void>();
    faults.rm = async (...args) => {
      source.fail(new Error("the sender went away"));
      await delay(20);
      await actual.rm(...args);
      removed();
    };

    const outcome = await settledWithinASecond(
      outcomeOf(storage.putStream(KEY, source.stream, text(6))),
    );

    expect(removed).toHaveBeenCalledTimes(1);
    expect(outcome).toBe(diskFull);
    expect(await filesNextToTheObject()).toEqual(["a.txt"]);
  });

  it("reports the source that failed first when the disk fails after it", async () => {
    const senderGone = new Error("the sender went away");
    const source = openSource();
    source.push("abc");
    const diskFailed = vi.fn<() => void>();
    faults.writeFile = async (_file, data) => {
      const chunks = firstChunkOf(data);
      await chunks.next();
      source.fail(senderGone);
      await chunks.next().catch(() => undefined);
      diskFailed();
      throw diskError("EIO");
    };

    const outcome = await settledWithinASecond(
      outcomeOf(storage.putStream(KEY, source.stream, text(6))),
    );

    expect(diskFailed).toHaveBeenCalledTimes(1);
    expect(outcome).toBe(senderGone);
  });

  it("keeps the old object when put fails after a part of the bytes", async () => {
    const diskFull = diskError("ENOSPC");
    let listedDuringPut: string[] = [];
    faults.writeFile = async (file) => {
      await actual.writeFile(file, "ne");
      listedDuringPut = (await storage.list("")).items.map((item) => item.key);
      throw diskFull;
    };

    await expect(storage.put(KEY, bytes("new"), "text/plain")).rejects.toBe(
      diskFull,
    );

    expect(listedDuringPut).toEqual(["orgs/org1/exports/a.txt"]);
    expect(await storedText(storage, KEY)).toBe("old");
    expect(await filesNextToTheObject()).toEqual(["a.txt"]);
  });

  it.each(["EPERM", "ENOTSUP", "EMLINK"])(
    "reports %s of the hard link of a write with ifAbsent, and leaves no file",
    async (code) => {
      const linkFailed = diskError(code);
      const source = closedSource(bytes("abc"));
      faults.link = () => Promise.reject(linkFailed);

      const outcome = await settledWithinASecond(
        outcomeOf(
          storage.putStream("orgs/org1/exports/new.txt", source, {
            ...text(3),
            ifAbsent: true,
          }),
        ),
      );

      expect(outcome).toBe(linkFailed);
      expect(await filesNextToTheObject()).toEqual(["a.txt"]);
    },
  );

  it("closes the file once when its size cannot be read", async () => {
    const readFailed = diskError("EIO");
    const closed = vi.fn<() => void>();
    faults.open = async (...args) => {
      const handle: FileHandle = await actual.open(...args);
      const close = handle.close.bind(handle);
      vi.spyOn(handle, "stat").mockRejectedValue(readFailed);
      handle.close = () => {
        closed();
        return close();
      };
      return handle;
    };

    await expect(storage.getStream(KEY)).rejects.toBe(readFailed);

    expect(closed).toHaveBeenCalledTimes(1);
  });
});

describe("local storage when a listed file changes during the listing", () => {
  function beforeStatOf(
    name: string,
    act: (file: string) => Promise<void>,
  ): void {
    faults.stat = (async (...args: Parameters<FileSystem["stat"]>) => {
      if (String(args[0]).endsWith(name)) {
        await act(String(args[0]));
      }
      return actual.stat(...args);
    }) as FileSystem["stat"];
  }

  it("leaves out a file that disappears and returns the others", async () => {
    await storage.put("orgs/org1/exports/b.txt", bytes("bb"), "text/plain");
    await storage.put("orgs/org1/exports/c.txt", bytes("c"), "text/plain");
    beforeStatOf("exports/b.txt", (file) => actual.rm(file));

    const page = await storage.list("orgs/org1/exports/");

    expect(page.items.map(({ key, size }) => ({ key, size }))).toEqual([
      { key: "orgs/org1/exports/a.txt", size: 3 },
      { key: "orgs/org1/exports/c.txt", size: 1 },
    ]);
    expect(page.cursor).toBeUndefined();
  });

  it("leaves out a file whose directory was replaced by a file", async () => {
    await storage.put("orgs/org1/exports/b/1.txt", bytes("1"), "text/plain");
    beforeStatOf("b/1.txt", async (file) => {
      await actual.rm(path.dirname(file), { recursive: true });
      await actual.writeFile(path.dirname(file), "x");
    });

    const page = await storage.list("orgs/org1/exports/");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/org1/exports/a.txt",
    ]);
  });

  it("returns an empty page when the only file disappears", async () => {
    beforeStatOf("exports/a.txt", (file) => actual.rm(file));

    expect(await storage.list("orgs/org1/exports/")).toEqual({ items: [] });
  });

  it("still leads to the next page when the last file of a page disappears", async () => {
    const directory = path.join(root, "orgs/org1/bulk");
    await actual.mkdir(directory);
    await Promise.all(
      Array.from({ length: 1001 }, (_, index) =>
        actual.writeFile(
          path.join(directory, `${String(index).padStart(4, "0")}.txt`),
          "x",
        ),
      ),
    );
    beforeStatOf("bulk/0999.txt", (file) => actual.rm(file));

    const first = await storage.list("orgs/org1/bulk/");
    const second = await storage.list("orgs/org1/bulk/", {
      cursor: first.cursor,
    });

    expect(first.items).toHaveLength(999);
    expect(first.cursor).toEqual(expect.any(String));
    expect(second.items.map((item) => item.key)).toEqual([
      "orgs/org1/bulk/1000.txt",
    ]);
  });

  it.each(["EACCES", "EIO", "EMFILE"])(
    "reports %s instead of leaving the file out",
    async (code) => {
      const failure = diskError(code);
      beforeStatOf("exports/a.txt", () => Promise.reject(failure));

      await expect(storage.list("orgs/org1/exports/")).rejects.toBe(failure);
    },
  );
});

describe("local storage when a directory changes during the listing", () => {
  function beforeReaddirOf(
    name: string,
    act: (directory: string) => Promise<void>,
  ): void {
    faults.readdir = (async (...args: Parameters<FileSystem["readdir"]>) => {
      if (String(args[0]).endsWith(name)) {
        await act(String(args[0]));
      }
      return actual.readdir(...args);
    }) as unknown as FileSystem["readdir"];
  }

  const removeDirectory = (directory: string) =>
    actual.rm(directory, { recursive: true });

  it("counts a nested directory that disappears as empty and returns the other files", async () => {
    await storage.put("orgs/org1/exports/b/1.txt", bytes("1"), "text/plain");
    await storage.put("orgs/org1/exports/c/2.txt", bytes("2"), "text/plain");
    beforeReaddirOf("exports/b", removeDirectory);

    const page = await storage.list("orgs/org1/exports/");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/org1/exports/a.txt",
      "orgs/org1/exports/c/2.txt",
    ]);
  });

  it("returns an empty page when the listed directory itself disappears", async () => {
    beforeReaddirOf("org1/exports", removeDirectory);

    expect(await storage.list("orgs/org1/exports/")).toEqual({ items: [] });
  });

  it("returns no prefixes when the listed directory disappears", async () => {
    beforeReaddirOf("/orgs", removeDirectory);

    expect(await storage.listPrefixes("orgs/")).toEqual({ prefixes: [] });
  });

  it.each(["EACCES", "EIO", "EMFILE", "ENOTDIR"])(
    "reports %s of a directory instead of counting it as empty",
    async (code) => {
      const failure = diskError(code);
      await storage.put("orgs/org1/exports/b/1.txt", bytes("1"), "text/plain");

      beforeReaddirOf("exports/b", () => Promise.reject(failure));
      await expect(storage.list("orgs/org1/exports/")).rejects.toBe(failure);

      beforeReaddirOf("/orgs", () => Promise.reject(failure));
      await expect(storage.listPrefixes("orgs/")).rejects.toBe(failure);
    },
  );
});
