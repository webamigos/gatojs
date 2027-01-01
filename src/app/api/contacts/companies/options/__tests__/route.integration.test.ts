import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: { permissions: { "contacts.view": ["owner", "admin"] } },
    },
  },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

import {
  createWorld,
  SAVED_AT,
  seedCompany,
  signInAs,
  type World,
} from "@/features/contacts/__tests__/contacts-fixture";
import { prisma } from "@/shared/lib/prisma";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { GET } from "../route";

let world: World;
let northwind: string;

function get(search = ""): Promise<Response> {
  return GET(
    new Request(`http://localhost/api/contacts/companies/options${search}`),
  );
}

beforeEach(async () => {
  world = await createWorld();
  northwind = await seedCompany(world.orgA, "Northwind", {
    identifierValue: "ABC/1",
  });
  await seedCompany(world.orgA, "Contoso");
  await seedCompany(world.orgA, "Northwind Old", { archivedAt: SAVED_AT });
  await seedCompany(world.orgB, "Northwind B");
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/contacts/companies/options", () => {
  it("finds companies of the organization and reads in its scope", async () => {
    await signInAs(world.olga, world.orgA);

    const response = await get("?query=northwind");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      options: [{ value: northwind, label: "Northwind" }],
      hasMore: false,
    });
    expect(scopesOf("Company.findMany")).toEqual([world.orgA]);
  });

  it("finds a company by its number", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await (await get("?query=abc%2F1")).json()).toMatchObject({
      options: [{ value: northwind }],
    });
  });

  it.each(["", "?query=", "?query=%20", "?query=a%00b"])(
    "gives the first companies for the address %j",
    async (search) => {
      await signInAs(world.olga, world.orgA);

      const response = await get(search);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        options: [{ label: "Contoso" }, { label: "Northwind" }],
        hasMore: false,
      });
    },
  );

  it("does not take the organization from the address", async () => {
    await signInAs(world.olga, world.orgA);

    const response = await get(`?query=northwind&organizationId=${world.orgB}`);

    expect(await response.json()).toEqual({
      options: [{ value: northwind, label: "Northwind" }],
      hasMore: false,
    });
  });

  it("gives a superadmin in service mode only the companies of B", async () => {
    await signInAs(world.support, world.orgB);

    expect(await (await get()).json()).toMatchObject({
      options: [{ label: "Northwind B" }],
    });
  });

  it("answers 401 without a session and reads nothing", async () => {
    const response = await get("?query=northwind");

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(scopesOf("Company.findMany")).toEqual([]);
  });

  it("answers 403 to a member without the right to see companies", async () => {
    await signInAs(world.marek, world.orgA);

    const response = await get("?query=northwind");

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(scopesOf("Company.findMany")).toEqual([]);
  });

  it("answers 403 to a person of A whose session names B", async () => {
    await signInAs(world.olga, world.orgB);

    expect((await get()).status).toBe(403);
    expect(scopesOf("Company.findMany")).toEqual([]);
  });
});
