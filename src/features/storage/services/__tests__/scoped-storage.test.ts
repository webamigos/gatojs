// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import { InvalidStorageKeyError, StorageScopeError } from "../storage-errors";
import {
  globalScope,
  organizationScope,
  type StorageScope,
} from "../storage-key";
import { createScopedStorage } from "../scoped-storage";

const provider = {
  put: vi.fn(),
  putStream: vi.fn(),
  get: vi.fn(),
  getStream: vi.fn(),
  size: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  listPrefixes: vi.fn(),
  readLink: vi.fn(),
  writeLink: vi.fn(),
  deleteStaleWrites: vi.fn(),
} satisfies Record<keyof ObjectStorage, ReturnType<typeof vi.fn>>;

const O1 = organizationScope({ organizationId: "org1" });
const G = globalScope();
const bytes = new Uint8Array([1, 2, 3]);

function callCount(): number {
  return Object.values(provider).reduce(
    (sum, fn) => sum + fn.mock.calls.length,
    0,
  );
}

let storage: ReturnType<typeof createScopedStorage>;

beforeEach(() => {
  for (const fn of Object.values(provider)) {
    fn.mockReset();
  }
  provider.put.mockResolvedValue(undefined);
  provider.delete.mockResolvedValue(undefined);
  provider.get.mockResolvedValue(null);
  provider.list.mockResolvedValue({ items: [] });
  storage = createScopedStorage(provider as unknown as ObjectStorage);
});

describe("putObject", () => {
  it("passes an in-scope key, body and content type to the provider once", async () => {
    await expect(
      storage.putObject(O1, "orgs/org1/exports/a.csv", bytes, "text/csv"),
    ).resolves.toBeUndefined();

    expect(provider.put).toHaveBeenCalledTimes(1);
    expect(provider.put).toHaveBeenCalledWith(
      "orgs/org1/exports/a.csv",
      bytes,
      "text/csv",
    );
  });

  it("accepts a global key under the global scope", async () => {
    await storage.putObject(G, "global/avatars/u1.png", bytes, "image/png");

    expect(provider.put).toHaveBeenCalledWith(
      "global/avatars/u1.png",
      bytes,
      "image/png",
    );
  });
});

describe("getObject", () => {
  it("returns the provider's object", async () => {
    const stored = { body: bytes, contentType: "text/csv" };
    provider.get.mockResolvedValue(stored);

    await expect(
      storage.getObject(O1, "orgs/org1/exports/a.csv"),
    ).resolves.toBe(stored);
    expect(provider.get).toHaveBeenCalledWith("orgs/org1/exports/a.csv");
  });

  it("returns null when the provider has no such object", async () => {
    await expect(
      storage.getObject(O1, "orgs/org1/exports/missing.csv"),
    ).resolves.toBeNull();
  });

  it("propagates a provider failure", async () => {
    provider.get.mockRejectedValue(new Error("network down"));

    await expect(
      storage.getObject(O1, "orgs/org1/exports/a.csv"),
    ).rejects.toThrow("network down");
  });
});

describe("deleteObject", () => {
  it("passes an in-scope key to the provider", async () => {
    await storage.deleteObject(O1, "orgs/org1/exports/a.csv");

    expect(provider.delete).toHaveBeenCalledTimes(1);
    expect(provider.delete).toHaveBeenCalledWith("orgs/org1/exports/a.csv");
  });
});

describe.each([
  ["another organization", "orgs/org2/exports/a.csv"],
  ["an organization sharing the id prefix", "orgs/org10/exports/a.csv"],
  ["the global scope", "global/avatars/u1.png"],
])("a key of %s under an organization scope", (_label, key) => {
  it("putObject rejects with StorageScopeError and never calls the provider", async () => {
    await expect(
      storage.putObject(O1, key, bytes, "text/csv"),
    ).rejects.toBeInstanceOf(StorageScopeError);
    expect(callCount()).toBe(0);
  });

  it("getObject rejects with StorageScopeError and never calls the provider", async () => {
    await expect(storage.getObject(O1, key)).rejects.toBeInstanceOf(
      StorageScopeError,
    );
    expect(callCount()).toBe(0);
  });

  it("deleteObject rejects with StorageScopeError and never calls the provider", async () => {
    await expect(storage.deleteObject(O1, key)).rejects.toBeInstanceOf(
      StorageScopeError,
    );
    expect(callCount()).toBe(0);
  });
});

