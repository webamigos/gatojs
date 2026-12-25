// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redactLogEntry } from "@/shared/lib/logger";

vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: () => true,
}));
vi.mock("@/env", () => ({
  env: {
    get APP_URL() {
      return process.env.APP_URL;
    },
    get BETTER_AUTH_SECRET() {
      return process.env.BETTER_AUTH_SECRET;
    },
  },
}));

const KEY = "orgs/org1/exports/a.csv";
const NOW = "2026-12-25T12:00:00.000Z";
const CSV = { contentType: "text/csv", maxBytes: 5 };
const ACCESS_KEY_ID = "test-access-key";
const SESSION_TOKEN = "test-session-".padEnd(40, "x");

let root: string;

async function loadApi(provider: string) {
  vi.resetModules();
  vi.stubEnv("STORAGE_PROVIDER", provider === "s3" ? "s3" : "local");
  const api = await import("../api");
  const testing = await import("../testing");
  if (provider === "memory") {
    testing.useInMemoryStorage();
  }
  return {
    api,
    testing,
    org1: api.organizationScope({ organizationId: "org1" }),
  };
}

function outcomeOf(link: Promise<unknown>): Promise<unknown> {
  return link.then(
    () => "a link",
    (error: unknown) => error,
  );
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "storage-api-links-"));
  vi.stubEnv("STORAGE_LOCAL_PATH", root);
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("APP_URL", "https://app.example.test");
  vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(48));
  vi.stubEnv("S3_ENDPOINT", "http://127.0.0.1:9");
  vi.stubEnv("S3_REGION", "auto");
  vi.stubEnv("S3_ACCESS_KEY_ID", ACCESS_KEY_ID);
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "test-".padEnd(40, "s"));
  vi.stubEnv("S3_SESSION_TOKEN", undefined);
  vi.stubEnv("S3_BUCKET", "bucket");
  vi.stubEnv("S3_FORCE_PATH_STYLE", "true");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe.each(["local", "s3", "memory"])("links on %s", (provider) => {
  it("expire after fifteen minutes without the option", async () => {
    const { api, org1 } = await loadApi(provider);

    const read = await api.createReadLink(org1, KEY);
    const write = await api.createWriteLink(org1, KEY, CSV);

    expect(read).toMatchObject({
      method: "GET",
      url: expect.any(String),
      headers: expect.any(Object),
      expiresAt: "2026-12-25T12:15:00.000Z",
    });
    expect(write).toMatchObject({
      method: "PUT",
      url: expect.any(String),
      headers: expect.any(Object),
      expiresAt: "2026-12-25T12:15:00.000Z",
    });
  });

  it.each([
    [1, "2026-12-25T12:00:01.000Z"],
    [900, "2026-12-25T12:15:00.000Z"],
    [21600, "2026-12-25T18:00:00.000Z"],
  ])("accept a lifetime of %d seconds", async (expiresInSeconds, expiresAt) => {
    const { api, org1 } = await loadApi(provider);

    const read = await api.createReadLink(org1, KEY, { expiresInSeconds });
    const write = await api.createWriteLink(org1, KEY, {
      ...CSV,
      expiresInSeconds,
    });

    expect(read.expiresAt).toBe(expiresAt);
    expect(write.expiresAt).toBe(expiresAt);
  });

  it.each([0, -1, 21601, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuse a lifetime of %d seconds",
    async (expiresInSeconds) => {
      const { api, org1 } = await loadApi(provider);

      const read = await outcomeOf(
        api.createReadLink(org1, KEY, { expiresInSeconds }),
      );
      const write = await outcomeOf(
        api.createWriteLink(org1, KEY, { ...CSV, expiresInSeconds }),
      );

      expect(read).toBeInstanceOf(api.StorageLinkError);
      expect(write).toBeInstanceOf(api.StorageLinkError);
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuse a write of at most %d bytes",
    async (maxBytes) => {
      const { api, org1 } = await loadApi(provider);

      const outcome = await outcomeOf(
        api.createWriteLink(org1, KEY, { ...CSV, maxBytes }),
      );

      expect(outcome).toBeInstanceOf(api.StorageLinkError);
      expect(outcome).toMatchObject({
        name: "StorageLinkError",
        message: "Invalid storage link options",
      });
    },
  );

  it.each([
    "",
    "text",
    "text/",
    "/plain",
    "text/pl ain",
    "text/plain/x",
    "text/plain, text/html",
    "text/plain\r\nx: y",
    "text/plain\n",
    "\ntext/plain",
    "text/plain; charset=utf-8\r\nx: y",
    "text/plain\u0000",
    "text/pla\u0142n",
  ])("refuse the content type %j", async (contentType) => {
    const { api, org1 } = await loadApi(provider);

    const outcome = await outcomeOf(
      api.createWriteLink(org1, KEY, { ...CSV, contentType }),
    );

    expect(outcome).toBeInstanceOf(api.StorageLinkError);
  });

  it.each([
    "text/plain",
    "image/svg+xml",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv; charset=utf-8",
    "text/csv;charset=utf-8;header=present",
  ])("accept the content type %j", async (contentType) => {
    const { api, org1 } = await loadApi(provider);

    const link = await api.createWriteLink(org1, KEY, { ...CSV, contentType });

    expect(link.method).toBe("PUT");
  });

  it.each([
    ["another organization", "orgs/org2/exports/a.csv", "StorageScopeError"],
    [
      "an organization whose id starts the same",
      "orgs/org10/exports/a.csv",
      "StorageScopeError",
    ],
    ["the global scope", "global/avatars/u1.png", "StorageScopeError"],
    [
      "no organization",
      "orgs/org1/../org2/exports/a.csv",
      "InvalidStorageKeyError",
    ],
  ])("are not created for a key of %s", async (_label, key, name) => {
    const { api, org1 } = await loadApi(provider);

    expect(await outcomeOf(api.createReadLink(org1, key))).toHaveProperty(
      "name",
      name,
    );
    expect(await outcomeOf(api.createWriteLink(org1, key, CSV))).toHaveProperty(
      "name",
      name,
    );
  });
});

describe("a link and the scope check", () => {
  it("does not ask the provider for a link to a key of another organization", async () => {
    const { api, testing, org1 } = await loadApi("memory");
    const readLink = vi.fn();
    const writeLink = vi.fn();
    testing.useInMemoryStorage({
      ...testing.createInMemoryStorage(),
      readLink,
      writeLink,
    });

    const read = await outcomeOf(
      api.createReadLink(org1, "orgs/org2/exports/a.csv"),
    );
    const write = await outcomeOf(
      api.createWriteLink(org1, "orgs/org2/exports/a.csv", CSV),
    );

    expect(read).toBeInstanceOf(api.StorageScopeError);
    expect(write).toBeInstanceOf(api.StorageScopeError);
    expect(readLink).not.toHaveBeenCalled();
    expect(writeLink).not.toHaveBeenCalled();
  });

  it("passes on a failure of the provider", async () => {
    const { api, testing, org1 } = await loadApi("memory");
    const failure = new Error("no credentials");
    testing.useInMemoryStorage({
      ...testing.createInMemoryStorage(),
      readLink: () => Promise.reject(failure),
      writeLink: () => Promise.reject(failure),
    });

    expect(await outcomeOf(api.createReadLink(org1, KEY))).toBe(failure);
    expect(await outcomeOf(api.createWriteLink(org1, KEY, CSV))).toBe(failure);
  });
});

describe("links of the in-memory storage", () => {
  it("point to a host that does not exist", async () => {
    const { api, org1 } = await loadApi("memory");

    const read = await api.createReadLink(org1, KEY);
    const write = await api.createWriteLink(org1, KEY, CSV);

    expect(read.url).toMatch(/^https:\/\/storage\.invalid\//);
    expect(write.url).toMatch(/^https:\/\/storage\.invalid\//);
  });
});

describe("links of the local storage", () => {
  it("point to one URL-safe segment under the route of the app", async () => {
    const { api, org1 } = await loadApi("local");

    const read = await api.createReadLink(org1, KEY);
    const write = await api.createWriteLink(org1, KEY, CSV);

    const link =
      /^https:\/\/app\.example\.test\/api\/storage\/links\/[A-Za-z0-9._~-]+$/;
    expect(read.url).toMatch(link);
    expect(write.url).toMatch(link);
    expect(read.url).not.toBe(write.url);
  });

  it("name the content type the write has to send", async () => {
    const { api, org1 } = await loadApi("local");

    const write = await api.createWriteLink(org1, KEY, CSV);

    expect(write.headers).toMatchObject({ "Content-Type": "text/csv" });
  });
});

describe("links of the S3 storage", () => {
  it("name the bucket, the key and the lifetime of a read", async () => {
    const { api, org1 } = await loadApi("s3");

    const { url } = await api.createReadLink(org1, KEY);

    const { origin, pathname, searchParams } = new URL(url);
    expect(origin).toBe("http://127.0.0.1:9");
    expect(pathname).toBe("/bucket/orgs/org1/exports/a.csv");
    expect(searchParams.get("X-Amz-Date")).toBe("20261225T120000Z");
    expect(searchParams.get("X-Amz-Expires")).toBe("900");
    expect(searchParams.get("X-Amz-SignedHeaders")).toBe("host");
    expect(searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("sign the content type and the condition of a write, and carry both headers", async () => {
    const { api, org1 } = await loadApi("s3");

    const { url, headers } = await api.createWriteLink(org1, KEY, {
      ...CSV,
      expiresInSeconds: 60,
    });

    const { pathname, searchParams } = new URL(url);
    expect(pathname).toBe("/bucket/orgs/org1/exports/a.csv");
    expect(searchParams.get("X-Amz-Expires")).toBe("60");
    expect(searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-type;host;if-none-match",
    );
    expect(headers).toEqual({
      "Content-Type": "text/csv",
      "If-None-Match": "*",
    });
  });

  it("ask the caller for no checksum", async () => {
    const { api, org1 } = await loadApi("s3");

    const { url } = await api.createWriteLink(org1, KEY, CSV);

    expect(url).not.toMatch(/checksum/i);
  });

  it("carry the session token of temporary credentials", async () => {
    vi.stubEnv("S3_SESSION_TOKEN", SESSION_TOKEN);
    const { api, org1 } = await loadApi("s3");

    const { url } = await api.createReadLink(org1, KEY);

    expect(new URL(url).searchParams.get("X-Amz-Security-Token")).toBe(
      SESSION_TOKEN,
    );
  });
});

describe("a link in a log line", () => {
  it("loses the token of the local storage", async () => {
    const { api, org1 } = await loadApi("local");
    const link = await api.createWriteLink(org1, KEY, CSV);

    const entry = redactLogEntry(`calling with ${link.url}`, {
      url: link.url,
      call: { link },
    });

    expect(entry.message).toBe(
      "calling with https://app.example.test/api/storage/links/[REDACTED]",
    );
    expect(entry.attributes).toMatchObject({
      url: "https://app.example.test/api/storage/links/[REDACTED]",
      call: {
        link: {
          url: "https://app.example.test/api/storage/links/[REDACTED]",
        },
      },
    });
  });

  it("loses the signature, the credential and the session token of S3", async () => {
    vi.stubEnv("S3_SESSION_TOKEN", SESSION_TOKEN);
    const { api, org1 } = await loadApi("s3");
    const { url } = await api.createReadLink(org1, KEY);
    const signature = new URL(url).searchParams.get("X-Amz-Signature")!;

    const line = JSON.stringify(redactLogEntry(`calling with ${url}`, { url }));

    expect(line).not.toContain(signature);
    expect(line).not.toContain(ACCESS_KEY_ID);
    expect(line).not.toContain(SESSION_TOKEN);
    expect(line).toContain(
      "http://127.0.0.1:9/bucket/orgs/org1/exports/a.csv?",
    );
    expect(line).toContain("X-Amz-Expires=900");
  });
});
