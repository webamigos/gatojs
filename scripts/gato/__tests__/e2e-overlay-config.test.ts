// @vitest-environment node
import { describe, expect, it } from "vitest";
import overlayConfig from "../e2e/overlay/src/gato.config";
import { listedE2eTests } from "./listed-e2e-tests";

const FIXTURE_BUILD = {
  E2E_SERVER_ENTRY: ".e2e-build/.next/standalone/.e2e-build/server.js",
};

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
    const listed = await listedE2eTests([], FIXTURE_BUILD);

    expect(listed.filter((line) => line.includes("requests"))).toEqual([
      "core-auth: gato/requests.spec.ts",
    ]);
  });

  it("does not run on the normal build, which has no requests", async () => {
    const listed = await listedE2eTests([]);

    expect(listed).toContain("core-auth: core-auth.spec.ts");
    expect(listed.filter((line) => line.includes("requests"))).toEqual([]);
  });
});

describe("the browser test of the groups of the menu", () => {
  it("runs in multi-org on the fixture build", async () => {
    const listed = await listedE2eTests([], FIXTURE_BUILD);

    expect(listed.filter((line) => line.includes("sidebar-groups"))).toEqual([
      "multi-org: gato/sidebar-groups.spec.ts",
    ]);
  });

  it("does not run on the normal build, which has no groups", async () => {
    const listed = await listedE2eTests([]);

    expect(listed).toContain("multi-org: multi-org.spec.ts");
    expect(listed.filter((line) => line.includes("sidebar-groups"))).toEqual(
      [],
    );
  });
});
