import { mkdtempSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ObjectStorage, StorageEnv } from "../../contracts/storage.types";
import { StorageScopeError } from "../storage-errors";
import { globalScope, organizationScope } from "../storage-key";
import { createObjectStorage } from "../storage";
import { createScopedStorage } from "../scoped-storage";
import { createWithoutStorageScope } from "../without-storage-scope";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (body: Uint8Array) => new TextDecoder().decode(body);

const O1 = organizationScope({ organizationId: "org1" });
const O2 = organizationScope({ organizationId: "org2" });
const G = globalScope();

const endpoint = process.env.INTEGRATION_S3_ENDPOINT ?? "http://localhost:9000";
const accessKey = process.env.INTEGRATION_S3_ACCESS_KEY_ID ?? "minioadmin";
const secretKey = process.env.INTEGRATION_S3_SECRET_ACCESS_KEY ?? "minioadmin";
const bucket = `scoped-${crypto.randomUUID()}`;
const s3 = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
});

const localRoot = mkdtempSync(join(tmpdir(), "scoped-storage-"));

beforeAll(async () => {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
});

afterAll(async () => {
  await rm(localRoot, { recursive: true, force: true });
  for (;;) {
    const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));
    const objects = listed.Contents ?? [];
    if (objects.length === 0) {
      break;
    }
    await Promise.all(
      objects.map((object) =>
        s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: object.Key })),
      ),
    );
  }
  await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
});

function providerFor(name: "local" | "s3"): ObjectStorage {
  const config: StorageEnv =
    name === "local"
      ? { STORAGE_PROVIDER: "local", STORAGE_LOCAL_PATH: localRoot }
      : {
          STORAGE_PROVIDER: "s3",
          S3_ENDPOINT: endpoint,
          S3_REGION: "us-east-1",
          S3_ACCESS_KEY_ID: accessKey,
          S3_SECRET_ACCESS_KEY: secretKey,
          S3_BUCKET: bucket,
          S3_FORCE_PATH_STYLE: true,
        };
  return createObjectStorage(config);
}

async function wipe(provider: ObjectStorage): Promise<void> {
  await rm(localRoot, { recursive: true, force: true });
  await mkdir(localRoot, { recursive: true });
  let cursor: string | undefined;
  do {
    const page = await provider.list("", { cursor });
    await Promise.all(page.items.map((item) => provider.delete(item.key)));
    cursor = page.cursor;
  } while (cursor);
}

