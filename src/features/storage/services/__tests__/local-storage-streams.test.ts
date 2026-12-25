// @vitest-environment node
import { fstatSync, readdirSync, statSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/shared/lib/logger";
import type { ObjectStorage } from "../../contracts/storage.types";
import { createLocalStorage } from "../local-storage";
import {
  bytes,
  CANCEL_CASES,
  closedSource,
  describeObjectStreams,
  FAILING_WRITES,
  openSource,
  outcomeOf,
  readBytes,
  settledWithinASecond,
  text,
  withUnhandledRejections,
} from "./object-stream-contract";
import { describeIfAbsentWrites } from "./if-absent-contract";

const runsAsRoot = process.getuid?.() === 0;
const LARGE_FILE_BYTES = 1024 * 1024;
const KEY = "orgs/org1/exports/a.txt";

let sandbox: string;
let root: string;
let storage: ObjectStorage;

beforeEach(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), "local-storage-streams-"));
  root = path.join(sandbox, "objects");
  storage = createLocalStorage(root);
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

async function filesInSandbox(): Promise<string[]> {
  const entries = await readdir(sandbox, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) =>
      path.relative(sandbox, path.join(entry.parentPath, entry.name)),
    )
    .sort();
}

function openHandles(): string[] {
  return readdirSync("/dev/fd").flatMap((descriptor) => {
    try {
      const info = fstatSync(Number(descriptor));
      return info.isFile() || info.isDirectory()
        ? [`${info.dev}:${info.ino}`]
        : [];
    } catch {
      return [];
    }
  });
}

function handlesOf(file: string): number {
  const info = statSync(file);
  return openHandles().filter((open) => open === `${info.dev}:${info.ino}`)
    .length;
}

describeObjectStreams({
  label: "local",
  open: () => storage,
  storedContentType: undefined,
});

describeIfAbsentWrites({
  label: "local",
  open: () => storage,
  refusesBeforeTheEnd: true,
  letsOthersWriteMeanwhile: true,
  raceRounds: 40,
});

describe("local storage putStream with ifAbsent on the disk", () => {
  const absent = { ...text(6), ifAbsent: true as const };

  it.each([
    ["while a part of the source is missing", ["abc"]],
    ["before the source has ended", ["abc", "def"]],
  ])(
    "leaves only the first file when the key is taken, %s",
    async (_label, chunks) => {
      await storage.put(KEY, bytes("old"), "text/plain");
      const source = openSource();
      for (const chunk of chunks) {
        source.push(chunk);
      }

      const outcome = await settledWithinASecond(
        outcomeOf(storage.putStream(KEY, source.stream, absent)),
      );

      expect(outcome).toHaveProperty("name", "StorageObjectExistsError");
      expect(await readFile(path.join(root, KEY), "utf8")).toBe("old");
      expect(await filesInSandbox()).toEqual([
        "objects/orgs/org1/exports/a.txt",
      ]);
    },
  );

  it("leaves one file after two writes that start together", async () => {
    await Promise.all([
      outcomeOf(storage.putStream(KEY, closedSource(bytes("abcdef")), absent)),
      outcomeOf(storage.putStream(KEY, closedSource(bytes("ghijkl")), absent)),
    ]);

    expect(await filesInSandbox()).toEqual(["objects/orgs/org1/exports/a.txt"]);
  });

  it("does not call a disk error a taken key", async () => {
    await storage.put("a.txt", bytes("a"), "text/plain");

    const outcome = await outcomeOf(
      storage.putStream("a.txt/b", closedSource(bytes("abcdef")), absent),
    );

    expect(outcome).toMatchObject({
      name: "Error",
      code: expect.stringMatching(/^(EEXIST|ENOTDIR)$/),
    });
  });
});

