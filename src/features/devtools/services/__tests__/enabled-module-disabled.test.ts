// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    {
      key: "devtools",
      public: true,
      nav: [],
      routePrefixes: ["/gato-devtools"],
    },
  ];
  return {
    modules: applyGatoConfig(modules, {
      modules: { devtools: { enabled: false } },
    }),
  };
});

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
