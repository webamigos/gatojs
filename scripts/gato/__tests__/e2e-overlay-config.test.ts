// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import overlayConfig from "../e2e/overlay/src/gato.config";

const REQUESTS_SPEC = "**/gato/requests.spec.ts";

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
