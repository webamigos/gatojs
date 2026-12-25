// @vitest-environment node
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import { openSource, outcomeOf, text } from "./object-stream-contract";

type FileSystem = typeof import("node:fs/promises");

const { disk } = vi.hoisted(() => ({
  disk: { afterListing: null as null | (() => Promise<void>) },
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<FileSystem>();
  const readdir = async (...args: unknown[]) => {
    const entries = await (
      actual.readdir as unknown as (...all: unknown[]) => Promise<unknown>
    )(...args);
    await disk.afterListing?.();
    return entries;
  };
  return { ...actual, readdir, default: { ...actual, readdir } };
});

const fs = await vi.importActual<FileSystem>("node:fs/promises");
const { createLocalStorage } = await import("../local-storage");

const LIMIT = new Date("2026-12-24T12:00:00.000Z");
const ONE_HOUR_OLDER = new Date("2026-12-24T11:00:00.000Z");
const ONE_HOUR_NEWER = new Date("2026-12-24T13:00:00.000Z");
const STALE = ".gato-write-0b6f2c5e-3d1a-4f7b-9c8d-1e2f3a4b5c6d";
const STALE_TOO = ".gato-write-1b6f2c5e-3d1a-4f7b-9c8d-1e2f3a4b5c6d";
const RUNNING = ".gato-write-2b6f2c5e-3d1a-4f7b-9c8d-1e2f3a4b5c6d";

let root: string;
let outside: string;
let storage: ObjectStorage;

async function place(name: string, modified: Date, base = root) {
  const file = path.join(base, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, "abc");
  await fs.utimes(file, modified, modified);
}

async function filesIn(base: string): Promise<string[]> {
  const entries = await fs.readdir(base, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) =>
      path.relative(base, path.join(entry.parentPath, entry.name)),
    )
    .sort();
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(tmpdir(), "stale-writes-"));
  outside = await fs.mkdtemp(path.join(tmpdir(), "stale-writes-outside-"));
  storage = createLocalStorage(root);
});

afterEach(async () => {
  disk.afterListing = null;
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

describe("local storage deleteStaleWrites", () => {
  it("removes the temporary file of 25 hours, keeps the one of 23 hours and every object, and answers 1", async () => {
    await place(`orgs/o1/exports/${STALE}`, ONE_HOUR_OLDER);
    await place(`orgs/o1/exports/${RUNNING}`, ONE_HOUR_NEWER);
    await place("orgs/o1/exports/a.txt", ONE_HOUR_OLDER);

    expect(await storage.deleteStaleWrites(LIMIT)).toBe(1);
    expect(await filesIn(root)).toEqual([
      `orgs/o1/exports/${RUNNING}`,
      "orgs/o1/exports/a.txt",
    ]);
  });

  it("finds temporary files of every organization and depth", async () => {
    await place(STALE, ONE_HOUR_OLDER);
    await place(`orgs/o1/exports/${STALE}`, ONE_HOUR_OLDER);
    await place(`orgs/o2/scan/${STALE}`, ONE_HOUR_OLDER);
    await place(`orgs/o2/scan/${STALE_TOO}`, ONE_HOUR_OLDER);
    await place(`global/avatars/${STALE}`, ONE_HOUR_OLDER);

    expect(await storage.deleteStaleWrites(LIMIT)).toBe(5);
    expect(await filesIn(root)).toEqual([]);
  });

  it("keeps a temporary file that is exactly as old as the limit", async () => {
    await place(`orgs/o1/exports/${STALE}`, LIMIT);

    expect(await storage.deleteStaleWrites(LIMIT)).toBe(0);
    expect(await filesIn(root)).toEqual([`orgs/o1/exports/${STALE}`]);
  });

  it("keeps old files whose names only look like a temporary file", async () => {
    const names = [
      ".gato-write-",
      ".gato-write-notes.txt",
      `${STALE}.txt`,
      `a${STALE}`,
    ];
    for (const name of names) {
      await place(`orgs/o1/exports/${name}`, ONE_HOUR_OLDER);
    }

    expect(await storage.deleteStaleWrites(LIMIT)).toBe(0);
    expect(await filesIn(root)).toHaveLength(4);
  });

  it("does not follow a link out of the storage directory", async () => {
    await place(STALE, ONE_HOUR_OLDER, outside);
    await fs.mkdir(path.join(root, "orgs"));
    await fs.symlink(outside, path.join(root, "orgs/linked"));

    expect(await storage.deleteStaleWrites(LIMIT)).toBe(0);
    expect(await filesIn(outside)).toEqual([STALE]);
  });

  it("answers 0 when nothing was ever stored", async () => {
    const empty = createLocalStorage(path.join(root, "not-created"));

    expect(await empty.deleteStaleWrites(LIMIT)).toBe(0);
  });

  it("goes on when a write ends between the listing and the removal", async () => {
    await place(`orgs/o1/exports/${STALE}`, ONE_HOUR_OLDER);
    await place(`orgs/o1/exports/${STALE_TOO}`, ONE_HOUR_OLDER);
    disk.afterListing = () =>
      fs.rm(path.join(root, `orgs/o1/exports/${STALE}`), { force: true });

    await storage.deleteStaleWrites(LIMIT);

    expect(await filesIn(root)).toEqual([]);
  });

  it("does not disturb a write that is running", async () => {
    const source = openSource();
    source.push("abc");
    const outcome = outcomeOf(
      storage.putStream("orgs/o1/exports/a.txt", source.stream, text(6)),
    );
    await vi.waitFor(async () => expect(await filesIn(root)).toHaveLength(1));

    const anHourAgo = new Date(Date.now() - 3_600_000);
    expect(await storage.deleteStaleWrites(anHourAgo)).toBe(0);
    source.push("def");
    source.close();

    expect(await outcome).toBe("stored");
    expect(await filesIn(root)).toEqual(["orgs/o1/exports/a.txt"]);
  });
});
