// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../services/enabled", () => ({ isDevtoolsEnabled: () => true }));
vi.mock("../../services/attribution", () => ({
  bindRequestToSession: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getMessages: vi.fn(async () => ({
    serviceMode: { "dialog-confirm": "Zmień" },
  })),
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

    const element = (await ConsoleSlot({ locale: "pl" } as never)) as {
      props: Record<string, unknown>;
    } | null;

    expect(element).not.toBeNull();
    expect(element?.props.appMessages).toEqual({
      serviceMode: { "dialog-confirm": "Zmień" },
    });
  });
});
