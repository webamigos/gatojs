import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { setTimeout as delay } from "node:timers/promises";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: () => true,
}));

const endpoint = process.env.INTEGRATION_S3_ENDPOINT ?? "http://localhost:9000";
const accessKeyId = process.env.INTEGRATION_S3_ACCESS_KEY_ID ?? "minioadmin";
const secretAccessKey =
  process.env.INTEGRATION_S3_SECRET_ACCESS_KEY ?? "minioadmin";
const bucket = `links-${crypto.randomUUID()}`;
const s3 = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});
const CSV = { contentType: "text/csv", maxBytes: 1000 };

let api: typeof import("../../api");
let org1: import("../../api").StorageScope;
let key: string;

function send(
  link: { method: string; url: string },
  headers: Record<string, string>,
  body?: string,
): Promise<Response> {
  return fetch(link.url, { method: link.method, headers, body });
}

async function storedText(): Promise<string | null> {
  const stored = await api.getObject(org1, key);
  return stored === null ? null : new TextDecoder().decode(stored.body);
}

beforeAll(async () => {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  vi.stubEnv("STORAGE_PROVIDER", "s3");
  vi.stubEnv("S3_ENDPOINT", endpoint);
  vi.stubEnv("S3_REGION", "us-east-1");
  vi.stubEnv("S3_ACCESS_KEY_ID", accessKeyId);
  vi.stubEnv("S3_SECRET_ACCESS_KEY", secretAccessKey);
  vi.stubEnv("S3_BUCKET", bucket);
  vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
  api = await import("../../api");
  org1 = api.organizationScope({ organizationId: "org1" });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  const listed = await s3.send(new ListObjectsV2Command({ Bucket: bucket }));
  await Promise.all(
    (listed.Contents ?? []).map((object) =>
      s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: object.Key })),
    ),
  );
  await s3.send(new DeleteBucketCommand({ Bucket: bucket }));
});

beforeEach(() => {
  key = `orgs/org1/exports/${crypto.randomUUID()}.csv`;
});

describe("links of the S3 storage with a real bucket", () => {
  it("write one object and read it back, with nothing but the link", async () => {
    const write = await api.createWriteLink(org1, key, CSV);
    const written = await send(write, write.headers, "a,b");
    const read = await api.createReadLink(org1, key);
    const response = await send(read, read.headers);

    expect(written.status).toBe(200);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv");
    expect(await response.text()).toBe("a,b");
    expect(await api.objectSize(org1, key)).toBe(3);
  });

  it("refuse a write with another content type", async () => {
    const write = await api.createWriteLink(org1, key, CSV);

    const response = await send(
      write,
      { ...write.headers, "Content-Type": "text/plain" },
      "a,b",
    );

    expect(response.status).toBe(403);
    expect(await storedText()).toBeNull();
  });

  it.each(["Content-Type", "If-None-Match"])(
    "refuse a write without the signed header %s",
    async (missing) => {
      const write = await api.createWriteLink(org1, key, CSV);
      const headers = Object.fromEntries(
        Object.entries(write.headers).filter(([name]) => name !== missing),
      );

      const response = await fetch(write.url, {
        method: "PUT",
        headers,
        body: new TextEncoder().encode("a,b"),
      });

      expect([400, 403]).toContain(response.status);
      expect(await storedText()).toBeNull();
    },
  );

  it("refuse a second write, and keep the first object", async () => {
    const write = await api.createWriteLink(org1, key, CSV);
    await send(write, write.headers, "first");

    const second = await send(write, write.headers, "second");

    expect(second.status).toBe(412);
    expect(await storedText()).toBe("first");
  });

  it("refuse the other direction", async () => {
    await api.putObject(
      org1,
      key,
      new TextEncoder().encode("first"),
      "text/csv",
    );
    const read = await api.createReadLink(org1, key);
    const write = await api.createWriteLink(org1, key, CSV);

    const written = await send(
      { ...read, method: "PUT" },
      { "Content-Type": "text/csv" },
      "second",
    );
    const answered = await send({ ...write, method: "GET" }, write.headers);

    expect(written.status).toBe(403);
    expect(answered.status).toBe(403);
    expect(await storedText()).toBe("first");
  });

  it("refuse another key", async () => {
    await api.putObject(
      org1,
      key,
      new TextEncoder().encode("first"),
      "text/csv",
    );
    const read = await api.createReadLink(org1, key);

    const response = await fetch(read.url.replace("/org1/", "/org2/"));

    expect(response.status).toBe(403);
  });

  it("stop working after their lifetime", async () => {
    await api.putObject(
      org1,
      key,
      new TextEncoder().encode("first"),
      "text/csv",
    );
    const read = await api.createReadLink(org1, key, { expiresInSeconds: 1 });
    await delay(2500);

    const response = await fetch(read.url);

    expect(response.status).toBe(403);
  });
});
