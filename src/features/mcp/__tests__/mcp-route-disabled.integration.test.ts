import { afterAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.REDIS_URL = "";
});
vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: {
        ...optionalModulesOff("jobs", "webhooks"),
        mcp: { enabled: false },
      },
    },
  };
});

vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { loadRoute, requestTo } from "./mcp-route-fixture";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the endpoint of a project that disabled the mcp module", () => {
  it.each(["POST", "GET", "DELETE", "OPTIONS"] as const)(
    "answers 404 to %s, with and without a token",
    async (method) => {
      const route = await loadRoute();

      for (const request of [
        requestTo(method),
        requestTo(method, { token: "any" }),
        requestTo(method, { headers: { origin: "https://evil.example" } }),
      ]) {
        const response = await route[method](request);
        expect(response.status).toBe(404);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(response.headers.has("www-authenticate")).toBe(false);
        expect(await response.text()).toBe("");
      }
    },
  );
});
