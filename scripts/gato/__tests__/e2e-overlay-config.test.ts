// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import overlayConfig from "../e2e/overlay/src/gato.config";

const REQUESTS_SPEC = "**/gato/requests.spec.ts";
const SIDEBAR_SPEC = "**/gato/sidebar-groups.spec.ts";

async function projectsWith(spec: string): Promise<string[]> {
  vi.resetModules();
  const { default: config } = await import("../../../playwright.config");
  return (config.projects ?? [])
    .filter(({ testMatch }) => [testMatch].flat().includes(spec))
    .map(({ name }) => name ?? "");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the project config of the fixture build", () => {
  it("refuses a query outside the organization of the request", () => {
    expect(overlayConfig.security).toEqual({ requestTenantGuard: "error" });
  });

  it("has a role for each of the two approvals of a request", () => {
    expect(overlayConfig.organizationRoles).toMatchObject({
      head: {
        base: "member",
        permissions: ["requests.approve", "requests.approve-department"],
      },
      finance: {
        base: "member",
        permissions: ["requests.approve", "requests.approve-finance"],
      },
    });
  });

  it("has one group of the menu", () => {
    expect(overlayConfig.navGroups).toEqual({
      settings: {
        label: { en: "Settings", pl: "Ustawienia" },
        icon: "settings",
        order: 90,
        items: ["audit-logs.list", "api-keys.list"],
      },
    });
  });
});

describe("the browser test of the requests fixture", () => {
  it("runs in core-auth on the fixture build", async () => {
    vi.stubEnv(
      "E2E_SERVER_ENTRY",
      ".e2e-build/.next/standalone/.e2e-build/server.js",
    );

    expect(await projectsWith(REQUESTS_SPEC)).toEqual(["core-auth"]);
  });

  it("does not run on the normal build, which has no requests", async () => {
    vi.stubEnv("E2E_SERVER_ENTRY", undefined);

    expect(await projectsWith("**/core-auth.spec.ts")).toEqual(["core-auth"]);
    expect(await projectsWith(REQUESTS_SPEC)).toEqual([]);
  });
});

describe("the browser test of the groups of the menu", () => {
  it("runs in multi-org on the fixture build", async () => {
    vi.stubEnv(
      "E2E_SERVER_ENTRY",
      ".e2e-build/.next/standalone/.e2e-build/server.js",
    );

    expect(await projectsWith(SIDEBAR_SPEC)).toEqual(["multi-org"]);
  });

  it("does not run on the normal build, which has no groups", async () => {
    vi.stubEnv("E2E_SERVER_ENTRY", undefined);

    expect(await projectsWith("**/multi-org.spec.ts")).toEqual(["multi-org"]);
    expect(await projectsWith(SIDEBAR_SPEC)).toEqual([]);
  });
});
