// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/modules/gato-config", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/shared/lib/modules/gato-config")
  >()),
  emptyGatoConfig: { modules: { devtools: { enabled: false } } },
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isDevtoolsEnabled with the devtools module disabled in the config", () => {
  it("is off even in a local development server", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "local");
    vi.stubEnv("GATO_DEVTOOLS", undefined);
    const { isDevtoolsEnabled } = await import("../enabled");
    expect(isDevtoolsEnabled()).toBe(false);
  });

  it("is off even with GATO_DEVTOOLS=true on staging", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "staging");
    vi.stubEnv("GATO_DEVTOOLS", "true");
    const { isDevtoolsEnabled } = await import("../enabled");
    expect(isDevtoolsEnabled()).toBe(false);
  });

  it("registers no devtools module", async () => {
    const { moduleByKey } = await import("@/shared/lib/auth/permissions");
    expect(moduleByKey("devtools")).toBeNull();
  });
});
