// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSend } = vi.hoisted(() => ({ mockSend: vi.fn() }));

vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-s3")>();
  return {
    ...actual,
    S3Client: class {
      send = mockSend;
    },
  };
});

import { createS3Storage } from "../s3-storage";

const storage = createS3Storage({
  STORAGE_PROVIDER: "s3",
  S3_ENDPOINT: "http://localhost:9100",
  S3_REGION: "auto",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_BUCKET: "bucket",
  S3_FORCE_PATH_STYLE: true,
});

function sentInput(): Record<string, unknown> {
  return (mockSend.mock.calls[0]?.[0] as { input: Record<string, unknown> })
    .input;
}

beforeEach(() => {
  mockSend.mockReset();
});

describe("S3 storage list", () => {
  it("requests ListObjectsV2 with the bucket, prefix and a page size of 1000", async () => {
    mockSend.mockResolvedValue({});

    await storage.list("orgs/a/");

    expect(sentInput()).toEqual({
      Bucket: "bucket",
      Prefix: "orgs/a/",
      MaxKeys: 1000,
    });
    expect(sentInput()).not.toHaveProperty("Delimiter");
  });

  it("passes the cursor as the continuation token", async () => {
    mockSend.mockResolvedValue({});

    await storage.list("orgs/a/", { cursor: "token-1" });

    expect(sentInput()).toEqual({
      Bucket: "bucket",
      Prefix: "orgs/a/",
      MaxKeys: 1000,
      ContinuationToken: "token-1",
    });
  });

  it("maps contents to keys, sizes and modification dates", async () => {
    const modified = new Date("2026-01-01T00:00:00.000Z");
    mockSend.mockResolvedValue({
      Contents: [{ Key: "orgs/a/1.txt", LastModified: modified, Size: 3 }],
    });

    const page = await storage.list("orgs/a/");

    expect(page).toStrictEqual({
      items: [{ key: "orgs/a/1.txt", lastModified: modified, size: 3 }],
    });
  });

  it("skips entries without a key", async () => {
    mockSend.mockResolvedValue({
      Contents: [
        { LastModified: new Date("2026-01-01T00:00:00.000Z") },
        { Key: "orgs/a/2.txt", LastModified: new Date(5), Size: 0 },
      ],
    });

    const page = await storage.list("orgs/a/");

    expect(page.items).toEqual([
      { key: "orgs/a/2.txt", lastModified: new Date(5), size: 0 },
    ]);
  });

  it("reports the size 0 when Size is missing", async () => {
    mockSend.mockResolvedValue({
      Contents: [{ Key: "orgs/a/1.txt", LastModified: new Date(5) }],
    });

    const page = await storage.list("orgs/a/");

    expect(page.items).toStrictEqual([
      { key: "orgs/a/1.txt", lastModified: new Date(5), size: 0 },
    ]);
  });

  it("uses the epoch when LastModified is missing", async () => {
    mockSend.mockResolvedValue({ Contents: [{ Key: "orgs/a/1.txt" }] });

    const page = await storage.list("orgs/a/");

    expect(page.items[0]?.lastModified.getTime()).toBe(0);
  });

  it("returns the next continuation token as the cursor", async () => {
    mockSend.mockResolvedValue({
      Contents: [{ Key: "orgs/a/1.txt", LastModified: new Date(5) }],
      NextContinuationToken: "token-2",
    });

    const page = await storage.list("orgs/a/");

    expect(page.cursor).toBe("token-2");
  });

  it("returns no cursor property on the last page", async () => {
    mockSend.mockResolvedValue({
      Contents: [{ Key: "orgs/a/1.txt", LastModified: new Date(5) }],
    });

    const page = await storage.list("orgs/a/");

    expect(page).not.toHaveProperty("cursor");
  });

  it("returns an empty page when there are no contents", async () => {
    mockSend.mockResolvedValue({});

    expect(await storage.list("orgs/missing/")).toStrictEqual({ items: [] });
  });

  it("rejects when S3 fails", async () => {
    mockSend.mockRejectedValue(new Error("boom"));

    await expect(storage.list("orgs/a/")).rejects.toThrow("boom");
  });
});

describe("S3 storage listPrefixes", () => {
  it("requests ListObjectsV2 with the delimiter and a page size of 1000", async () => {
    mockSend.mockResolvedValue({});

    await storage.listPrefixes("orgs/");

    expect(sentInput()).toEqual({
      Bucket: "bucket",
      Prefix: "orgs/",
      Delimiter: "/",
      MaxKeys: 1000,
    });
  });

  it("passes the cursor as the continuation token", async () => {
    mockSend.mockResolvedValue({});

    await storage.listPrefixes("orgs/", { cursor: "token-1" });

    expect(sentInput()).toEqual({
      Bucket: "bucket",
      Prefix: "orgs/",
      Delimiter: "/",
      MaxKeys: 1000,
      ContinuationToken: "token-1",
    });
  });

  it("maps common prefixes and skips entries without a prefix", async () => {
    mockSend.mockResolvedValue({
      CommonPrefixes: [{ Prefix: "orgs/a/" }, {}, { Prefix: "orgs/b/" }],
    });

    const page = await storage.listPrefixes("orgs/");

    expect(page).toStrictEqual({ prefixes: ["orgs/a/", "orgs/b/"] });
  });

  it("returns the next continuation token as the cursor", async () => {
    mockSend.mockResolvedValue({
      CommonPrefixes: [{ Prefix: "orgs/a/" }],
      NextContinuationToken: "token-2",
    });

    const page = await storage.listPrefixes("orgs/");

    expect(page).toStrictEqual({ prefixes: ["orgs/a/"], cursor: "token-2" });
  });

  it("returns an empty page without common prefixes", async () => {
    mockSend.mockResolvedValue({});

    expect(await storage.listPrefixes("orgs/")).toStrictEqual({
      prefixes: [],
    });
  });
});

describe("S3 storage deleteStaleWrites", () => {
  it("answers 0 without a request, because S3 keeps no unfinished object", async () => {
    expect(
      await storage.deleteStaleWrites(new Date("2030-01-01T00:00:00.000Z")),
    ).toBe(0);
    expect(mockSend).not.toHaveBeenCalled();
  });
});
