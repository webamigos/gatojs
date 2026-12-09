// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { registry, createLocalStorage, createS3Storage } = vi.hoisted(() => ({
  registry: [] as { key: string; nav: never[]; routePrefixes: never[] }[],
  createLocalStorage: vi.fn(),
  createS3Storage: vi.fn(),
}));

vi.mock("@/modules.data.generated", () => ({ modules: registry }));
vi.mock("../local-storage", () => ({ createLocalStorage }));
vi.mock("../s3-storage", () => ({ createS3Storage }));
vi.mock("@/env", () => ({ env: {} }));

const STORAGE_VARIABLES = [
  "STORAGE_PROVIDER",
  "STORAGE_LOCAL_PATH",
  "S3_ENDPOINT",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
];

function enableStorage(enabled: boolean): void {
  registry.length = 0;
  if (enabled) {
    registry.push({ key: "storage", nav: [], routePrefixes: [] });
  }
}

async function load() {
  vi.resetModules();
  const storage = await import("../storage");
  const errors = await import("../storage-errors");
  return { getStorageProvider: storage.getStorageProvider, errors };
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const name of STORAGE_VARIABLES) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("NODE_ENV", "test");
  enableStorage(true);
  createLocalStorage.mockReturnValue({ kind: "local-provider" });
  createS3Storage.mockReturnValue({ kind: "s3-provider" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getStorageProvider", () => {
  it("builds the local provider for an empty env when the module is enabled", async () => {
    const { getStorageProvider } = await load();

    expect(getStorageProvider()).toEqual({ kind: "local-provider" });
    expect(createLocalStorage).toHaveBeenCalledTimes(1);
    expect(createS3Storage).not.toHaveBeenCalled();
  });

  it("builds the s3 provider from a valid s3 env", async () => {
    vi.stubEnv("STORAGE_PROVIDER", "s3");
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9010");
    vi.stubEnv("S3_BUCKET", "bucket-a");
    vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret-value");
    const { getStorageProvider } = await load();

    expect(getStorageProvider()).toEqual({ kind: "s3-provider" });
    expect(createS3Storage).toHaveBeenCalledTimes(1);
    expect(createS3Storage).toHaveBeenCalledWith(
      expect.objectContaining({
        STORAGE_PROVIDER: "s3",
        S3_ENDPOINT: "http://localhost:9010",
        S3_BUCKET: "bucket-a",
      }),
    );
    expect(createLocalStorage).not.toHaveBeenCalled();
  });

  it("caches the provider across calls", async () => {
    const { getStorageProvider } = await load();

    const first = getStorageProvider();
    const second = getStorageProvider();

    expect(second).toBe(first);
    expect(createLocalStorage).toHaveBeenCalledTimes(1);
  });

  it("throws InvalidStorageConfigError for a disabled module and builds no provider", async () => {
    enableStorage(false);
    const { getStorageProvider, errors } = await load();

    expect(() => getStorageProvider()).toThrow(
      errors.InvalidStorageConfigError,
    );
    expect(() => getStorageProvider()).toThrow("storage module is disabled");
    expect(createLocalStorage).not.toHaveBeenCalled();
    expect(createS3Storage).not.toHaveBeenCalled();
  });

  it("reports the disabled module before validating a broken env", async () => {
    enableStorage(false);
    vi.stubEnv("STORAGE_PROVIDER", "gcs");
    const { getStorageProvider } = await load();

    expect(() => getStorageProvider()).toThrow("storage module is disabled");
  });

  it("does not cache a failure: enabling the module afterwards builds the provider", async () => {
    enableStorage(false);
    const { getStorageProvider } = await load();
    expect(() => getStorageProvider()).toThrow();

    enableStorage(true);

    expect(getStorageProvider()).toEqual({ kind: "local-provider" });
  });

  it("throws InvalidStorageConfigError naming the allowed values for an unknown provider", async () => {
    vi.stubEnv("STORAGE_PROVIDER", "gcs");
    const { getStorageProvider, errors } = await load();

    expect(() => getStorageProvider()).toThrow(
      errors.InvalidStorageConfigError,
    );
    expect(() => getStorageProvider()).toThrow(/allowed values: local, s3/);
    expect(createLocalStorage).not.toHaveBeenCalled();
    expect(createS3Storage).not.toHaveBeenCalled();
  });

  it("throws InvalidStorageConfigError for s3 without a bucket", async () => {
    vi.stubEnv("STORAGE_PROVIDER", "s3");
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9010");
    vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret-value");
    const { getStorageProvider, errors } = await load();

    expect(() => getStorageProvider()).toThrow(
      errors.InvalidStorageConfigError,
    );
    expect(createS3Storage).not.toHaveBeenCalled();
  });
});

describe("InvalidStorageConfigError", () => {
  it("carries its own name", async () => {
    const { errors } = await load();

    expect(new errors.InvalidStorageConfigError("x").name).toBe(
      "InvalidStorageConfigError",
    );
  });

  it("is an Error with the given message", async () => {
    const { errors } = await load();
    const error = new errors.InvalidStorageConfigError(
      "storage module is disabled",
    );

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("storage module is disabled");
  });
});
