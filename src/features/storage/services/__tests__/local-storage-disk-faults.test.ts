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
type Faults = Partial<Pick<FileSystem, "link" | "open" | "rm" | "writeFile">>;

const { faults } = vi.hoisted(() => ({ faults: {} as Faults }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<FileSystem>();
  const faulty = {
    ...actual,
    link: (...args: Parameters<FileSystem["link"]>) =>
      (faults.link ?? actual.link)(...args),
    open: (...args: Parameters<FileSystem["open"]>) =>
      (faults.open ?? actual.open)(...args),
    rm: (...args: Parameters<FileSystem["rm"]>) =>
      (faults.rm ?? actual.rm)(...args),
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
  delete faults.rm;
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
