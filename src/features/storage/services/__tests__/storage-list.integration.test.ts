import { afterAll, describe, expect, it } from "vitest";

import { createObjectStorage } from "../storage";
import { project } from "@/shared/config/project";

const storage = createObjectStorage({
  STORAGE_PROVIDER: "s3",
  S3_ENDPOINT: process.env.INTEGRATION_S3_ENDPOINT ?? "http://localhost:9000",
  S3_REGION: "auto",
  S3_ACCESS_KEY_ID: process.env.INTEGRATION_S3_ACCESS_KEY_ID ?? "minioadmin",
  S3_SECRET_ACCESS_KEY:
    process.env.INTEGRATION_S3_SECRET_ACCESS_KEY ?? "minioadmin",
  S3_BUCKET: process.env.INTEGRATION_S3_BUCKET ?? `${project.slug}-uploads`,
  S3_FORCE_PATH_STYLE: true,
});
const putObject = storage.put.bind(storage);
const deleteObject = storage.delete.bind(storage);
const listObjects = storage.list.bind(storage);
const listObjectPrefixes = storage.listPrefixes.bind(storage);

const bytes = (text: string) => new TextEncoder().encode(text);
const writtenKeys: string[] = [];

async function put(key: string): Promise<void> {
  writtenKeys.push(key);
  await putObject(key, bytes("x"), "text/plain");
}

afterAll(async () => {
  await Promise.all(writtenKeys.map((key) => deleteObject(key)));
});

describe("storage S3 list", () => {
  it("lists every object under the prefix recursively, sorted by key, without a cursor", async () => {
    const run = `list-${crypto.randomUUID()}`;
    await put(`${run}/orgs/a/y/2.txt`);
    await put(`${run}/orgs/a/x/1.txt`);
    await put(`${run}/orgs/b/3.txt`);

    const page = await listObjects(`${run}/orgs/a/`);

    expect(page.items.map((item) => item.key)).toEqual([
      `${run}/orgs/a/x/1.txt`,
      `${run}/orgs/a/y/2.txt`,
    ]);
    expect(page.items[0]?.lastModified).toBeInstanceOf(Date);
    expect(Number.isNaN(page.items[0]?.lastModified.getTime())).toBe(false);
    expect(page.cursor).toBeUndefined();
  });

  it("does not match a longer sibling when the prefix ends with a slash", async () => {
    const run = `list-${crypto.randomUUID()}`;
    await put(`${run}/orgs/abc/1.txt`);
    await put(`${run}/orgs/abcd/2.txt`);

    const page = await listObjects(`${run}/orgs/abc/`);

    expect(page.items.map((item) => item.key)).toEqual([
      `${run}/orgs/abc/1.txt`,
    ]);
  });

  it("returns an empty page for a prefix without objects", async () => {
    const page = await listObjects(`list-${crypto.randomUUID()}/orgs/missing/`);

    expect(page).toEqual({ items: [] });
  });

  it("lists the direct child prefixes, sorted", async () => {
    const run = `list-${crypto.randomUUID()}`;
    await put(`${run}/orgs/b/3.txt`);
    await put(`${run}/orgs/a/x/1.txt`);
    await put(`${run}/orgs/a/y/2.txt`);
    await put(`${run}/orgs/loose.txt`);

    const page = await listObjectPrefixes(`${run}/orgs/`);

    expect(page.prefixes).toEqual([`${run}/orgs/a/`, `${run}/orgs/b/`]);
    expect(page.cursor).toBeUndefined();
  });

  it("returns no prefixes for a prefix without objects", async () => {
    const page = await listObjectPrefixes(`list-${crypto.randomUUID()}/orgs/`);

    expect(page.prefixes).toEqual([]);
  });
});
