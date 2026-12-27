import { mkdtempSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createScopedStorage } from "../scoped-storage";
import { createObjectStorage } from "../storage";
import {
  A,
  B,
  describeStoredFilesUnderAPath,
  keysOf,
} from "./stored-files-under-a-path-contract";

const endpoint = process.env.INTEGRATION_S3_ENDPOINT ?? "http://localhost:9000";
const accessKeyId = process.env.INTEGRATION_S3_ACCESS_KEY_ID ?? "minioadmin";
const secretAccessKey =
  process.env.INTEGRATION_S3_SECRET_ACCESS_KEY ?? "minioadmin";
const bucket = `under-a-path-${crypto.randomUUID()}`;
const localRoot = mkdtempSync(path.join(tmpdir(), "under-a-path-"));

const s3 = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});

async function emptyTheBucket(): Promise<void> {
  for (;;) {
    const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));
    const objects = listed.Contents ?? [];
    if (objects.length === 0) {
      return;
    }
    await Promise.all(
      objects.map((object) =>
        s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: object.Key })),
      ),
    );
  }
}

async function openS3() {
  await emptyTheBucket();
  return createObjectStorage({
    STORAGE_PROVIDER: "s3",
    S3_ENDPOINT: endpoint,
    S3_REGION: "us-east-1",
    S3_ACCESS_KEY_ID: accessKeyId,
    S3_SECRET_ACCESS_KEY: secretAccessKey,
    S3_BUCKET: bucket,
    S3_FORCE_PATH_STYLE: true,
  });
}

async function openLocal() {
  await rm(localRoot, { recursive: true, force: true });
  await mkdir(localRoot, { recursive: true });
  return createObjectStorage({
    STORAGE_PROVIDER: "local",
    STORAGE_LOCAL_PATH: localRoot,
  });
}

beforeAll(async () => {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
});

afterAll(async () => {
  await rm(localRoot, { recursive: true, force: true });
  await emptyTheBucket();
  await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
});

describeStoredFilesUnderAPath({
  label: "a real S3 server",
  open: openS3,
  pagesOfFiveFiles: [5],
  keepsFolderMarkers: true,
});

describeStoredFilesUnderAPath({
  label: "a real directory",
  open: openLocal,
  pagesOfFiveFiles: [5],
  keepsFolderMarkers: false,
});

describe("more files under a path than one page of a real S3 server", () => {
  let storage: ReturnType<typeof createScopedStorage>;

  beforeEach(async () => {
    const provider = await openS3();
    storage = createScopedStorage(provider);
    const content = new TextEncoder().encode("x");
    await provider.put("orgs/org1/reports/rec10/d.pdf", content, "text/plain");
    await provider.put("orgs/org2/reports/rec1/z.pdf", content, "text/plain");
    await Promise.all(
      Array.from({ length: 1001 }, (_, index) =>
        provider.put(
          `orgs/org1/reports/rec1/${String(index).padStart(4, "0")}.pdf`,
          content,
          "text/plain",
        ),
      ),
    );
  }, 120_000);

  it("lists the last file on the second page, then deletes both pages and nothing else", async () => {
    const first = await storage.listObjects(A, "reports", { under: "rec1" });
    const second = await storage.listObjects(A, "reports", {
      under: "rec1",
      cursor: first.cursor,
    });

    expect(first.items).toHaveLength(1000);
    expect(keysOf(second.items)).toEqual(["orgs/org1/reports/rec1/1000.pdf"]);
    expect(second.cursor).toBeUndefined();

    expect(await storage.deleteObjectsUnder(A, "reports", "rec1")).toBe(1001);

    const leftOfA = await storage.listObjects(A, "reports");
    const leftOfB = await storage.listObjects(B, "reports");
    expect(keysOf(leftOfA.items)).toEqual(["orgs/org1/reports/rec10/d.pdf"]);
    expect(keysOf(leftOfB.items)).toEqual(["orgs/org2/reports/rec1/z.pdf"]);
  }, 120_000);
});
