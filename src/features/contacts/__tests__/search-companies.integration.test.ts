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
import { listOwnersQuery } from "../services/queries/list-owners-query";
import { searchCompaniesQuery } from "../services/queries/search-companies-query";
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

async function labels(search: string | undefined): Promise<string[]> {
  const { options } = await searchCompaniesQuery(search);
  return options.map(({ label }) => label);
}

async function seedMany(count: number): Promise<void> {
  for (let made = 0; made < count; made += 1) {
    await seedCompany(world.orgA, "Many");
  }
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("the search for a field of another module", () => {
  it("finds a company of the organization by its name or number", async () => {
    const id = await seedCompany(world.orgA, "Northwind Traders", {
      identifierValue: "ABC/1",
      city: "Gdynia",
      email: "office@north.example",
    });
    await seedCompany(world.orgA, "Contoso");
    await seedCompany(world.orgB, "Northwind B", { identifierValue: "ABC/1" });
    await seedCompany(world.orgA, "Northwind Old", {
      identifierValue: "ABC/1",
      archivedAt: SAVED_AT,
    });
    const found = {
      options: [{ value: id, label: "Northwind Traders" }],
      hasMore: false,
    };

    expect(await searchCompaniesQuery("WIND")).toStrictEqual(found);
    expect(await searchCompaniesQuery("abc/")).toStrictEqual(found);
  });

  it("does not search a city or an email", async () => {
    await seedCompany(world.orgA, "Northwind", {
      city: "Gdynia",
      email: "office@north.example",
    });

    expect(await labels("Gdynia")).toEqual([]);
    expect(await labels("office")).toEqual([]);
  });

  it("reads a percent sign and an underscore as text", async () => {
    await seedCompany(world.orgA, "Alpine 100% Wool");
    await seedCompany(world.orgA, "Beta 1000 Works");
    await seedCompany(world.orgA, "Contoso_Ltd");
    await seedCompany(world.orgA, "Photo Lab");

    expect(await labels("100%")).toEqual(["Alpine 100% Wool"]);
    expect(await labels("o_l")).toEqual(["Contoso_Ltd"]);
  });

  it("without a text gives the active companies by name", async () => {
    await seedCompany(world.orgA, "Northwind");
    await seedCompany(world.orgA, "Alpine");
    await seedCompany(world.orgA, "Contoso");
    await seedCompany(world.orgA, "Beta", { archivedAt: SAVED_AT });
    await seedCompany(world.orgB, "Brave");

    expect(await labels(undefined)).toEqual(["Alpine", "Contoso", "Northwind"]);
  });

  it("gives 20 and says that there are no more", async () => {
    await seedMany(20);

    const { options, hasMore } = await searchCompaniesQuery("many");

    expect(options).toHaveLength(20);
    expect(hasMore).toBe(false);
  });

  it("gives 20 of 21 and says that there are more", async () => {
    await seedMany(21);

    const { options, hasMore } = await searchCompaniesQuery("many");

    expect(options).toHaveLength(20);
    expect(hasMore).toBe(true);
  });
});

describe("the people who can look after a company", () => {
  it("are the members of the organization by name", async () => {
    expect(await listOwnersQuery()).toStrictEqual([
      { value: world.marek.id, label: "marek" },
      { value: world.olga.id, label: "olga" },
    ]);

    await signInAs(world.celina, world.orgB);

    expect(await listOwnersQuery()).toStrictEqual([
      { value: world.celina.id, label: "celina" },
    ]);
  });

  it("are not those who left", async () => {
    await seedCompany(world.orgA, "Northwind", { ownerId: world.olga.id });
    await leaveOrganization(world.olga, world.orgA);

    expect(await listOwnersQuery()).toStrictEqual([
      { value: world.marek.id, label: "marek" },
    ]);
  });
});

describe("a visitor without a session", () => {
  it("sees no company and no person", async () => {
    signOut();

    await expect(searchCompaniesQuery(undefined)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
    await expect(listOwnersQuery()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  });
});