describe("local storage putStream on the disk", () => {
  it("writes the object to the path of its key, and creates the storage directory", async () => {
    await storage.putStream(KEY, closedSource(bytes("abcdef")), text(6));

    expect(await readFile(path.join(root, KEY), "utf8")).toBe("abcdef");
    expect(await filesInSandbox()).toEqual(["objects/orgs/org1/exports/a.txt"]);
  });

  it.each(FAILING_WRITES)(
    "leaves no file and no open handle when %s",
    async (_label, failing) => {
      const { stream, error } = failing();
      const openBefore = openHandles();

      const outcome = await outcomeOf(storage.putStream(KEY, stream, text(6)));

      expect(outcome).toEqual(error);
      expect(await filesInSandbox()).toEqual([]);
      expect(
        openHandles().filter((file) => !openBefore.includes(file)),
      ).toEqual([]);
    },
  );

  it.each(FAILING_WRITES)(
    "leaves only the old file when %s",
    async (_label, failing) => {
      await storage.put(KEY, bytes("old"), "text/plain");
      const { stream, error } = failing();

      const outcome = await outcomeOf(storage.putStream(KEY, stream, text(6)));

      expect(outcome).toEqual(error);
      expect(await readFile(path.join(root, KEY), "utf8")).toBe("old");
      expect(await filesInSandbox()).toEqual([
        "objects/orgs/org1/exports/a.txt",
      ]);
    },
  );

  it("does not touch the old file while the write is running", async () => {
    await storage.put(KEY, bytes("old"), "text/plain");
    const source = openSource();
    source.push("abc");
    const outcome = outcomeOf(storage.putStream(KEY, source.stream, text(6)));
    await delay(100);

    expect(await readFile(path.join(root, KEY), "utf8")).toBe("old");

    source.push("def");
    source.close();
    expect(await outcome).toBe("stored");
    expect(await readFile(path.join(root, KEY), "utf8")).toBe("abcdef");
  });

  it.each(["", "o", "orgs/", "orgs/org1/exports/", "orgs/org1/exports/a"])(
    "hides a running write from a listing of the prefix %j",
    async (prefix) => {
      const source = openSource();
      source.push("abc");
      const outcome = outcomeOf(storage.putStream(KEY, source.stream, text(6)));
      await delay(100);

      const during = await storage.list(prefix);
      source.push("def");
      source.close();

      expect(await outcome).toBe("stored");
      expect(during).toEqual({ items: [] });
      expect(
        (await storage.list(prefix)).items.map((item) => item.key),
      ).toEqual(["orgs/org1/exports/a.txt"]);
    },
  );

  it("shows no directory of temporary files among the prefixes", async () => {
    const source = openSource();
    source.push("abc");
    const outcome = outcomeOf(storage.putStream(KEY, source.stream, text(6)));
    await delay(100);

    const during = await storage.listPrefixes("");
    source.push("def");
    source.close();
    await outcome;
    const after = await storage.listPrefixes("");

    expect(during.prefixes.filter((prefix) => prefix !== "orgs/")).toEqual([]);
    expect(after).toEqual({ prefixes: ["orgs/"] });
  });

  it("rejects a key that names a directory, and leaves no temporary file", async () => {
    await storage.put("orgs/org1/exports/a.txt", bytes("a"), "text/plain");

    const outcome = await outcomeOf(
      storage.putStream(
        "orgs/org1/exports",
        closedSource(bytes("abcdef")),
        text(6),
      ),
    );

    expect(outcome).toMatchObject({ code: expect.any(String) });
    expect(await filesInSandbox()).toEqual(["objects/orgs/org1/exports/a.txt"]);
    expect(await readFile(path.join(root, KEY), "utf8")).toBe("a");
  });

  it("rejects a key that goes through a stored file, and keeps that file", async () => {
    await storage.put("a.txt", bytes("a"), "text/plain");

    const outcome = await outcomeOf(
      storage.putStream("a.txt/b", closedSource(bytes("abcdef")), text(6)),
    );

    expect(outcome).toMatchObject({
      code: expect.stringMatching(/^(EEXIST|ENOTDIR)$/),
    });
    expect(await filesInSandbox()).toEqual(["objects/a.txt"]);
    expect(await readFile(path.join(root, "a.txt"), "utf8")).toBe("a");
  });

  it.each(["../escape.txt", "a/../b.txt", "/etc/escape.txt", ""])(
    "rejects the key %j without a write",
    async (key) => {
      const outcome = await outcomeOf(
        storage.putStream(key, closedSource(bytes("abcdef")), text(6)),
      );

      expect(outcome).toHaveProperty("name", "InvalidStorageKeyError");
      expect(await filesInSandbox()).toEqual([]);
    },
  );
});

