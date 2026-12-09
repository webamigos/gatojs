// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/modules.data.generated", () => ({
  modules: [{ key: "storage", nav: [], routePrefixes: [] }],
}));
vi.mock("@/env", () => ({ env: {} }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getStorageProvider with several config issues", () => {
  it("joins every issue as NAME: message separated by a semicolon and a space", async () => {
    vi.stubEnv("STORAGE_PROVIDER", "s3");
    vi.stubEnv("S3_ENDPOINT", "not a url");
    vi.stubEnv("S3_BUCKET", "");
    vi.stubEnv("S3_ACCESS_KEY_ID", "key-id");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret-value");
    const { getStorageProvider } = await import("../storage");
    const { InvalidStorageConfigError } = await import("../storage-errors");

    let thrown: unknown;
    try {
      getStorageProvider();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(InvalidStorageConfigError);
    expect((thrown as Error).message).toBe(
      "S3_ENDPOINT: Invalid URL; S3_BUCKET: Too small: expected string to have >=1 characters",
    );
  });
});
