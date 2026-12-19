// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { moduleEnabled, getMessages } = vi.hoisted(() => ({
  moduleEnabled: { value: true },
  getMessages: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getMessages,
}));
vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: vi.fn(() => moduleEnabled.value),
  requireModuleEnabled: vi.fn(),
}));
vi.mock("@/features/devtools/client", () => ({
  DevConsole: () => null,
  DevConsolePopout: () => null,
}));

import { notFound } from "next/navigation";
import { DevConsolePopout } from "@/features/devtools/client";
import Page from "../page";

const render = async (locale = "en") =>
  Page({ params: Promise.resolve({ locale }) });

beforeEach(() => {
  moduleEnabled.value = true;
  getMessages.mockResolvedValue({
    serviceMode: { "dialog-confirm": "Change" },
    jobs: { title: "Jobs" },
  });
  vi.mocked(notFound).mockClear();
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("TARGET_ENV", "local");
  vi.stubEnv("GATO_DEVTOOLS", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/gato-devtools page", () => {
  it("renders the pop-out with the target env and the locale when the console is enabled", async () => {
    const element = (await render("en")) as {
      type: unknown;
      props: Record<string, unknown>;
    };

    expect(element.type).toBe(DevConsolePopout);
    expect(element.props).toEqual({
      targetEnv: "local",
      locale: "en",
      appMessages: {
        serviceMode: { "dialog-confirm": "Change" },
        jobs: { title: "Jobs" },
      },
    });
    expect(notFound).not.toHaveBeenCalled();
  });

  it("answers not found in a production build", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("answers not found in production even with the flag on", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GATO_DEVTOOLS", "true");

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("answers not found when the flag is off", async () => {
    vi.stubEnv("GATO_DEVTOOLS", "false");

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("answers not found when the devtools module is disabled", async () => {
    moduleEnabled.value = false;

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("answers not found for a production target env", async () => {
    vi.stubEnv("TARGET_ENV", "production");

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
