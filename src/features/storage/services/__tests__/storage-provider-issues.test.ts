// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: () => true,
}));
vi.mock("../storage-env", () => ({
  resolveStorageEnv: () => ({
    ok: false,
    issues: [
      { name: "S3_BUCKET", message: "Required" },
      { name: "S3_ENDPOINT", message: "Invalid URL" },
    ],
  }),
}));
vi.mock("@/env", () => ({ env: {} }));

describe("getStorageProvider with several config issues", () => {
  it("joins every issue as NAME: message separated by a semicolon and a space", async () => {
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
      "S3_BUCKET: Required; S3_ENDPOINT: Invalid URL",
    );
  });
});
