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

  it("turns off agent upgrade reminders so next dev leaves AGENTS.md alone", async () => {
    const { default: config } = await import("../../next.config");

    expect(config.experimental?.agentUpgrade).toBe(false);
  });

  it("keeps agent rules turned off", async () => {
    const { default: config } = await import("../../next.config");

    expect(config.agentRules).toBe(false);
  });
});
