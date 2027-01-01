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

// WHY: a project that shows a person only own companies changes this one definition.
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

import { prisma } from "@/shared/lib/prisma";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import { getCompanyQuery } from "../services/queries/get-company-query";
import { listCompaniesQuery } from "../services/queries/list-companies-query";
import { searchCompaniesQuery } from "../services/queries/search-companies-query";
import {
  createWorld,
  NOT_FOUND,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";

let world: World;
let own: string;
let ofOlga: string;

beforeEach(async () => {
  world = await createWorld();
  own = await seedCompany(world.orgA, "Own", { ownerId: world.marek.id });
  ofOlga = await seedCompany(world.orgA, "Of Olga", {
    ownerId: world.olga.id,
  });
  await seedCompany(world.orgA, "Of nobody");
  await seedCompany(world.orgA, "Old own", {
    ownerId: world.marek.id,
    archivedAt: SAVED_AT,
  });
  await seedCompany(world.orgA, "Old of Olga", {
    ownerId: world.olga.id,
    archivedAt: SAVED_AT,
  });
  await seedCompany(world.orgB, "Own in B", { ownerId: world.marek.id });
  await signInAs(world.marek, world.orgA);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that shows a member only own companies", () => {
  it("narrows the list, its count and the archive", async () => {
    expect(await listCompaniesQuery({})).toMatchObject({
      totalItems: 1,
      items: [{ id: own }],
    });
    expect(await listCompaniesQuery({ archived: "true" })).toMatchObject({
      totalItems: 1,
      items: [{ name: "Old own" }],
    });
  });

  it("narrows the search and the filter by an owner", async () => {
    expect(await listCompaniesQuery({ search: "O" })).toMatchObject({
      totalItems: 1,
      items: [{ id: own }],
    });
    expect(await listCompaniesQuery({ ownerId: world.olga.id })).toMatchObject({
      totalItems: 0,
      items: [],
    });
    expect(await searchCompaniesQuery(undefined)).toEqual({
      options: [{ value: own, label: "Own" }],
      hasMore: false,
    });
    expect(await searchCompaniesQuery("Of")).toEqual({
      options: [],
      hasMore: false,
    });
  });

  it("hides and locks the company of somebody else", async () => {
    expect(await getCompanyQuery(ofOlga)).toBeNull();
    expect(await getCompanyQuery(own)).toMatchObject({ name: "Own" });
    expect(
      await updateCompanyCommand({
        id: ofOlga,
        version: SAVED_VERSION,
        city: "Sopot",
      }),
    ).toEqual(NOT_FOUND);
  });

  it("leaves out the better company of somebody else", async () => {
    const duplicate = await seedCompany(world.orgA, "Duplicate", {
      ownerId: world.marek.id,
      archivedAt: SAVED_AT,
      duplicateOfId: ofOlga,
    });

    expect(await getCompanyQuery(duplicate)).toMatchObject({
      name: "Duplicate",
      duplicateOf: null,
    });

    await signInAs(world.olga, world.orgA);

    expect(await getCompanyQuery(duplicate)).toMatchObject({
      name: "Duplicate",
      duplicateOf: { id: ofOlga, name: "Of Olga" },
    });
  });

  it("names the better company that is also own", async () => {
    const duplicate = await seedCompany(world.orgA, "Duplicate", {
      ownerId: world.marek.id,
      archivedAt: SAVED_AT,
      duplicateOfId: own,
    });

    expect(await getCompanyQuery(duplicate)).toMatchObject({
      name: "Duplicate",
      duplicateOf: { id: own, name: "Own" },
    });
  });

  it("shows an owner of the organization every company", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await listCompaniesQuery({})).toMatchObject({ totalItems: 3 });
    expect(await getCompanyQuery(own)).toMatchObject({ name: "Own" });
  });
});
