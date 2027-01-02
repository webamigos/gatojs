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

// WHY: a project that shows a person only own companies and their people changes these two definitions.
vi.mock("../services/company-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    companyScope: defineDataScope({
      model: "Company",
      everyRecord: "contacts.archive",
      own: ({ userId }) => ({ ownerId: userId }),
    }),
  };
});
vi.mock("../services/person-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    personScope: defineDataScope({
      model: "Person",
      everyRecord: "contacts.archive",
      own: ({ userId }) => ({
        companies: { some: { company: { ownerId: userId } } },
      }),
    }),
  };
});

import { prisma } from "@/shared/lib/prisma";
import { getPersonQuery } from "../services/queries/get-person-query";
import { listCompanyPeopleQuery } from "../services/queries/list-company-people-query";
import { listGroupsQuery } from "../services/queries/list-groups-query";
import { listPeopleQuery } from "../services/queries/list-people-query";
import { searchPeopleQuery } from "../services/queries/search-people-query";
import {
  createWorld,
  SAVED_AT,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { linkPerson, seedGroup, seedPerson } from "./people-fixture";

let world: World;
let ownCompany: string;
let companyOfOlga: string;
let shared: string;
let ofOlga: string;
let ofNobody: string;

beforeEach(async () => {
  world = await createWorld();
  ownCompany = await seedCompany(world.orgA, "Own", {
    ownerId: world.marek.id,
  });
  companyOfOlga = await seedCompany(world.orgA, "Of Olga", {
    ownerId: world.olga.id,
  });
  shared = await seedPerson(world.orgA, { lastName: "Shared" });
  ofOlga = await seedPerson(world.orgA, { lastName: "Of Olga" });
  ofNobody = await seedPerson(world.orgA, { lastName: "Of nobody" });
  const old = { archivedAt: SAVED_AT };
  const oldShared = await seedPerson(world.orgA, { lastName: "Old", ...old });
  const oldOfOlga = await seedPerson(world.orgA, { lastName: "Gone", ...old });
  await linkPerson(world.orgA, ownCompany, shared, "Accountant");
  await linkPerson(world.orgA, companyOfOlga, shared, "Director");
  await linkPerson(world.orgA, companyOfOlga, ofOlga);
  await linkPerson(world.orgA, ownCompany, oldShared);
  await linkPerson(world.orgA, companyOfOlga, oldOfOlga);
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that shows a member only people of own companies", () => {
  it("narrows the list, its count, the companies of a row and the archive", async () => {
    expect(await listPeopleQuery({})).toMatchObject({
      totalItems: 1,
      items: [{ id: shared, companies: [{ id: ownCompany, name: "Own" }] }],
    });
    expect((await listPeopleQuery({})).items[0]?.companies).toHaveLength(1);
    expect(await listPeopleQuery({ archived: "true" })).toMatchObject({
      totalItems: 1,
      items: [{ name: "Old" }],
    });
  });

  it("narrows the search", async () => {
    expect(await listPeopleQuery({ search: "of" })).toMatchObject({
      totalItems: 0,
      items: [],
    });
    expect(await searchPeopleQuery("of")).toEqual({
      options: [],
      hasMore: false,
    });
    expect(await searchPeopleQuery(undefined)).toEqual({
      options: [{ value: shared, label: "Shared" }],
      hasMore: false,
    });
  });

  it("hides other people, and the other companies of an own one", async () => {
    expect(await getPersonQuery(ofOlga)).toBeNull();
    expect(await getPersonQuery(ofNobody)).toBeNull();
    expect((await getPersonQuery(shared))?.companies).toStrictEqual([
      {
        id: ownCompany,
        name: "Own",
        jobTitle: "Accountant",
        isPrimary: false,
      },
    ]);
  });

  it("hides the people of somebody else's company", async () => {
    expect(await listCompanyPeopleQuery(companyOfOlga)).toEqual([]);
    expect(await listCompanyPeopleQuery(ownCompany)).toMatchObject([
      { id: shared },
    ]);
  });

  it("counts in a group only own companies", async () => {
    const groupId = await seedGroup(world.orgA, "Wholesale");
    const retail = await seedGroup(world.orgA, "Retail");
    for (const [name, ownerId] of [
      ["Second", world.marek.id],
      ["Third", world.olga.id],
      ["Fourth", null],
    ] as const) {
      await seedCompany(world.orgA, name, { ownerId, groupId });
    }
    await seedCompany(world.orgA, "Old", {
      ownerId: world.marek.id,
      groupId,
      archivedAt: SAVED_AT,
    });
    await seedCompany(world.orgA, "Fifth", {
      ownerId: world.olga.id,
      groupId: retail,
    });

    expect(await listGroupsQuery()).toStrictEqual([
      { id: retail, name: "Retail", companyCount: 0 },
      { id: groupId, name: "Wholesale", companyCount: 2 },
    ]);

    await signInAs(world.olga, world.orgA);

    expect(await listGroupsQuery()).toStrictEqual([
      { id: retail, name: "Retail", companyCount: 1 },
      { id: groupId, name: "Wholesale", companyCount: 4 },
    ]);
  });

  it("shows an owner of the organization everybody", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await listPeopleQuery({})).toMatchObject({ totalItems: 3 });
    expect((await getPersonQuery(shared))?.companies).toHaveLength(2);
    expect(await listCompanyPeopleQuery(companyOfOlga)).toHaveLength(2);
  });
});
