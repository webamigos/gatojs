// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredObjectStream, StreamWriteOptions } from "../api";
import {
  bytes,
  closedSource,
  openSource,
  outcomeOf,
  readBytes,
  settledWithinASecond,
} from "../services/__tests__/object-stream-contract";

vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: () => true,
}));
vi.mock("@/env", () => ({ env: {} }));

const KEY = "orgs/org1/exports/a.csv";
const SIX_BYTES: StreamWriteOptions = {
  contentType: "text/csv",
  contentLength: 6,
};

let root: string;

async function loadApi() {
  vi.resetModules();
  const api = await import("../api");
  return {
    api,
    org1: api.organizationScope({ organizationId: "org1" }),
    org2: api.organizationScope({ organizationId: "org2" }),
  };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "storage-api-streams-"));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", root);
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe("api stream functions over the configured provider", () => {
  it("round-trips six bytes that arrive in three chunks", async () => {
    const { api, org1 } = await loadApi();

    await expect(
      api.putObjectStream(
        org1,
        KEY,
        closedSource(bytes("ab"), bytes("cd"), bytes("ef")),
        SIX_BYTES,
      ),
    ).resolves.toBeUndefined();
    const stored: StoredObjectStream | null = await api.openObject(org1, KEY);

    expect(stored!.contentType).toBeUndefined();
    expect(stored!.contentLength).toBe(6);
    expect(await readBytes(stored!.body)).toEqual([97, 98, 99, 100, 101, 102]);
    expect(await api.objectSize(org1, KEY)).toBe(6);
  });

  it("does not let another organization write, open or measure the object", async () => {
    const { api, org1, org2 } = await loadApi();
    await api.putObjectStream(
      org1,
      KEY,
      closedSource(bytes("abcdef")),
      SIX_BYTES,
    );

    await expect(
      api.putObjectStream(org2, KEY, closedSource(bytes("hijack")), SIX_BYTES),
    ).rejects.toBeInstanceOf(api.StorageScopeError);
    await expect(api.openObject(org2, KEY)).rejects.toBeInstanceOf(
      api.StorageScopeError,
    );
    await expect(api.objectSize(org2, KEY)).rejects.toBeInstanceOf(
      api.StorageScopeError,
    );

    const stored = await api.openObject(org1, KEY);
    expect(await readBytes(stored!.body)).toEqual([97, 98, 99, 100, 101, 102]);
  });

  it("returns null for the object and the size of a missing key", async () => {
    const { api, org1 } = await loadApi();

    expect(await api.openObject(org1, KEY)).toBeNull();
    expect(await api.objectSize(org1, KEY)).toBeNull();
  });

  it.each([
    ["longer", "abcdefg"],
    ["shorter", "abcde"],
  ])(
    "rejects a %s stream with the exported StorageLengthError and stores nothing",
    async (_label, content) => {
      const { api, org1 } = await loadApi();

      const outcome = await outcomeOf(
        api.putObjectStream(org1, KEY, closedSource(bytes(content)), SIX_BYTES),
      );

      expect(outcome).toBeInstanceOf(api.StorageLengthError);
      expect(outcome).toHaveProperty("name", "StorageLengthError");
      expect(await api.openObject(org1, KEY)).toBeNull();
      expect(await api.listObjects(org1, "exports")).toEqual({ items: [] });
    },
  );

  it.each([
    ["another organization", "orgs/org2/exports/a.csv", "StorageScopeError"],
    ["no organization", "orgs/org1/../org2/x", "InvalidStorageKeyError"],
  ])(
    "cancels the unread source of a write to a key of %s",
    async (_label, key, name) => {
      const { api, org1 } = await loadApi();
      const source = openSource();

      const outcome = await outcomeOf(
        api.putObjectStream(org1, key, source.stream, SIX_BYTES),
      );

      expect(outcome).toHaveProperty("name", name);
      expect(source.pulled).not.toHaveBeenCalled();
      expect(source.cancelled).toHaveBeenCalledTimes(1);
    },
  );

  it("exports StorageIncompleteWriteError", async () => {
    const { api } = await loadApi();

    expect(new api.StorageIncompleteWriteError().name).toBe(
      "StorageIncompleteWriteError",
    );
  });

  it("cancels the unread source when the provider cannot be created", async () => {
    vi.stubEnv("STORAGE_PROVIDER", "nope");
    const { api, org1 } = await loadApi();
    const source = openSource();

    const outcome = await outcomeOf(
      api.putObjectStream(org1, KEY, source.stream, SIX_BYTES),
    );

    expect(outcome).toHaveProperty("name", "InvalidStorageConfigError");
    expect(source.pulled).not.toHaveBeenCalled();
    expect(source.cancelled).toHaveBeenCalledTimes(1);
  });

  it("does not read the source of a write whose signal was aborted before", async () => {
    const { api, org1 } = await loadApi();
    const source = openSource();
    const reason = new Error("the upload was stopped");

    const outcome = await settledWithinASecond(
      outcomeOf(
        api.putObjectStream(org1, KEY, source.stream, {
          ...SIX_BYTES,
          signal: AbortSignal.abort(reason),
        }),
      ),
    );

    expect(outcome).toBe(reason);
    expect(source.pulled).not.toHaveBeenCalled();
    expect(source.cancelled).toHaveBeenCalledTimes(1);
  });

  it("stops a running write with the reason of the signal", async () => {
    const { api, org1 } = await loadApi();
    const abort = new AbortController();
    const reason = new Error("the upload was stopped");
    const source = openSource();
    source.push("abc");
    const outcome = outcomeOf(
      api.putObjectStream(org1, KEY, source.stream, {
        ...SIX_BYTES,
        signal: abort.signal,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    abort.abort(reason);

    expect(await settledWithinASecond(outcome)).toBe(reason);
    expect(source.cancelled.mock.calls).toEqual([[reason]]);
    expect(await api.openObject(org1, KEY)).toBeNull();
  });
});
