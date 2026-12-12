// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../services/enabled", () => ({ isDevtoolsEnabled: () => true }));
vi.mock("../../services/attribution", () => ({
  bindRequestToSession: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("ConsoleSlot NODE_ENV guard", () => {
  it("returns null in production even when the enabled check says yes", async () => {
    const { default: ConsoleSlot } = await import("../console-slot");
    vi.stubEnv("NODE_ENV", "production");

    expect(await ConsoleSlot({ locale: "pl" } as never)).toBeNull();
  });

  it("renders in development when the enabled check says yes", async () => {
    const { default: ConsoleSlot } = await import("../console-slot");
    vi.stubEnv("NODE_ENV", "development");

    expect(await ConsoleSlot({ locale: "pl" } as never)).not.toBeNull();
  });
});
