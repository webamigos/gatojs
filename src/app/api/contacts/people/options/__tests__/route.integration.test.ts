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
import {
  linkPerson,
  seedPerson,
} from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { GET } from "../route";

let world: World;
let anna: string;

function get(search = ""): Promise<Response> {
  return GET(
    new Request(`http://localhost/api/contacts/people/options${search}`),
  );
}

beforeEach(async () => {
  world = await createWorld();
  anna = await seedPerson(world.orgA, {
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@northwind.example",
  });
  await seedPerson(world.orgA, { firstName: "Ewa", lastName: "Adamska" });
  await seedPerson(world.orgA, {
    firstName: "Old",
    lastName: "Nowak",
    archivedAt: SAVED_AT,
  });
  await seedPerson(world.orgB, { firstName: "Brave", lastName: "Nowak" });
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/contacts/people/options", () => {
  it("finds people of the organization and reads in its scope", async () => {
    await signInAs(world.olga, world.orgA);

    const response = await get("?query=nowak");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      options: [{ value: anna, label: "Anna Nowak" }],
      hasMore: false,
    });
    expect(scopesOf("Person.findMany")).toEqual([world.orgA]);
  });

  it("finds a person by the words in any order, or by the email", async () => {
    await signInAs(world.olga, world.orgA);

    for (const query of ["nowak%20anna", "anna%40north"]) {
      expect(await (await get(`?query=${query}`)).json()).toMatchObject({
        options: [{ value: anna }],
      });
    }
  });

  it.each(["", "?query=", "?query=%20", "?query=a%00b"])(
    "gives the first people for the address %j",
    async (search) => {
      await signInAs(world.olga, world.orgA);

      const response = await get(search);

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        options: [{ label: "Ewa Adamska" }, { label: "Anna Nowak" }],
        hasMore: false,
      });
    },
  );

  it("gives only the people of the company in the address", async () => {
    await signInAs(world.olga, world.orgA);
    const company = await seedCompany(world.orgA, "Northwind");
    await linkPerson(world.orgA, company, anna);

    expect(await (await get(`?companyId=${company}`)).json()).toEqual({
      options: [{ value: anna, label: "Anna Nowak" }],
      hasMore: false,
    });
    expect(await (await get(`?query=ewa&companyId=${company}`)).json()).toEqual(
      { options: [], hasMore: false },
    );
  });

  it("does not take the organization from the address", async () => {
    await signInAs(world.olga, world.orgA);

    const response = await get(`?query=nowak&organizationId=${world.orgB}`);

    expect(await response.json()).toEqual({
      options: [{ value: anna, label: "Anna Nowak" }],
      hasMore: false,
    });
  });

  it("gives a superadmin in service mode only the people of B", async () => {
    await signInAs(world.support, world.orgB);

    expect(await (await get()).json()).toMatchObject({
      options: [{ label: "Brave Nowak" }],
    });
  });

  it("answers 401 without a session and reads nothing", async () => {
    const response = await get("?query=nowak");

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(scopesOf("Person.findMany")).toEqual([]);
  });

  it("answers 403 to a member without the right to see people", async () => {
    await signInAs(world.marek, world.orgA);

    const response = await get("?query=nowak");

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(scopesOf("Person.findMany")).toEqual([]);
  });

  it("answers 403 to a person of A whose session names B", async () => {
    await signInAs(world.olga, world.orgB);

    expect((await get()).status).toBe(403);
    expect(scopesOf("Person.findMany")).toEqual([]);
  });
});
