// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/plugin", () => ({
  default: () => (config: Record<string, unknown>) => ({
    ...config,
    turbopack: {
      resolveAlias: { "next-intl/config": "./src/i18n/request.ts" },
    },
  }),
}));

vi.mock("../gato.next", () => {
  const projectNextConfig = (config: unknown) => config;
  return { default: projectNextConfig, projectNextConfig };
});

const STRIPPED_SPECIFIER = "@/features/devtools/client";

async function configFor(phase: string) {
  const { default: config } = await import("../../next.config");
  return config(phase);
}

async function isRequestPrinted(url: string): Promise<boolean> {
  const { logging } = await configFor("phase-development-server");
  const incoming = logging ? logging.incomingRequests : undefined;
  const ignored = typeof incoming === "object" ? incoming.ignore : undefined;
  return !(ignored ?? []).some((pattern) => pattern.test(url));
}

describe("next.config.ts", () => {
  it("does not print the token of a storage link in next dev, for any request", async () => {
    const url = "/api/storage/links/abc-DEF_123.ghi-JKL_456";

    expect(await isRequestPrinted(url)).toBe(false);
    expect(await isRequestPrinted(url)).toBe(false);
  });

  it.each(["/", "/api/uploads", "/api/uploads/abc", "/api/healthcheck"])(
    "still prints %s in next dev",
    async (url) => {
      expect(await isRequestPrinted(url)).toBe(true);
    },
  );

  it("keeps bullmq and ioredis out of the web bundle", async () => {
    const config = await configFor("phase-development-server");

    expect(config.serverExternalPackages).toEqual(["bullmq", "ioredis"]);
  });

  it("turns off agent upgrade reminders so next dev leaves AGENTS.md alone", async () => {
    const config = await configFor("phase-development-server");

    expect(config.experimental?.agentUpgrade).toBe(false);
  });

  it("keeps agent rules turned off", async () => {
    const config = await configFor("phase-development-server");

    expect(config.agentRules).toBe(false);
  });

  it("aliases the dev console entry to the stub in the production build", async () => {
    const config = await configFor("phase-production-build");

    expect(config.turbopack?.resolveAlias?.[STRIPPED_SPECIFIER]).toBe(
      "./src/features/devtools/client/stub.tsx",
    );
  });

  it("keeps the server externals and next-intl aliases in the production build", async () => {
    const config = await configFor("phase-production-build");

    expect(config.serverExternalPackages).toEqual(["bullmq", "ioredis"]);
    expect(config.turbopack?.resolveAlias?.["next-intl/config"]).toBe(
      "./src/i18n/request.ts",
    );
  });

  it.each([
    "phase-development-server",
    "phase-production-server",
    "phase-export",
  ])("has no dev console alias in %s", async (phase) => {
    const config = await configFor(phase);

    expect(
      config.turbopack?.resolveAlias?.[STRIPPED_SPECIFIER],
    ).toBeUndefined();
  });

  it("keeps next-intl aliases outside the production build", async () => {
    const config = await configFor("phase-development-server");

    expect(config.turbopack?.resolveAlias?.["next-intl/config"]).toBe(
      "./src/i18n/request.ts",
    );
  });
});
