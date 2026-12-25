// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import { createScopedStorage } from "../scoped-storage";
import { InvalidStorageKeyError, StorageScopeError } from "../storage-errors";
import { globalScope, organizationScope } from "../storage-key";
import {
  bytes,
  CANCEL_CASES,
  closedSource,
  openSource,
  outcomeOf,
  text,
  withUnhandledRejections,
} from "./object-stream-contract";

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

const ORG1 = organizationScope({ organizationId: "org1" });
const GLOBAL = globalScope();
const KEY = "orgs/org1/exports/a.csv";

let storage: ReturnType<typeof createScopedStorage>;

beforeEach(() => {
  for (const fn of Object.values(provider)) {
    fn.mockReset();
  }
  storage = createScopedStorage(provider as unknown as ObjectStorage);
});

function expectNoProviderCall(): void {
  for (const fn of Object.values(provider)) {
    expect(fn).not.toHaveBeenCalled();
  }
}

describe("stream functions with a key of the scope", () => {
  it("putObjectStream hands the key, the stream and the options to the provider", async () => {
    const body = closedSource(bytes("abcdef"));

    await expect(
      storage.putObjectStream(ORG1, KEY, body, {
        contentType: "text/csv",
        contentLength: 6,
      }),
    ).resolves.toBeUndefined();

    expect(provider.putStream).toHaveBeenCalledTimes(1);
    expect(provider.putStream.mock.calls[0]![0]).toBe(
      "orgs/org1/exports/a.csv",
    );
    expect(provider.putStream.mock.calls[0]![1]).toBe(body);
    expect(provider.putStream.mock.calls[0]![2]).toEqual({
      contentType: "text/csv",
      contentLength: 6,
    });
  });

  it("openObject returns the object of the provider, or null", async () => {
    const stored = {
      body: closedSource(bytes("abcdef")),
      contentType: "text/csv",
      contentLength: 6,
    };
    provider.getStream.mockResolvedValueOnce(stored);
    provider.getStream.mockResolvedValueOnce(null);

    expect(await storage.openObject(ORG1, KEY)).toBe(stored);
    expect(await storage.openObject(ORG1, KEY)).toBeNull();
    expect(provider.getStream).toHaveBeenCalledWith("orgs/org1/exports/a.csv");
  });

  it.each([2000, 0, null, undefined])(
    "objectSize returns the answer of the provider: %s",
    async (size) => {
      provider.size.mockResolvedValue(size);

      expect(await storage.objectSize(ORG1, KEY)).toBe(size);
      expect(provider.size).toHaveBeenCalledWith("orgs/org1/exports/a.csv");
    },
  );

  it("passes on a failure of the provider", async () => {
    const failure = new Error("network down");
    provider.putStream.mockRejectedValue(failure);
    provider.getStream.mockRejectedValue(failure);
    provider.size.mockRejectedValue(failure);

    await expect(
      storage.putObjectStream(ORG1, KEY, closedSource(), text(0)),
    ).rejects.toBe(failure);
    await expect(storage.openObject(ORG1, KEY)).rejects.toBe(failure);
    await expect(storage.objectSize(ORG1, KEY)).rejects.toBe(failure);
  });
});

describe.each([
  ["another organization", ORG1, "orgs/org2/exports/a.csv"],
  [
    "an organization whose id starts the same",
    ORG1,
    "orgs/org10/exports/a.csv",
  ],
  ["the global scope", ORG1, "global/avatars/u1.png"],
  ["an organization, asked with the global scope", GLOBAL, KEY],
])("stream functions with a key of %s", (_label, scope, key) => {
  it("putObjectStream rejects with StorageScopeError and does not read the source", async () => {
    const source = openSource();

    await expect(
      storage.putObjectStream(scope, key, source.stream, text(6)),
    ).rejects.toBeInstanceOf(StorageScopeError);
    expect(source.pulled).not.toHaveBeenCalled();
    expectNoProviderCall();
  });

  it("openObject rejects with StorageScopeError", async () => {
    await expect(storage.openObject(scope, key)).rejects.toBeInstanceOf(
      StorageScopeError,
    );
    expectNoProviderCall();
  });

  it("objectSize rejects with StorageScopeError", async () => {
    await expect(storage.objectSize(scope, key)).rejects.toBeInstanceOf(
      StorageScopeError,
    );
    expectNoProviderCall();
  });
});

describe("stream functions with a key that breaks the key rules", () => {
  it.each(["orgs/org1/../org2/x", "orgs/org1/exports/", "orgs/org1", ""])(
    "reject with InvalidStorageKeyError: %j",
    async (key) => {
      await expect(
        storage.putObjectStream(ORG1, key, closedSource(), text(0)),
      ).rejects.toBeInstanceOf(InvalidStorageKeyError);
      await expect(storage.openObject(ORG1, key)).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
      await expect(storage.objectSize(ORG1, key)).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
      expectNoProviderCall();
    },
  );
});

describe.each(CANCEL_CASES)(
  "a refused putObjectStream with %s",
  (_label, cancelFailure) => {
    it.each([
      [
        "a key of another organization",
        "orgs/org2/exports/a.csv",
        StorageScopeError,
      ],
      ["an invalid key", "orgs/org1/../org2/x", InvalidStorageKeyError],
    ])(
      "cancels the source unread and rejects with the original error for %s",
      async (_key, key, expected) => {
        const source = openSource(cancelFailure);

        const { result, unhandled } = await withUnhandledRejections(() =>
          outcomeOf(storage.putObjectStream(ORG1, key, source.stream, text(6))),
        );

        expect(result).toBeInstanceOf(expected);
        expect(source.pulled).not.toHaveBeenCalled();
        expect(source.cancelled).toHaveBeenCalledTimes(1);
        expect(unhandled).toEqual([]);
        expectNoProviderCall();
      },
    );
  },
);
