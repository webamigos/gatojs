// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/plugin", () => ({
  default: () => (config: unknown) => config,
}));

describe("next.config.ts", () => {
  it("keeps bullmq and ioredis out of the web bundle", async () => {
    const { default: config } = await import("../../next.config");

    expect(config.serverExternalPackages).toEqual(["bullmq", "ioredis"]);
  });
});
