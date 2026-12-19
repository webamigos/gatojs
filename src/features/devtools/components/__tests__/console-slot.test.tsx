// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const moduleEnabled = vi.hoisted(() => vi.fn());
const bindRequestToSession = vi.hoisted(() => vi.fn());
const getMessages = vi.hoisted(() => vi.fn());

vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: moduleEnabled,
}));
vi.mock("../../services/attribution", () => ({ bindRequestToSession }));
vi.mock("next-intl/server", () => ({ getMessages }));

async function render(locale: string) {
  const { default: ConsoleSlot } = await import("../console-slot");
  return ConsoleSlot({ locale } as never);
}

beforeEach(() => {
  moduleEnabled.mockReturnValue(true);
  bindRequestToSession.mockResolvedValue(undefined);
  getMessages.mockResolvedValue({
    serviceMode: { "dialog-confirm": "Zmień" },
    jobs: { title: "Zadania" },
  });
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
    expect(element.props).toEqual({
      targetEnv: "local",
      locale: "pl",
      appMessages: {
        serviceMode: { "dialog-confirm": "Zmień" },
        jobs: { title: "Zadania" },
      },
    });
  });

  it("passes the app messages of the request to the dev console", async () => {
    getMessages.mockResolvedValue({ devtools: { mail: { empty: "No mail" } } });

    const element = (await render("en")) as {
      props: Record<string, unknown>;
    };

    expect(element.props.appMessages).toEqual({
      devtools: { mail: { empty: "No mail" } },
    });
  });

  it("returns null without reading messages when the console is off", async () => {
    vi.stubEnv("GATO_DEVTOOLS", "false");
    getMessages.mockRejectedValue(new Error("no request scope"));

    expect(await render("pl")).toBeNull();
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

  it("returns null when TARGET_ENV is production in a development server", async () => {
    vi.stubEnv("TARGET_ENV", "production");

    expect(await render("pl")).toBeNull();
  });

  it("returns null when TARGET_ENV is not a known environment", async () => {
    vi.stubEnv("TARGET_ENV", "bogus");

    expect(await render("pl")).toBeNull();
  });
});
