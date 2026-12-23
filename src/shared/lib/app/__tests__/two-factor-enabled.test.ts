import { beforeEach, describe, expect, it, vi } from "vitest";

const configFile = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("@/gato.config", () => ({ default: configFile }));

describe("twoFactorEnabled", () => {
  beforeEach(() => {
    delete configFile.auth;
    vi.resetModules();
  });

  it("is false when gato.config.ts has no auth settings", async () => {
    const { twoFactorEnabled } = await import("../two-factor-enabled");

    expect(twoFactorEnabled()).toBe(false);
  });

  it("is false when auth.twoFactor is false", async () => {
    configFile.auth = { twoFactor: false };
    const { twoFactorEnabled } = await import("../two-factor-enabled");

    expect(twoFactorEnabled()).toBe(false);
  });

  it("is true when auth.twoFactor is true", async () => {
    configFile.auth = { twoFactor: true };
    const { twoFactorEnabled } = await import("../two-factor-enabled");

    expect(twoFactorEnabled()).toBe(true);
  });
});
