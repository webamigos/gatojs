import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.REDIS_URL = "";
});
vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";

async function statusesOf(
  count: number,
  path: string,
  address: string,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let call = 0; call < count; call += 1) {
    const response = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type":
            path === "/oauth2/token"
              ? "application/x-www-form-urlencoded"
              : "application/json",
          "x-forwarded-for": address,
        },
        body: path === "/oauth2/token" ? "grant_type=password" : "{}",
      }),
    );
    statuses.push(response.status);
  }
  return statuses;
}

beforeAll(async () => {
  (await auth.$context).rateLimit.enabled = true;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the limits of the OAuth endpoints for one address and minute", () => {
  it.each([
    ["/oauth2/token", 120, "198.51.100.21"],
    ["/oauth2/register", 30, "198.51.100.22"],
  ])("lets %s answer %i calls and refuses the next", async (path, max, ip) => {
    const allowed = await statusesOf(max, path, ip);

    expect(allowed.filter((status) => status !== 400)).toEqual([]);
    expect(await statusesOf(1, path, ip)).toEqual([429]);
  });

  it("counts every address on its own", async () => {
    await statusesOf(31, "/oauth2/register", "198.51.100.23");

    expect(await statusesOf(1, "/oauth2/register", "198.51.100.24")).toEqual([
      400,
    ]);
  });
});