describe.each(["local", "s3"] as const)("scoped storage on %s", (name) => {
  const provider = providerFor(name);
  const storage = createScopedStorage(provider);
  const withoutStorageScope = createWithoutStorageScope(provider);

  beforeEach(async () => {
    await wipe(provider);
  });

  async function seedTwoOrganizations(): Promise<void> {
    await storage.putObject(
      O1,
      "orgs/org1/exports/a.csv",
      bytes("one"),
      "text/csv",
    );
    await storage.putObject(
      O2,
      "orgs/org2/exports/a.csv",
      bytes("two"),
      "text/csv",
    );
  }

  it("reads an own object and refuses another organization's key", async () => {
    await seedTwoOrganizations();

    const own = await storage.getObject(O1, "orgs/org1/exports/a.csv");

    expect(text(own!.body)).toBe("one");
    await expect(
      storage.getObject(O1, "orgs/org2/exports/a.csv"),
    ).rejects.toBeInstanceOf(StorageScopeError);
  });

  it("refuses to overwrite another organization's object", async () => {
    await seedTwoOrganizations();

    await expect(
      storage.putObject(
        O1,
        "orgs/org2/exports/a.csv",
        bytes("hijack"),
        "text/csv",
      ),
    ).rejects.toBeInstanceOf(StorageScopeError);

    expect(
      text((await storage.getObject(O2, "orgs/org2/exports/a.csv"))!.body),
    ).toBe("two");
  });

  it("lists only the scope's own objects", async () => {
    await seedTwoOrganizations();

    const page = await storage.listObjects(O1, "exports");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/org1/exports/a.csv",
    ]);
  });

  it("keeps the object when another organization tries to delete it", async () => {
    await seedTwoOrganizations();

    await expect(
      storage.deleteObject(O2, "orgs/org1/exports/a.csv"),
    ).rejects.toBeInstanceOf(StorageScopeError);

    expect(
      text((await storage.getObject(O1, "orgs/org1/exports/a.csv"))!.body),
    ).toBe("one");
  });

  it("deletes an own object and reads null afterwards", async () => {
    await seedTwoOrganizations();

    await storage.deleteObject(O1, "orgs/org1/exports/a.csv");

    expect(await storage.getObject(O1, "orgs/org1/exports/a.csv")).toBeNull();
    expect(
      text((await storage.getObject(O2, "orgs/org2/exports/a.csv"))!.body),
    ).toBe("two");
  });

  it("does not list a namespace that only shares a name prefix", async () => {
    await storage.putObject(
      O1,
      "orgs/org1/exports/a.csv",
      bytes("a"),
      "text/csv",
    );
    await storage.putObject(
      O1,
      "orgs/org1/exports-old/b.csv",
      bytes("b"),
      "text/csv",
    );

    const page = await storage.listObjects(O1, "exports");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/org1/exports/a.csv",
    ]);
  });

  it("does not list an organization whose id starts with the scope's id", async () => {
    await storage.putObject(
      O1,
      "orgs/org1/exports/a.csv",
      bytes("a"),
      "text/csv",
    );
    await storage.putObject(
      organizationScope({ organizationId: "org10" }),
      "orgs/org10/exports/b.csv",
      bytes("b"),
      "text/csv",
    );

    const page = await storage.listObjects(O1, "exports");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/org1/exports/a.csv",
    ]);
  });

  it("lists the global namespace without organization objects of the same namespace", async () => {
    await storage.putObject(
      G,
      "global/avatars/u1.png",
      bytes("g"),
      "image/png",
    );
    await storage.putObject(
      O1,
      "orgs/org1/avatars/u1.png",
      bytes("o"),
      "image/png",
    );

    const page = await storage.listObjects(G, "avatars");

    expect(page.items.map((item) => item.key)).toEqual([
      "global/avatars/u1.png",
    ]);
  });

  it("refuses a global key from an organization scope and an organization key from the global scope", async () => {
    await storage.putObject(
      G,
      "global/avatars/u1.png",
      bytes("g"),
      "image/png",
    );
    await storage.putObject(
      O1,
      "orgs/org1/exports/a.csv",
      bytes("one"),
      "text/csv",
    );

    await expect(
      storage.getObject(O1, "global/avatars/u1.png"),
    ).rejects.toBeInstanceOf(StorageScopeError);
    await expect(
      storage.deleteObject(G, "orgs/org1/exports/a.csv"),
    ).rejects.toBeInstanceOf(StorageScopeError);
    expect(await storage.getObject(G, "global/avatars/u1.png")).not.toBeNull();
    expect(
      await storage.getObject(O1, "orgs/org1/exports/a.csv"),
    ).not.toBeNull();
  });

  it("follows the cursor of a listing that spans several pages", async () => {
    await Promise.all(
      Array.from({ length: 1005 }, (_, index) =>
        provider.put(
          `orgs/org1/bulk/${String(index).padStart(4, "0")}.txt`,
          bytes("x"),
          "text/plain",
        ),
      ),
    );

    const first = await storage.listObjects(O1, "bulk");
    expect(first.items).toHaveLength(1000);
    expect(first.cursor).toBeDefined();
    const second = await storage.listObjects(O1, "bulk", {
      cursor: first.cursor,
    });

    expect(second.items.map((item) => item.key)).toEqual([
      "orgs/org1/bulk/1000.txt",
      "orgs/org1/bulk/1001.txt",
      "orgs/org1/bulk/1002.txt",
      "orgs/org1/bulk/1003.txt",
      "orgs/org1/bulk/1004.txt",
    ]);
    expect(second.cursor).toBeUndefined();
  }, 120_000);

  it("withoutStorageScope lists the organization prefixes sorted", async () => {
    await seedTwoOrganizations();

    const prefixes = await withoutStorageScope("test", async (raw) => {
      const page = await raw.listPrefixes("orgs/");
      return page.prefixes;
    });

    expect(prefixes).toEqual(["orgs/org1/", "orgs/org2/"]);
  });

  it("withoutStorageScope refuses an empty reason without touching objects", async () => {
    await seedTwoOrganizations();

    await expect(
      withoutStorageScope(" ", (raw) => raw.delete("orgs/org1/exports/a.csv")),
    ).rejects.toThrow("withoutStorageScope needs a reason");

    expect(
      await storage.getObject(O1, "orgs/org1/exports/a.csv"),
    ).not.toBeNull();
  });
});
