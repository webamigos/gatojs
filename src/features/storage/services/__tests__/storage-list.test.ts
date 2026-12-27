// @vitest-environment node
import { rm } from "node:fs/promises";
import { afterAll, describe, expect, it, vi } from "vitest";

const { storageRoot } = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  return { storageRoot: mkdtempSync(`${tmpdir()}/gato-storage-list-`) };
});

import { createObjectStorage } from "../storage";

const storage = createObjectStorage({
  STORAGE_PROVIDER: "local",
  STORAGE_LOCAL_PATH: storageRoot,
});
const putObject = storage.put.bind(storage);
const listObjects = storage.list.bind(storage);
const listObjectPrefixes = storage.listPrefixes.bind(storage);

const bytes = (text: string) => new TextEncoder().encode(text);

afterAll(async () => {
  await rm(storageRoot, { recursive: true, force: true });
});

describe("storage list delegation", () => {
  it("lists objects from the configured storage", async () => {
    await putObject("orgs/a/1.txt", bytes("1"), "text/plain");
    await putObject("orgs/b/2.txt", bytes("2"), "text/plain");

    const page = await listObjects("orgs/a/");

    expect(page.items.map((item) => item.key)).toEqual(["orgs/a/1.txt"]);
    expect(page.items[0]?.lastModified).toBeInstanceOf(Date);
  });

  it("lists prefixes from the configured storage", async () => {
    await putObject("orgs/a/1.txt", bytes("1"), "text/plain");
    await putObject("orgs/b/2.txt", bytes("2"), "text/plain");

    const page = await listObjectPrefixes("orgs/");

    expect(page.prefixes).toEqual(["orgs/a/", "orgs/b/"]);
  });

  it("passes the cursor through to the storage", async () => {
    await putObject("orgs/a/1.txt", bytes("1"), "text/plain");
    await putObject("orgs/a/2.txt", bytes("2"), "text/plain");

    const page = await listObjects("orgs/a/", {
      cursor: "orgs/a/1.txt",
    });

    expect(page.items.map((item) => item.key)).toEqual(["orgs/a/2.txt"]);
  });
});