describe.each(CANCEL_CASES)(
  "a refused local putStream with %s",
  (_label, cancelFailure) => {
    it.each(["../escape.txt", "a/../b.txt", ""])(
      "cancels the source unread for the invalid key %j",
      async (key) => {
        const source = openSource(cancelFailure);

        const { result, unhandled } = await withUnhandledRejections(() =>
          outcomeOf(storage.putStream(key, source.stream, text(6))),
        );

        expect(result).toHaveProperty("name", "InvalidStorageKeyError");
        expect(source.pulled).not.toHaveBeenCalled();
        expect(source.cancelled).toHaveBeenCalledTimes(1);
        expect(unhandled).toEqual([]);
        expect(await filesInSandbox()).toEqual([]);
      },
    );

    it("cancels the source and passes on the disk error when a file is where a directory is needed", async () => {
      await storage.put("a.txt", bytes("a"), "text/plain");
      const source = openSource(cancelFailure);
      source.push("abc");

      const { result, unhandled } = await withUnhandledRejections(() =>
        outcomeOf(storage.putStream("a.txt/b", source.stream, text(6))),
      );

      expect(result).toMatchObject({
        code: expect.stringMatching(/^(EEXIST|ENOTDIR)$/),
      });
      expect(source.cancelled).toHaveBeenCalledTimes(1);
      expect(unhandled).toEqual([]);
      expect(await filesInSandbox()).toEqual(["objects/a.txt"]);
    });

    it.skipIf(runsAsRoot)(
      "cancels the source and passes on the disk error when the directory is read-only",
      async () => {
        await mkdir(root);
        await chmod(root, 0o500);
        const source = openSource(cancelFailure);
        source.push("abc");

        const { result, unhandled } = await withUnhandledRejections(() =>
          outcomeOf(storage.putStream("a.txt", source.stream, text(6))),
        );
        await chmod(root, 0o700);

        expect(result).toMatchObject({ code: "EACCES" });
        expect(source.cancelled).toHaveBeenCalledTimes(1);
        expect(unhandled).toEqual([]);
        expect(await filesInSandbox()).toEqual([]);
      },
    );
  },
);

describe("local storage temporary files", () => {
  const TEMPORARY = ".gato-write-0b7e2c4d-1a2b-4c3d-8e9f-0123456789ab";

  it("leaves no temporary file when the signal stops a write", async () => {
    const abort = new AbortController();
    const reason = new Error("the upload was stopped");
    const source = openSource();
    source.push("abc");
    const outcome = outcomeOf(
      storage.putStream(KEY, source.stream, {
        ...text(6),
        signal: abort.signal,
      }),
    );
    await delay(50);
    abort.abort(reason);

    expect(await settledWithinASecond(outcome)).toBe(reason);
    expect(await filesInSandbox()).toEqual([]);
  });

  it("leaves no temporary file when a chunk is a string", async () => {
    const source = openSource();
    source.push("abc");
    source.pushRaw("def");

    const outcome = await settledWithinASecond(
      outcomeOf(storage.putStream(KEY, source.stream, text(6))),
    );

    expect(outcome).toBeInstanceOf(TypeError);
    expect(await filesInSandbox()).toEqual([]);
  });

  it("lists every name that is not a whole temporary name", async () => {
    await storage.put(`d/${TEMPORARY}.txt`, bytes("a"), "text/plain");
    await storage.put(`d/report${TEMPORARY}`, bytes("b"), "text/plain");
    await writeFile(path.join(root, "d", TEMPORARY), "hidden");

    expect((await storage.list("d/")).items.map((item) => item.key)).toEqual([
      "d/.gato-write-0b7e2c4d-1a2b-4c3d-8e9f-0123456789ab.txt",
      "d/report.gato-write-0b7e2c4d-1a2b-4c3d-8e9f-0123456789ab",
    ]);
  });

  it("lets a reader finish the old object while put replaces it", async () => {
    await storage.put(KEY, new Uint8Array(524288).fill(111), "text/plain");
    const stored = await storage.getStream(KEY);
    const reader = stored!.body.getReader();
    const first = await reader.read();

    await storage.put(KEY, bytes("new"), "text/plain");
    reader.releaseLock();
    const rest = await readBytes(stored!.body);

    expect(first.value!.byteLength + rest.length).toBe(524288);
    expect(rest.every((byte) => byte === 111)).toBe(true);
    expect(await readFile(path.join(root, KEY), "utf8")).toBe("new");
  });

  it("leaves no temporary file when put cannot replace a directory", async () => {
    await storage.put(KEY, bytes("a"), "text/plain");

    await expect(
      storage.put("orgs/org1/exports", bytes("b"), "text/plain"),
    ).rejects.toMatchObject({ code: "EISDIR" });

    expect(await filesInSandbox()).toEqual(["objects/orgs/org1/exports/a.txt"]);
  });

  describe.skipIf(runsAsRoot)("in a directory that became read-only", () => {
    const directory = () => path.join(root, "locked");

    beforeEach(async () => {
      await mkdir(directory(), { recursive: true });
      vi.spyOn(logger, "error").mockImplementation(() => undefined);
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await chmod(directory(), 0o700);
    });

    it("logs a temporary file it cannot remove, and passes on the error of the write", async () => {
      const source = openSource();
      const failure = new Error("the sender went away");
      source.push("abc");
      const outcome = outcomeOf(
        storage.putStream("locked/a.txt", source.stream, text(6)),
      );
      await delay(100);
      const names = await readdir(directory());
      await chmod(directory(), 0o500);
      source.fail(failure);

      expect(await settledWithinASecond(outcome)).toBe(failure);
      expect(names).toHaveLength(1);
      expect(vi.mocked(logger.error).mock.calls).toEqual([
        [
          "[STORAGE] Failed to remove a temporary file",
          {
            path: path.join(directory(), names[0]!),
            err: expect.objectContaining({ code: "EACCES" }),
          },
        ],
      ]);
    });

    it("logs nothing when no temporary file was created", async () => {
      await chmod(directory(), 0o500);

      const outcome = await outcomeOf(
        storage.putStream(
          "locked/a.txt",
          closedSource(bytes("abcdef")),
          text(6),
        ),
      );

      expect(outcome).toMatchObject({ code: "EACCES" });
      expect(logger.error).not.toHaveBeenCalled();
    });
  });
});