describe("an organization key under the global scope", () => {
  it("is rejected by every object call without a provider call", async () => {
    const key = "orgs/org1/exports/a.csv";

    await expect(storage.putObject(G, key, bytes, "text/csv")).rejects.toThrow(
      StorageScopeError,
    );
    await expect(storage.getObject(G, key)).rejects.toThrow(StorageScopeError);
    await expect(storage.deleteObject(G, key)).rejects.toThrow(
      StorageScopeError,
    );
    expect(callCount()).toBe(0);
  });
});

describe("a key that breaks the key rules", () => {
  it.each(["orgs/org1/../org2/x", "orgs/org1/exports/", "orgs/org1"])(
    "is rejected with InvalidStorageKeyError by every object call: %s",
    async (key) => {
      await expect(
        storage.putObject(O1, key, bytes, "text/csv"),
      ).rejects.toThrow(InvalidStorageKeyError);
      await expect(storage.getObject(O1, key)).rejects.toThrow(
        InvalidStorageKeyError,
      );
      await expect(storage.deleteObject(O1, key)).rejects.toThrow(
        InvalidStorageKeyError,
      );
      expect(callCount()).toBe(0);
    },
  );
});

describe("listObjects", () => {
  it("lists the organization namespace prefix with a trailing slash and no cursor", async () => {
    await storage.listObjects(O1, "exports");

    expect(provider.list).toHaveBeenCalledTimes(1);
    expect(provider.list).toHaveBeenCalledWith("orgs/org1/exports/", undefined);
  });

  it("forwards the cursor", async () => {
    await storage.listObjects(O1, "exports", "c1");

    expect(provider.list).toHaveBeenCalledWith("orgs/org1/exports/", "c1");
  });

  it("lists the global namespace prefix", async () => {
    await storage.listObjects(G, "avatars");

    expect(provider.list).toHaveBeenCalledWith("global/avatars/", undefined);
  });

  it("returns the provider's page unchanged", async () => {
    const page = {
      items: [{ key: "orgs/org1/exports/a.csv", lastModified: new Date(0) }],
      cursor: "next",
    };
    provider.list.mockResolvedValue(page);

    await expect(storage.listObjects(O1, "exports")).resolves.toBe(page);
  });

  it.each(["Exports", "a/b", "", "1abc", "-x", "a".repeat(64)])(
    "rejects the invalid namespace %j with InvalidStorageKeyError before any provider call",
    async (namespace) => {
      await expect(storage.listObjects(O1, namespace)).rejects.toThrow(
        InvalidStorageKeyError,
      );
      expect(callCount()).toBe(0);
    },
  );

  it("accepts a namespace of 63 characters", async () => {
    const namespace = `a${"b".repeat(62)}`;

    await storage.listObjects(O1, namespace);

    expect(provider.list).toHaveBeenCalledWith(
      `orgs/org1/${namespace}/`,
      undefined,
    );
  });

  it.each(["org1/exports", "org1/../org2", "..", "a\\b", "", "org 1", ".org"])(
    "rejects a hand-built organization scope with id %j using StorageScopeError and no provider call",
    async (organizationId) => {
      const scope: StorageScope = { kind: "organization", organizationId };

      await expect(storage.listObjects(scope, "a")).rejects.toBeInstanceOf(
        StorageScopeError,
      );
      expect(callCount()).toBe(0);
    },
  );

  it("reports a bad scope before a bad namespace", async () => {
    const scope: StorageScope = { kind: "organization", organizationId: "a/b" };

    await expect(storage.listObjects(scope, "Bad")).rejects.toBeInstanceOf(
      StorageScopeError,
    );
  });

  it("propagates a provider failure", async () => {
    provider.list.mockRejectedValue(new Error("network down"));

    await expect(storage.listObjects(O1, "exports")).rejects.toThrow(
      "network down",
    );
  });
});
