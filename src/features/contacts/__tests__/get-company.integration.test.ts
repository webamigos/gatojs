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

import { prisma } from "@/shared/lib/prisma";
import { getCompanyQuery } from "../services/queries/get-company-query";
import {
  createWorld,
  leaveOrganization,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("one company", () => {
  it("has its fields, its owner and the version of the record", async () => {
    const id = await seedCompany(world.orgA, "Northwind", {
      country: "PL",
      identifierType: "other",
      identifierValue: "ABC/1",
      street: "Portowa 1",
      postalCode: "81-350",
      city: "Gdynia",
      email: "office@northwind.example",
      emailDomain: "northwind.example",
      phone: "100",
      website: "https://northwind.example",
      ownerId: world.olga.id,
    });

    expect(await getCompanyQuery(id)).toStrictEqual({
      id,
      version: "2027-03-01T09:00:00.000Z",
      name: "Northwind",
      country: "PL",
      identifierType: "other",
      identifierValue: "ABC/1",
      street: "Portowa 1",
      postalCode: "81-350",
      city: "Gdynia",
      email: "office@northwind.example",
      phone: "100",
      website: "https://northwind.example",
      ownerId: world.olga.id,
      owner: { value: world.olga.id, label: "olga" },
      groupId: null,
      group: null,
      archivedAt: null,
      duplicateOf: null,
    });
  });

  it("has nothing in the place of what is not given", async () => {
    const id = await seedCompany(world.orgA, "Northwind");

    expect(await getCompanyQuery(id)).toStrictEqual({
      id,
      version: "2027-03-01T09:00:00.000Z",
      name: "Northwind",
      country: null,
      identifierType: null,
      identifierValue: null,
      street: null,
      postalCode: null,
      city: null,
      email: null,
      phone: null,
      website: null,
      ownerId: null,
      owner: null,
      groupId: null,
      group: null,
      archivedAt: null,
      duplicateOf: null,
    });
  });

  it("is shown from the archive with the better company", async () => {
    const better = await seedCompany(world.orgA, "Northwind Traders");
    const id = await seedCompany(world.orgA, "Northwind", {
      archivedAt: SAVED_AT,
      archivedById: world.olga.id,
      duplicateOfId: better,
    });

    expect(await getCompanyQuery(id)).toMatchObject({
      archivedAt: new Date("2027-03-01T09:00:00.000Z"),
      duplicateOf: { id: better, name: "Northwind Traders" },
    });
  });

  it("keeps the owner who left the organization", async () => {
    const id = await seedCompany(world.orgA, "Northwind", {
      ownerId: world.olga.id,
    });
    await leaveOrganization(world.olga, world.orgA);

    expect(await getCompanyQuery(id)).toMatchObject({
      owner: { value: world.olga.id, label: "olga" },
    });
  });
});

describe("a company that is not there", () => {
  it("belongs to another organization, active or archived", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");
    const old = await seedCompany(world.orgB, "Old", { archivedAt: SAVED_AT });

    expect(await getCompanyQuery(foreign)).toBeNull();
    expect(await getCompanyQuery(old)).toBeNull();
  });

  it.each([UNKNOWN_ID, "new", "", undefined as unknown as string])(
    "has the id %j",
    async (id) => {
      await seedCompany(world.orgA, "Northwind");

      expect(await getCompanyQuery(id)).toBeNull();
    },
  );
});

describe("a visitor without a session", () => {
  it("does not see a company", async () => {
    const id = await seedCompany(world.orgA, "Northwind");
    signOut();

    await expect(getCompanyQuery(id)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});
