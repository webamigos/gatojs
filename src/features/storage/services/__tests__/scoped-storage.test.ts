// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import { InvalidStorageKeyError, StorageScopeError } from "../storage-errors";
import {
  globalScope,
  organizationScope,
  type StorageScope,
} from "../storage-key";
import { createScopedStorage } from "../scoped-storage";
import { HOSTILE_PATHS } from "./stored-files-under-a-path-contract";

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

function listRequests() {
  return provider.list.mock.calls.map(([prefix, options]) => ({
    prefix: prefix as string,
    cursor: (options as { cursor?: string } | undefined)?.cursor,
  }));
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

    expect(listRequests()).toEqual([
      { prefix: "orgs/org1/exports/", cursor: undefined },
    ]);
  });

  it("forwards the cursor", async () => {
    await storage.listObjects(O1, "exports", { cursor: "c1" });

    expect(listRequests()).toEqual([
      { prefix: "orgs/org1/exports/", cursor: "c1" },
    ]);
  });

  it("lists the global namespace prefix", async () => {
    await storage.listObjects(G, "avatars");

    expect(listRequests()).toEqual([
      { prefix: "global/avatars/", cursor: undefined },
    ]);
  });

  it("returns the provider's page unchanged", async () => {
    const page = {
      items: [
        { key: "orgs/org1/exports/a.csv", lastModified: new Date(0), size: 3 },
      ],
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

    expect(listRequests()).toEqual([
      { prefix: `orgs/org1/${namespace}/`, cursor: undefined },
    ]);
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

const LONGEST_SEGMENT = "a".repeat(128);
const LONGEST_PATH = `${`${"a".repeat(125)}/`.repeat(7)}${"b".repeat(124)}`;

describe("listObjects under a path", () => {
  it("asks for the path with a trailing slash, and forwards the cursor", async () => {
    await storage.listObjects(O1, "reports", { under: "rec1/b", cursor: "c1" });

    expect(listRequests()).toEqual([
      { prefix: "orgs/org1/reports/rec1/b/", cursor: "c1" },
    ]);
  });

  it.each([{}, { under: undefined }])(
    "asks for the whole namespace with the options %j",
    async (options) => {
      await storage.listObjects(O1, "reports", options);

      expect(listRequests()).toEqual([
        { prefix: "orgs/org1/reports/", cursor: undefined },
      ]);
    },
  );

  it("accepts a path of the length that a key may have", async () => {
    await storage.listObjects(O1, "reports", { under: LONGEST_SEGMENT });
    await storage.listObjects(O1, "reports", { under: LONGEST_PATH });

    expect(provider.list).toHaveBeenCalledTimes(2);
  });

  it.each<[string, string]>([
    ["a segment of 129 characters", `${LONGEST_SEGMENT}a`],
    ["a key of 1025 bytes", `${LONGEST_PATH}b`],
    ...HOSTILE_PATHS.map((path): [string, string] => [
      JSON.stringify(path),
      path,
    ]),
  ])("refuses %s before any provider call", async (_label, under) => {
    await expect(
      storage.listObjects(O1, "reports", { under }),
    ).rejects.toBeInstanceOf(InvalidStorageKeyError);
    await expect(
      storage.deleteObjectsUnder(O1, "reports", under),
    ).rejects.toBeInstanceOf(InvalidStorageKeyError);

    expect(callCount()).toBe(0);
  });

  test.prop([
    fc.oneof(
      fc.string(),
      fc
        .array(
          fc.constantFrom("rec1", "b", "..", ".", "", "/", "\\", "a.pdf"),
          {
            maxLength: 5,
          },
        )
        .map((segments) => segments.join("/")),
    ),
  ])(
    "never asks outside the namespace of the organization, whatever the path is",
    async (under) => {
      provider.list.mockClear();

      const refusal = await storage
        .listObjects(O1, "reports", { under })
        .then(() => null)
        .catch((error: unknown) => error);

      if (refusal !== null) {
        expect(refusal).toBeInstanceOf(InvalidStorageKeyError);
        expect(provider.list).not.toHaveBeenCalled();
        return;
      }
      expect(provider.list).toHaveBeenCalledTimes(1);
      const prefix = String(provider.list.mock.calls[0]?.[0]);
      expect(prefix).toMatch(
        /^orgs\/org1\/reports\/([A-Za-z0-9][A-Za-z0-9._-]*\/)+$/,
      );
    },
  );
});

describe("deleteObjectsUnder", () => {
  function storeWithPositionsAsCursors(keys: string[]): string[] {
    const stored = [...keys];
    provider.list.mockImplementation(
      async (prefix: string, options?: { cursor?: string }) => {
        const found = stored.filter((key) => key.startsWith(prefix));
        const start = Number(options?.cursor ?? "0");
        const items = found
          .slice(start, start + 2)
          .map((key) => ({ key, lastModified: new Date(0), size: 1 }));
        return start + 2 < found.length
          ? { items, cursor: String(start + 2) }
          : { items };
      },
    );
    provider.delete.mockImplementation(async (key: string) => {
      stored.splice(stored.indexOf(key), 1);
    });
    return stored;
  }

  const FIVE_KEYS = [
    "orgs/org1/reports/rec1/1.pdf",
    "orgs/org1/reports/rec1/2.pdf",
    "orgs/org1/reports/rec1/3.pdf",
    "orgs/org1/reports/rec1/4.pdf",
    "orgs/org1/reports/rec1/5.pdf",
  ];

  it("skips no file when a cursor is a position that deletions move", async () => {
    const stored = storeWithPositionsAsCursors(FIVE_KEYS);

    expect(await storage.deleteObjectsUnder(O1, "reports", "rec1")).toBe(5);
    expect(stored).toEqual([]);
  });

  it("goes on after an empty page that has a cursor", async () => {
    const stored = storeWithPositionsAsCursors(FIVE_KEYS);
    provider.list.mockResolvedValueOnce({ items: [], cursor: "0" });

    expect(await storage.deleteObjectsUnder(O1, "reports", "rec1")).toBe(5);
    expect(stored).toEqual([]);
  });

  const listed = (key: string) => ({ key, lastModified: new Date(0), size: 1 });

  it.each([
    ["another organization", "orgs/org2/reports/rec1/z.pdf"],
    ["a longer sibling", "orgs/org1/reports/rec10/d.pdf"],
    ["the same path without the end of a segment", "orgs/org1/reports/rec1"],
  ])(
    "refuses a page with a key of %s, and deletes nothing",
    async (_label, foreignKey) => {
      provider.list.mockResolvedValue({
        items: [listed("orgs/org1/reports/rec1/1.pdf"), listed(foreignKey)],
      });

      await expect(
        storage.deleteObjectsUnder(O1, "reports", "rec1"),
      ).rejects.toBeInstanceOf(StorageScopeError);
      await expect(
        storage.listObjects(O1, "reports", { under: "rec1" }),
      ).rejects.toBeInstanceOf(StorageScopeError);

      expect(provider.delete).not.toHaveBeenCalled();
    },
  );

  it("refuses a listing of the whole namespace that has a key of another one", async () => {
    provider.list.mockResolvedValue({
      items: [
        listed("orgs/org1/reports/e.pdf"),
        listed("orgs/org1/reports-old/e.pdf"),
      ],
    });

    await expect(storage.listObjects(O1, "reports")).rejects.toBeInstanceOf(
      StorageScopeError,
    );
  });

  it("fails instead of running forever when the storage keeps listing deleted keys", async () => {
    let listings = 0;
    provider.list.mockImplementation(async () => {
      listings += 1;
      if (listings > 5) {
        throw new Error("the test stopped an endless loop");
      }
      return {
        items: [
          listed("orgs/org1/reports/rec1/1.pdf"),
          listed("orgs/org1/reports/rec1/2.pdf"),
        ],
      };
    });

    await expect(
      storage.deleteObjectsUnder(O1, "reports", "rec1"),
    ).rejects.toThrow("The storage still lists the objects that were deleted");
    expect(provider.delete.mock.calls).toEqual([
      ["orgs/org1/reports/rec1/1.pdf"],
      ["orgs/org1/reports/rec1/2.pdf"],
    ]);
  });

  it("goes on when a page has a deleted key next to a new one, and counts each file once", async () => {
    provider.list
      .mockResolvedValueOnce({
        items: [
          listed("orgs/org1/reports/rec1/1.pdf"),
          listed("orgs/org1/reports/rec1/2.pdf"),
        ],
      })
      .mockResolvedValueOnce({
        items: [
          listed("orgs/org1/reports/rec1/2.pdf"),
          listed("orgs/org1/reports/rec1/3.pdf"),
        ],
      });

    expect(await storage.deleteObjectsUnder(O1, "reports", "rec1")).toBe(3);
    expect(provider.delete).toHaveBeenCalledWith(
      "orgs/org1/reports/rec1/3.pdf",
    );
  });

  it("fails instead of running forever when an empty page repeats its cursor", async () => {
    let listings = 0;
    provider.list.mockImplementation(async () => {
      listings += 1;
      if (listings > 5) {
        throw new Error("the test stopped an endless loop");
      }
      return { items: [], cursor: "same" };
    });

    await expect(
      storage.deleteObjectsUnder(O1, "reports", "rec1"),
    ).rejects.toThrow("The storage repeats the cursor of an empty page");
    expect(provider.delete).not.toHaveBeenCalled();
  });

  it("follows the cursors of empty pages to the files behind them", async () => {
    const stored = [...FIVE_KEYS];
    provider.list.mockImplementation(
      async (_prefix: string, options?: { cursor?: string }) => {
        if (options?.cursor === undefined) {
          return { items: [], cursor: "second" };
        }
        if (options.cursor === "second") {
          return { items: [], cursor: "third" };
        }
        return { items: stored.map(listed) };
      },
    );
    provider.delete.mockImplementation(async (key: string) => {
      stored.splice(stored.indexOf(key), 1);
    });

    expect(await storage.deleteObjectsUnder(O1, "reports", "rec1")).toBe(5);
    expect(stored).toEqual([]);
  });

  it("reports a listing that fails after the first page", async () => {
    storeWithPositionsAsCursors(FIVE_KEYS);
    const failure = new Error("network down");
    provider.list.mockResolvedValueOnce({
      items: [{ key: FIVE_KEYS[0], lastModified: new Date(0), size: 1 }],
      cursor: "1",
    });
    provider.list.mockRejectedValueOnce(failure);

    await expect(
      storage.deleteObjectsUnder(O1, "reports", "rec1"),
    ).rejects.toBe(failure);
  });

  it("deletes nothing when the path is missing at run time", async () => {
    const stored = storeWithPositionsAsCursors(FIVE_KEYS);

    await expect(
      storage.deleteObjectsUnder(O1, "reports", undefined as unknown as string),
    ).rejects.toThrow();

    expect(provider.delete).not.toHaveBeenCalled();
    expect(stored).toHaveLength(5);
  });

  it.each(["Reports", "a/b", "", ".."])(
    "refuses the namespace %j before any provider call",
    async (namespace) => {
      await expect(
        storage.deleteObjectsUnder(O1, namespace, "rec1"),
      ).rejects.toBeInstanceOf(InvalidStorageKeyError);
      expect(callCount()).toBe(0);
    },
  );

  it.each(["org1/../org2", "..", ""])(
    "refuses the organization id %j before any provider call",
    async (organizationId) => {
      await expect(
        storage.deleteObjectsUnder(
          { kind: "organization", organizationId },
          "reports",
          "rec1",
        ),
      ).rejects.toBeInstanceOf(StorageScopeError);
      expect(callCount()).toBe(0);
    },
  );
});
