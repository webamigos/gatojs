// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";

const { createLocalStorage, createS3Storage } = vi.hoisted(() => ({
  createLocalStorage: vi.fn(),
  createS3Storage: vi.fn(),
}));

vi.mock("@/modules.data.generated", () => ({
  modules: [{ key: "storage", nav: [], routePrefixes: [] }],
}));
vi.mock("../local-storage", () => ({ createLocalStorage }));
vi.mock("../s3-storage", () => ({ createS3Storage }));
vi.mock("@/env", () => ({ env: {} }));

const MESSAGE = "overrideStorage is only available when NODE_ENV is test";

function provider(name: string): ObjectStorage {
  return {
    put: async () => {
      throw new Error(`${name} put`);
    },
    putStream: async () => {
      throw new Error(`${name} putStream`);
    },
    get: async () => null,
    getStream: async () => null,
    size: async () => null,
    delete: async () => {},
    list: async () => ({ items: [] }),
    listPrefixes: async () => ({ prefixes: [] }),
    readLink: async () => {
      throw new Error(`${name} readLink`);
    },
    writeLink: async () => {
      throw new Error(`${name} writeLink`);
    },
    deleteStaleWrites: async () => 0,
  };
}

async function load() {
  vi.resetModules();
  return import("../storage");
}

beforeEach(() => {
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", "/tmp/gato-override-storage");
  vi.stubEnv("NODE_ENV", "test");
  createLocalStorage.mockReturnValue({ kind: "local-provider" });
  createS3Storage.mockReturnValue({ kind: "s3-provider" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("overrideStorage outside tests", () => {
  it("throws with NODE_ENV production", async () => {
    const { overrideStorage } = await load();
    vi.stubEnv("NODE_ENV", "production");

    expect(() => overrideStorage(provider("fake"))).toThrow(MESSAGE);
  });

  it("throws an Error with exactly the guard message", async () => {
    const { overrideStorage } = await load();
    vi.stubEnv("NODE_ENV", "production");

    let thrown: unknown;
    try {
      overrideStorage(provider("fake"));
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe(MESSAGE);
  });

  it("throws with NODE_ENV development", async () => {
    const { overrideStorage } = await load();
    vi.stubEnv("NODE_ENV", "development");

    expect(() => overrideStorage(provider("fake"))).toThrow(MESSAGE);
  });

  it("throws when NODE_ENV is unset", async () => {
    const { overrideStorage } = await load();
    vi.stubEnv("NODE_ENV", undefined);

    expect(() => overrideStorage(provider("fake"))).toThrow(MESSAGE);
  });

  it("throws when clearing the override with NODE_ENV production", async () => {
    const { overrideStorage } = await load();
    vi.stubEnv("NODE_ENV", "production");

    expect(() => overrideStorage(undefined)).toThrow(MESSAGE);
  });

  it("leaves the configured provider in place after the refused call", async () => {
    const { overrideStorage, getStorageProvider } = await load();
    vi.stubEnv("NODE_ENV", "production");
    const fake = provider("fake");

    expect(() => overrideStorage(fake)).toThrow(MESSAGE);
    vi.stubEnv("NODE_ENV", "test");

    expect(getStorageProvider()).toEqual({ kind: "local-provider" });
  });
});

describe("overrideStorage in tests", () => {
  it("makes getStorageProvider return the given provider", async () => {
    const { overrideStorage, getStorageProvider } = await load();
    const fake = provider("fake");

    overrideStorage(fake);

    expect(getStorageProvider()).toBe(fake);
    expect(createLocalStorage).not.toHaveBeenCalled();
  });

  it("wins over a provider that was already built", async () => {
    const { overrideStorage, getStorageProvider } = await load();
    expect(getStorageProvider()).toEqual({ kind: "local-provider" });
    const fake = provider("fake");

    overrideStorage(fake);

    expect(getStorageProvider()).toBe(fake);
  });

  it("returns to the configured provider after overrideStorage(undefined)", async () => {
    const { overrideStorage, getStorageProvider } = await load();
    overrideStorage(provider("fake"));

    overrideStorage(undefined);

    expect(getStorageProvider()).toEqual({ kind: "local-provider" });
  });

  it("replaces an earlier override with a later one", async () => {
    const { overrideStorage, getStorageProvider } = await load();
    const later = provider("later");
    overrideStorage(provider("earlier"));

    overrideStorage(later);

    expect(getStorageProvider()).toBe(later);
  });
});
