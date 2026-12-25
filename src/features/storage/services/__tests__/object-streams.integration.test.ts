import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StorageEnv } from "../../contracts/storage.types";
import { StorageLengthError, StorageScopeError } from "../storage-errors";
import { createScopedStorage } from "../scoped-storage";
import { createObjectStorage } from "../storage";
import { organizationScope } from "../storage-key";
import {
  bytes,
  closedSource,
  describeObjectStreams,
  openSource,
  outcomeOf,
  readBytes,
  text,
} from "./object-stream-contract";
import { describeIfAbsentWrites } from "./if-absent-contract";

const endpoint = process.env.INTEGRATION_S3_ENDPOINT ?? "http://localhost:9000";
const accessKeyId = process.env.INTEGRATION_S3_ACCESS_KEY_ID ?? "minioadmin";
const secretAccessKey =
  process.env.INTEGRATION_S3_SECRET_ACCESS_KEY ?? "minioadmin";
const bucket = `streams-${crypto.randomUUID()}`;
const s3 = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});
const localRoot = mkdtempSync(join(tmpdir(), "object-streams-"));

const s3Env: StorageEnv = {
  STORAGE_PROVIDER: "s3",
  S3_ENDPOINT: endpoint,
  S3_REGION: "us-east-1",
  S3_ACCESS_KEY_ID: accessKeyId,
  S3_SECRET_ACCESS_KEY: secretAccessKey,
  S3_BUCKET: bucket,
  S3_FORCE_PATH_STYLE: true,
};
const localEnv: StorageEnv = {
  STORAGE_PROVIDER: "local",
  STORAGE_LOCAL_PATH: localRoot,
};

beforeAll(async () => {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
});

afterAll(async () => {
  await rm(localRoot, { recursive: true, force: true });
  for (;;) {
    const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));
    const found = listed.Contents ?? [];
    if (found.length === 0) {
      break;
    }
    await Promise.all(
      found.map((object) =>
        s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: object.Key })),
      ),
    );
  }
  await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
});

describeObjectStreams({
  label: "s3 with a real bucket",
  open: () => createObjectStorage(s3Env),
  storedContentType: "text/plain",
});

// WHY: MinIO answers a conditional write only after the whole body, and keeps
// other writers of the key waiting until then.
describeIfAbsentWrites({
  label: "s3 with a real bucket",
  open: () => createObjectStorage(s3Env),
  refusesBeforeTheEnd: false,
  letsOthersWriteMeanwhile: false,
  raceRounds: 5,
});

describe("S3 storage streams with a real bucket", () => {
  it("leaves no unfinished multipart upload after a failed write", async () => {
    const outcome = await outcomeOf(
      createObjectStorage(s3Env).putStream(
        "orgs/org1/exports/unfinished.txt",
        closedSource(bytes("abcdef"), bytes("g")),
        text(6),
      ),
    );

    expect(outcome).toBeInstanceOf(StorageLengthError);
    const uploads = await s3.send(
      new ListMultipartUploadsCommand({ Bucket: bucket }),
    );
    expect(uploads.Uploads ?? []).toEqual([]);
  });

  it("cancels the open source of a write with an unknown access key", async () => {
    const refused = createObjectStorage({
      ...s3Env,
      S3_ACCESS_KEY_ID: "unknown-access-key",
    });
    const source = openSource();
    source.push("abc");
    source.push("de");

    const outcome = await outcomeOf(
      refused.putStream(
        "orgs/org1/exports/refused.txt",
        source.stream,
        text(1048576),
      ),
    );

    expect(outcome).toHaveProperty("name", "InvalidAccessKeyId");
    expect(source.cancelled).toHaveBeenCalledTimes(1);
  });

  it("rejects both functions for a bucket that does not exist", async () => {
    const broken = createObjectStorage({
      ...s3Env,
      S3_BUCKET: "no-such-bucket-streams",
    });

    expect(
      await outcomeOf(
        broken.putStream("a.txt", closedSource(bytes("abcdef")), text(6)),
      ),
    ).toHaveProperty("name", "NoSuchBucket");
    await expect(broken.getStream("a.txt")).rejects.toHaveProperty(
      "name",
      "NoSuchBucket",
    );
  });
});

describe.each([
  ["local", localEnv],
  ["s3", s3Env],
] as const)("scoped object streams on %s", (_label, env) => {
  it("keeps the stream functions of one organization away from the objects of another", async () => {
    const storage = createScopedStorage(createObjectStorage(env));
    const org1 = organizationScope({ organizationId: "org1" });
    const org2 = organizationScope({ organizationId: "org2" });
    const key = "orgs/org2/exports/a.txt";
    await storage.putObjectStream(
      org2,
      key,
      closedSource(bytes("abc"), bytes("def")),
      text(6),
    );

    await expect(
      storage.putObjectStream(
        org1,
        key,
        closedSource(bytes("hijack")),
        text(6),
      ),
    ).rejects.toBeInstanceOf(StorageScopeError);
    await expect(storage.openObject(org1, key)).rejects.toBeInstanceOf(
      StorageScopeError,
    );
    await expect(storage.objectSize(org1, key)).rejects.toBeInstanceOf(
      StorageScopeError,
    );

    const stored = await storage.openObject(org2, key);
    expect(await readBytes(stored!.body)).toEqual([97, 98, 99, 100, 101, 102]);
    expect(await storage.objectSize(org2, key)).toBe(6);
    expect(
      await storage.openObject(org2, "orgs/org2/exports/missing.txt"),
    ).toBeNull();
    expect(
      await storage.objectSize(org2, "orgs/org2/exports/missing.txt"),
    ).toBeNull();
  });
});
