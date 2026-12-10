// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const moduleEnabled = vi.hoisted(() => vi.fn());
const bindRequestToSession = vi.hoisted(() => vi.fn());
const enabled = vi.hoisted(() => vi.fn());

vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: moduleEnabled,
}));
vi.mock("../../services/enabled", () => ({
  isDevtoolsEnabled: enabled,
}));
vi.mock("../../services/attribution", () => ({ bindRequestToSession }));

async function render(locale: string) {
  const { default: ConsoleSlot } = await import("../console-slot");
  return ConsoleSlot({ locale } as never);
}

beforeEach(() => {
  moduleEnabled.mockReturnValue(true);
  enabled.mockImplementation(
    () =>
      process.env.NODE_ENV === "development" &&
      moduleEnabled() === true &&
      process.env.GATO_DEVTOOLS !== "false",
  );
  bindRequestToSession.mockResolvedValue(undefined);
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("TARGET_ENV", "local");
  vi.stubEnv("GATO_DEVTOOLS", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("ConsoleSlot", () => {
  it("renders the dev console with the target environment and locale in development", async () => {
    const element = (await render("pl")) as {
      type: { displayName?: string };
      props: Record<string, unknown>;
    };

    expect(element.type.displayName).toBe("__GATO_DEVTOOLS_CLIENT__");
    expect(element.props).toEqual({ targetEnv: "local", locale: "pl" });
  });

  it("returns null when NODE_ENV is production even if everything else enables it", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GATO_DEVTOOLS", "true");

    expect(await render("pl")).toBeNull();
  });

  it("returns null when NODE_ENV is test", async () => {
    vi.stubEnv("NODE_ENV", "test");

    expect(await render("pl")).toBeNull();
  });

  it("returns null with GATO_DEVTOOLS=false", async () => {
    vi.stubEnv("GATO_DEVTOOLS", "false");

    expect(await render("pl")).toBeNull();
  });

  it("returns null when the module is disabled", async () => {
    moduleEnabled.mockReturnValue(false);

    expect(await render("pl")).toBeNull();
  });

  it("binds the request to a session only when enabled", async () => {
    await render("pl");
    expect(bindRequestToSession).toHaveBeenCalledTimes(1);

    bindRequestToSession.mockClear();
    vi.stubEnv("GATO_DEVTOOLS", "false");
    await render("pl");
    expect(bindRequestToSession).not.toHaveBeenCalled();
  });

  it("returns null in production even when the enabled check says yes", async () => {
    enabled.mockReturnValue(true);
    vi.stubEnv("NODE_ENV", "production");

    expect(await render("pl")).toBeNull();
    expect(bindRequestToSession).not.toHaveBeenCalled();
  });
});