describe("local storage getStream on the disk", () => {
  const file = () => path.join(root, "large.bin");

  beforeEach(async () => {
    await mkdir(root, { recursive: true });
  });

  it("closes the file when the reader cancels in the middle", async () => {
    await writeFile(file(), new Uint8Array(LARGE_FILE_BYTES));
    const stored = await storage.getStream("large.bin");
    const reader = stored!.body.getReader();
    const first = await reader.read();

    expect(first.value!.byteLength).toBeLessThan(1048576);
    expect(handlesOf(file())).toBe(1);

    await reader.cancel();

    await vi.waitFor(() => expect(handlesOf(file())).toBe(0));
  });

  it("closes the file when the stream is cancelled before the first read", async () => {
    await writeFile(file(), new Uint8Array(LARGE_FILE_BYTES));
    const stored = await storage.getStream("large.bin");

    await stored!.body.cancel();

    await vi.waitFor(() => expect(handlesOf(file())).toBe(0));
  });

  it("closes the file after the last byte", async () => {
    await writeFile(file(), "abcdef");
    const stored = await storage.getStream("large.bin");

    expect(await readBytes(stored!.body)).toEqual([97, 98, 99, 100, 101, 102]);

    await vi.waitFor(() => expect(handlesOf(file())).toBe(0));
  });

  it("returns null for a directory and for a key that goes through a file", async () => {
    await storage.put("orgs/a.txt", bytes("a"), "text/plain");
    const openBefore = openHandles();

    expect(await storage.getStream("orgs")).toBeNull();
    expect(await storage.getStream("orgs/a.txt/b")).toBeNull();
    expect(openHandles().filter((open) => !openBefore.includes(open))).toEqual(
      [],
    );
  });

  it("rejects before it returns a stream when the file system fails", async () => {
    await symlink("loop.txt", path.join(root, "loop.txt"));

    await expect(storage.getStream("loop.txt")).rejects.toMatchObject({
      code: "ELOOP",
    });
  });

  it.skipIf(runsAsRoot)(
    "rejects instead of returning null for a file it may not read",
    async () => {
      await writeFile(file(), "x");
      await chmod(file(), 0o000);

      await expect(storage.getStream("large.bin")).rejects.toMatchObject({
        code: "EACCES",
      });
    },
  );

  it("rejects a key outside the storage directory", async () => {
    await writeFile(path.join(sandbox, "next-door.txt"), "secret");

    await expect(storage.getStream("../next-door.txt")).rejects.toHaveProperty(
      "name",
      "InvalidStorageKeyError",
    );
  });
});
