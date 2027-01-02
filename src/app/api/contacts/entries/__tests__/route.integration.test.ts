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
  seedCompany,
  signInAs,
  type World,
} from "@/features/contacts/__tests__/contacts-fixture";
import { seedEntry } from "@/features/contacts/__tests__/entries-fixture";
import { seedPerson } from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { GET } from "../route";

const NOTHING = { entries: [], nextCursor: null };

let world: World;
let northwind: string;
let anna: string;
let entry: string;
let foreignCompany: string;

function get(search = ""): Promise<Response> {
  return GET(new Request(`http://localhost/api/contacts/entries${search}`));
}

beforeEach(async () => {
  world = await createWorld();
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, { firstName: "Anna" });
  entry = await seedEntry(world.orgA, {
    companyId: northwind,
    personId: anna,
    occurredAt: new Date("2027-02-20T12:00:00.000Z"),
  });
  foreignCompany = await seedCompany(world.orgB, "Foreign");
  await seedEntry(world.orgB, { text: "Secret", companyId: foreignCompany });
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/contacts/entries", () => {
  it("gives the history of a company or a person in the scope of the organization", async () => {
    await signInAs(world.olga, world.orgA);

    for (const search of [`?companyId=${northwind}`, `?personId=${anna}`]) {
      seenQueries.length = 0;
      const response = await get(search);

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toEqual({
        entries: [
          {
            id: entry,
            version: "2027-03-01T09:00:00.000Z",
            kind: "note",
            text: "Asked for a quote",
            occurredAt: "2027-02-20T12:00:00.000Z",
            authorName: "marek",
            canChange: true,
            company: { id: northwind, name: "Northwind" },
            person: { id: anna, name: "Anna" },
          },
        ],
        nextCursor: null,
      });
      expect(scopesOf("ContactEntry.findMany")).toEqual([world.orgA]);
    }
  });

  it("gives what is older than the cursor", async () => {
    await signInAs(world.olga, world.orgA);
    const before = (moment: string) =>
      get(
        `?companyId=${northwind}&cursor=${moment}_ffffffff-ffff-7fff-bfff-ffffffffffff`,
      );

    expect(
      await (await before("2027-02-21T00:00:00.000Z")).json(),
    ).toMatchObject({ entries: [{ id: entry }] });
    expect(await (await before("2027-02-19T00:00:00.000Z")).json()).toEqual(
      NOTHING,
    );
  });

  it("gives an empty page for a wrong address", async () => {
    await signInAs(world.olga, world.orgA);

    for (const search of [
      "",
      "?companyId=x",
      `?companyId=${northwind}&personId=${anna}`,
      `?companyId=${northwind}&cursor=x`,
      `?companyId=${northwind}&organizationId=${world.orgB}`,
      `?companyId=${foreignCompany}`,
    ]) {
      const response = await get(search);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(NOTHING);
    }
  });

  it("gives a superadmin in service mode only the history of B", async () => {
    await signInAs(world.support, world.orgB);

    expect(
      await (await get(`?companyId=${foreignCompany}`)).json(),
    ).toMatchObject({ entries: [{ text: "Secret" }] });
    expect(await (await get(`?companyId=${northwind}`)).json()).toEqual(
      NOTHING,
    );
  });

  it("answers 401 without a session and reads nothing", async () => {
    const response = await get(`?companyId=${northwind}`);

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "unauthorized" });
    expect(scopesOf("ContactEntry.findMany")).toEqual([]);
  });

  it("answers 403 to a member without the right to see contacts", async () => {
    await signInAs(world.marek, world.orgA);

    const response = await get(`?companyId=${northwind}`);

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(scopesOf("ContactEntry.findMany")).toEqual([]);
  });

  it("answers 403 to a person of A whose session names B", async () => {
    await signInAs(world.olga, world.orgB);

    expect((await get(`?companyId=${foreignCompany}`)).status).toBe(403);
    expect(scopesOf("ContactEntry.findMany")).toEqual([]);
  });
});
