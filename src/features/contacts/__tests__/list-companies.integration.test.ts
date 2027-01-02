import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { listCompaniesQuery } from "../services/queries/list-companies-query";
import {
  createWorld,
  leaveOrganization,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  type World,
} from "./contacts-fixture";

let world: World;
let northwind: string;

async function shownNames(input: unknown): Promise<string[]> {
  const { items } = await listCompaniesQuery(input);
  return items.map(({ name }) => name);
}

beforeEach(async () => {
  world = await createWorld();
  northwind = await seedCompany(world.orgA, "Northwind Traders", {
    city: "Gdynia",
    identifierType: "other",
    identifierValue: "1234563218",
    email: "office@north.example",
    street: "Portowa 1",
    phone: "555100",
    ownerId: world.marek.id,
  });
  await seedCompany(world.orgA, "Contoso_Ltd", {
    city: "Sopot",
    identifierType: "other",
    identifierValue: "ABC/1",
    ownerId: world.olga.id,
  });
  await seedCompany(world.orgA, "Photo Lab");
  await seedCompany(world.orgA, "Alpine 100% Wool");
  await seedCompany(world.orgA, "Fabrikam", { city: "Kraków" });
  await seedCompany(world.orgA, "Beta 1000 Works");
  await seedCompany(world.orgA, "Old Gdynia", {
    archivedAt: SAVED_AT,
    archivedById: world.olga.id,
  });
  await seedCompany(world.orgB, "Brave Gdynia", {
    city: "Gdynia",
    ownerId: world.celina.id,
  });
  await seedCompany(world.orgB, "Brave Old", { archivedAt: SAVED_AT });
  await signInAs(world.marek, world.orgA);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of companies", () => {
  it("shows the active companies of the organization by name", async () => {
    const page = await listCompaniesQuery({});

    expect(page).toMatchObject({
      totalItems: 6,
      totalPages: 1,
      currentPage: 1,
      pageSize: 50,
    });
    expect(page.items.map(({ name }) => name)).toEqual([
      "Alpine 100% Wool",
      "Beta 1000 Works",
      "Contoso_Ltd",
      "Fabrikam",
      "Northwind Traders",
      "Photo Lab",
    ]);
    expect(page.items[4]).toStrictEqual({
      id: northwind,
      name: "Northwind Traders",
      identifierValue: "1234563218",
      city: "Gdynia",
      groupName: null,
      ownerName: "marek",
    });
    expect(page.items[5]).toStrictEqual({
      id: expect.any(String),
      name: "Photo Lab",
      identifierValue: null,
      city: null,
      groupName: null,
      ownerName: null,
    });
  });

  it("works for a page, which reads only its own organization", async () => {
    const context = await getOrgContext();

    const page = await runInRequestOrganization(context, () =>
      listCompaniesQuery({ search: "gdynia" }),
    );

    expect(page.items.map(({ id }) => id)).toEqual([northwind]);
  });

  it("shows another organization only its own company", async () => {
    await signInAs(world.celina, world.orgB);

    expect(await listCompaniesQuery({})).toMatchObject({
      totalItems: 1,
      items: [{ name: "Brave Gdynia", ownerName: "celina" }],
    });
  });

  it("keeps the name of an owner who left the organization", async () => {
    await leaveOrganization(world.marek, world.orgA);
    await signInAs(world.olga, world.orgA);

    expect(await listCompaniesQuery({ search: "Northwind" })).toMatchObject({
      items: [{ ownerName: "marek" }],
    });
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expect(listCompaniesQuery({})).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});

describe("the order of companies", () => {
  it("can start from the last name", async () => {
    expect(await shownNames({ sortBy: "name", sortDir: "desc" })).toEqual([
      "Photo Lab",
      "Northwind Traders",
      "Fabrikam",
      "Contoso_Ltd",
      "Beta 1000 Works",
      "Alpine 100% Wool",
    ]);
  });

  it.each([
    ["asc", ["Northwind Traders", "Fabrikam", "Contoso_Ltd"]],
    ["desc", ["Contoso_Ltd", "Fabrikam", "Northwind Traders"]],
  ])(
    "by city %s has the companies without a city at the end",
    async (sortDir, withCity) => {
      const names = await shownNames({ sortBy: "city", sortDir });

      expect(names.slice(0, 3)).toEqual(withCity);
      expect(names.slice(3).toSorted()).toEqual([
        "Alpine 100% Wool",
        "Beta 1000 Works",
        "Photo Lab",
      ]);
    },
  );

  it.each(["name", "city"])(
    "by %s keeps equal companies on one page each, also when one of them was saved meanwhile",
    async (sortBy) => {
      await signInAs(world.celina, world.orgB);
      const ids: string[] = [];
      for (let made = 0; made < 30; made += 1) {
        ids.push(
          await seedCompany(world.orgB, "Twin", { identifierValue: "twin" }),
        );
      }
      const input = { search: "twin", sortBy, pageSize: "25" };

      const first = await listCompaniesQuery(input);
      const shown = first.items.map(({ id }) => id);
      // WHY: a change of an indexed column writes the row again at the end of the table.
      await withoutTenantScope("test: rows move in the table", () =>
        prisma.company.updateMany({
          where: { id: { in: shown } },
          data: { emailDomain: "moved.example" },
        }),
      );
      const second = await listCompaniesQuery({ ...input, page: "2" });

      expect(first).toMatchObject({ totalItems: 30, totalPages: 2 });
      expect(second.items).toHaveLength(5);
      expect(
        [...shown, ...second.items.map(({ id }) => id)].toSorted(),
      ).toEqual(ids.toSorted());
    },
  );

  it("shows the last page for a page past the end", async () => {
    for (let made = 0; made < 24; made += 1) {
      await seedCompany(world.orgA, "Zulu");
    }

    expect(
      await listCompaniesQuery({ page: "9", pageSize: "25" }),
    ).toMatchObject({
      totalItems: 30,
      totalPages: 2,
      currentPage: 2,
      items: [
        { name: "Zulu" },
        { name: "Zulu" },
        { name: "Zulu" },
        { name: "Zulu" },
        { name: "Zulu" },
      ],
    });
  });
});

describe("the search of companies", () => {
  it.each([
    ["the name", "WIND", ["Northwind Traders"]],
    ["the number", "456321", ["Northwind Traders"]],
    ["the number with a slash", "abc/1", ["Contoso_Ltd"]],
    ["the city", "gdyn", ["Northwind Traders"]],
    ["the email", "office@north", ["Northwind Traders"]],
    ["a percent sign as text", "100%", ["Alpine 100% Wool"]],
    ["an underscore as text", "o_l", ["Contoso_Ltd"]],
    ["the street, which is not searched", "Portowa", []],
    ["the phone, which is not searched", "555100", []],
    ["the owner, who is not searched", "marek", []],
    ["a company of another organization", "Brave", []],
    ["an archived company", "Old", []],
  ])("reads %s", async (_name, search, names) => {
    const page = await listCompaniesQuery({ search });

    expect(page.items.map(({ name }) => name)).toEqual(names);
    expect(page.totalItems).toBe(names.length);
  });
});

describe("the filters of companies", () => {
  it("show the companies of one owner", async () => {
    expect(await shownNames({ ownerId: world.marek.id })).toEqual([
      "Northwind Traders",
    ]);
    expect(await shownNames({ ownerId: world.olga.id })).toEqual([
      "Contoso_Ltd",
    ]);
    expect(
      await shownNames({ ownerId: world.olga.id, search: "Northwind" }),
    ).toEqual([]);
  });

  it("show nothing for an owner of another organization", async () => {
    expect(
      await listCompaniesQuery({ ownerId: world.celina.id }),
    ).toMatchObject({ items: [], totalItems: 0 });
  });

  it.each(["somebody", ""])("leave out the wrong owner %j", async (ownerId) => {
    expect(await listCompaniesQuery({ ownerId })).toMatchObject({
      totalItems: 6,
    });
  });

  it("show only the archive of the organization", async () => {
    expect(await listCompaniesQuery({ archived: "true" })).toMatchObject({
      totalItems: 1,
      items: [{ name: "Old Gdynia" }],
    });
    expect(await shownNames({ archived: "true", search: "wind" })).toEqual([]);
  });
});
