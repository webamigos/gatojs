// @vitest-environment node
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { InvalidStorageKeyError } from "../local-storage";
import { createObjectStorage } from "../storage";

const bytes = (text: string) => new TextEncoder().encode(text);

let dir: string;
let putObject: ReturnType<typeof createObjectStorage>["put"];
let getObject: ReturnType<typeof createObjectStorage>["get"];
let deleteObject: ReturnType<typeof createObjectStorage>["delete"];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "wa-uploads-"));
  const storage = createObjectStorage({
    STORAGE_PROVIDER: "local",
    STORAGE_LOCAL_PATH: dir,
  });
  putObject = storage.put.bind(storage);
  getObject = storage.get.bind(storage);
  deleteObject = storage.delete.bind(storage);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("local storage rooted at STORAGE_LOCAL_PATH", () => {
  it("putObject zapisuje plik w katalogu STORAGE_LOCAL_PATH z env", async () => {
    await putObject("orgs/o1/test/a.txt", bytes("hi"), "text/plain");

    expect(await readFile(join(dir, "orgs/o1/test/a.txt"), "utf8")).toBe("hi");
  });

  it("getObject zwraca bajty zapisane przez putObject", async () => {
    await putObject("orgs/o1/test/a.txt", bytes("hi"), "text/plain");

    const stored = await getObject("orgs/o1/test/a.txt");

    expect(stored).not.toBeNull();
    expect(Array.from(stored!.body)).toEqual([104, 105]);
  });

  it("po deleteObject plik znika z katalogu, a getObject zwraca null", async () => {
    await putObject("orgs/o1/test/a.txt", bytes("hi"), "text/plain");

    await deleteObject("orgs/o1/test/a.txt");

    expect(await getObject("orgs/o1/test/a.txt")).toBeNull();
    await expect(stat(join(dir, "orgs/o1/test/a.txt"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it.each<[string, () => Promise<unknown>]>([
    ["putObject", () => putObject("../poza.txt", bytes("x"), "text/plain")],
    ["getObject", () => getObject("../poza.txt")],
    ["deleteObject", () => deleteObject("../poza.txt")],
  ])(
    "%s odrzuca obietnicę błędem magazynu local dla klucza spoza katalogu, zamiast go połknąć",
    async (_operation, call) => {
      await expect(call()).rejects.toBeInstanceOf(InvalidStorageKeyError);
    },
  );
});
