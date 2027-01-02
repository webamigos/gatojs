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
import { listPeopleQuery } from "../services/queries/list-people-query";
import {
  createWorld,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  type World,
} from "./contacts-fixture";
import { ERASED, linkPerson, seedPerson } from "./people-fixture";

let world: World;
let anna: string;

async function shownNames(input: unknown): Promise<(string | null)[]> {
  const { items } = await listPeopleQuery(input);
  return items.map(({ name }) => name);
}

beforeEach(async () => {
  world = await createWorld();
  await seedPerson(world.orgA, { firstName: "Zofia", lastName: "Nowak" });
  anna = await seedPerson(world.orgA, {
    firstName: "Anna",
    lastName: "Nowak",
    email: "office@north.example",
    phone: "555100",
  });
  await seedPerson(world.orgA, { firstName: "Celina" });
  await seedPerson(world.orgA, { firstName: "Beata" });
  await seedPerson(world.orgA, { firstName: "Ewa", lastName: "Ad_ams%ka" });
  await seedPerson(world.orgA, { lastName: "Kowalski" });
  await seedPerson(world.orgA, {
    firstName: "Old",
    lastName: "Nowak",
    archivedAt: SAVED_AT,
  });
  await seedPerson(world.orgB, { firstName: "Brave", lastName: "Nowak" });
  await seedPerson(world.orgB, { lastName: "Gone", archivedAt: SAVED_AT });
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of people", () => {
  it("shows the active people of the organization by last name, then first name", async () => {
    const page = await listPeopleQuery({});

    expect(page).toMatchObject({
      totalItems: 6,
      totalPages: 1,
      currentPage: 1,
      pageSize: 50,
    });
    expect(page.items.map(({ name }) => name)).toEqual([
      "Ewa Ad_ams%ka",
      "Kowalski",
      "Anna Nowak",
      "Zofia Nowak",
      "Beata",
      "Celina",
    ]);
    expect(page.items[2]).toStrictEqual({
      id: anna,
      name: "Anna Nowak",
      email: "office@north.example",
      phone: "555100",
      companies: [],
    });
  });

  it("can start from the last name, still with the empty ones at the end", async () => {
    expect(await shownNames({ sortBy: "name", sortDir: "desc" })).toEqual([
      "Zofia Nowak",
      "Anna Nowak",
      "Kowalski",
      "Ewa Ad_ams%ka",
      "Celina",
      "Beata",
    ]);
  });

  it("has the active companies of each person by name", async () => {
    const northwind = await seedCompany(world.orgA, "Northwind");
    const contoso = await seedCompany(world.orgA, "Contoso");
    const old = await seedCompany(world.orgA, "Alpine", {
      archivedAt: SAVED_AT,
    });
    for (const company of [northwind, old, contoso]) {
      await linkPerson(world.orgA, company, anna, "Accountant");
    }

    const { items } = await listPeopleQuery({});

    expect(items[2]?.companies).toStrictEqual([
      { id: contoso, name: "Contoso" },
      { id: northwind, name: "Northwind" },
    ]);
    expect(items[3]?.companies).toEqual([]);
  });

  it("works for a page, which reads only its own organization", async () => {
    const context = await getOrgContext();

    const page = await runInRequestOrganization(context, () =>
      listPeopleQuery({ search: "anna" }),
    );

    expect(page.items.map(({ id }) => id)).toEqual([anna]);
  });

  it("shows another organization only its own people", async () => {
    await signInAs(world.celina, world.orgB);

    expect(await listPeopleQuery({})).toMatchObject({
      totalItems: 1,
      items: [{ name: "Brave Nowak" }],
    });
  });

  it("shows only the archive, where a removed person has no data", async () => {
    await seedPerson(world.orgA, ERASED);

    expect(await listPeopleQuery({ archived: "true" })).toMatchObject({
      totalItems: 2,
      items: [
        { name: "Old Nowak" },
        { name: null, email: null, phone: null, companies: [] },
      ],
    });
    expect(await shownNames({ archived: "true", search: "anna" })).toEqual([]);
  });

  it("keeps equal people on one page each, also when one of them was saved meanwhile", async () => {
    await signInAs(world.celina, world.orgB);
    const ids: string[] = [];
    for (let made = 0; made < 30; made += 1) {
      ids.push(
        await seedPerson(world.orgB, { firstName: "Ewa", lastName: "Twin" }),
      );
    }
    const input = { search: "twin", pageSize: "25" };

    const first = await listPeopleQuery(input);
    const shown = first.items.map(({ id }) => id);
    // WHY: a change of an indexed column writes the row again at the end of the table.
    await withoutTenantScope("test: rows move in the table", () =>
      prisma.person.updateMany({
        where: { id: { in: shown } },
        data: { email: "moved@moved.example" },
      }),
    );
    const second = await listPeopleQuery({ ...input, page: "2" });

    expect(first).toMatchObject({ totalItems: 30, totalPages: 2 });
    expect(second.items).toHaveLength(5);
    expect([...shown, ...second.items.map(({ id }) => id)].toSorted()).toEqual(
      ids.toSorted(),
    );
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expect(listPeopleQuery({})).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});

describe("the search of people", () => {
  it.each([
    ["the last name", "NOWAK", ["Anna Nowak", "Zofia Nowak"]],
    ["the first name", "zof", ["Zofia Nowak"]],
    ["the email", "office@north", ["Anna Nowak"]],
    ["the first name, then the last one", "anna nowak", ["Anna Nowak"]],
    ["the last name, then the first one", "nowak anna", ["Anna Nowak"]],
    ["parts of words with more spaces", "  now   an  ", ["Anna Nowak"]],
    ["a name and an email", "anna north.example", ["Anna Nowak"]],
    ["a word that nobody has next to one that fits", "anna kowalski", []],
    ["a percent sign as text", "%", ["Ewa Ad_ams%ka"]],
    ["an underscore as text", "d_a", ["Ewa Ad_ams%ka"]],
    ["an underscore that is not there", "n_a", []],
    ["a backslash as text", "\\", []],
    ["the phone, which is not searched", "555100", []],
    ["a person of another organization", "Brave", []],
    ["an archived person", "Old", []],
  ])("reads %s", async (_name, search, names) => {
    const page = await listPeopleQuery({ search });

    expect(page.items.map(({ name }) => name)).toEqual(names);
    expect(page.totalItems).toBe(names.length);
  });
});
