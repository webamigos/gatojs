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

import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { requireCompany, requirePersonOfCompany } from "../api";
import { searchPeopleQuery } from "../services/queries/search-people-query";
import {
  createWorld,
  SAVED_AT,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import { ANNA, ERASED, linkPerson, seedPerson } from "./people-fixture";

let world: World;
let northwind: string;
let contoso: string;
let anna: string;

async function asked<T>(
  ask: (tx: DataScopeClient, context: OrgContext) => Promise<T>,
): Promise<T> {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => ask(tx, context)),
  );
}

function personOf(personId: string, companyId: string) {
  return asked((tx, context) =>
    requirePersonOfCompany(tx, context, { personId, companyId }),
  );
}

beforeEach(async () => {
  world = await createWorld();
  northwind = await seedCompany(world.orgA, "Northwind");
  contoso = await seedCompany(world.orgA, "Contoso");
  anna = await seedPerson(world.orgA, ANNA);
  await linkPerson(world.orgA, northwind, anna);
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a person of a company that another module points at", () => {
  it("is given when the two are linked", async () => {
    expect(await personOf(anna, northwind)).toMatchObject({
      id: anna,
      name: "Anna Nowak",
    });
  });

  it("is refused for another company, an unknown one and one of B", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");

    for (const company of [contoso, UNKNOWN_ID, foreign]) {
      await expect(personOf(anna, company)).rejects.toMatchObject({
        name: "DomainError",
        code: "contacts.person-not-linked",
      });
    }
  });

  it("is not found when it is archived or belongs to B, also when linked", async () => {
    const archived = await seedPerson(world.orgA, {
      lastName: "Old",
      archivedAt: SAVED_AT,
    });
    await linkPerson(world.orgA, northwind, archived);
    const foreignCompany = await seedCompany(world.orgB, "Foreign");
    const foreign = await seedPerson(world.orgB, { lastName: "Brave" });
    await linkPerson(world.orgB, foreignCompany, foreign);

    await expect(personOf(archived, northwind)).rejects.toMatchObject({
      code: "contacts.person-not-found",
    });
    await expect(personOf(foreign, foreignCompany)).rejects.toMatchObject({
      code: "contacts.person-not-found",
    });
  });

  it("is refused with its own code when the data was removed", async () => {
    const erased = await seedPerson(world.orgA, ERASED);

    await expect(personOf(erased, northwind)).rejects.toMatchObject({
      code: "contacts.person-erased",
    });
  });
});

describe("an archived company of a saved record", () => {
  it("is given only when the record may keep it", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });

    expect(
      await asked((tx, context) =>
        requireCompany(tx, context, archived, { mayBeArchived: true }),
      ),
    ).toMatchObject({ id: archived, name: "Old" });
    for (const options of [{ mayBeArchived: false }, {}, undefined]) {
      await expect(
        asked((tx, context) => requireCompany(tx, context, archived, options)),
      ).rejects.toMatchObject({ code: "contacts.company-not-found" });
    }
  });

  it("is never one of B", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign", {
      archivedAt: SAVED_AT,
    });

    await expect(
      asked((tx, context) =>
        requireCompany(tx, context, foreign, { mayBeArchived: true }),
      ),
    ).rejects.toMatchObject({ code: "contacts.company-not-found" });
  });
});

describe("the search of people in one company", () => {
  it("gives only its active people", async () => {
    const ewa = await seedPerson(world.orgA, {
      firstName: "Ewa",
      lastName: "Nowak",
    });
    await linkPerson(world.orgA, contoso, ewa);
    const archived = await seedPerson(world.orgA, {
      lastName: "Nowak",
      archivedAt: SAVED_AT,
    });
    await linkPerson(world.orgA, northwind, archived);

    expect(await searchPeopleQuery("nowak", northwind)).toEqual({
      options: [{ value: anna, label: "Anna Nowak" }],
      hasMore: false,
    });
    expect(await searchPeopleQuery(undefined, contoso)).toMatchObject({
      options: [{ value: ewa }],
    });
    expect(await searchPeopleQuery("ewa", northwind)).toMatchObject({
      options: [],
    });
  });

  it("gives nobody for a company of B", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");
    const brave = await seedPerson(world.orgB, { lastName: "Brave" });
    await linkPerson(world.orgB, foreign, brave);

    expect(await searchPeopleQuery(undefined, foreign)).toMatchObject({
      options: [],
    });
  });
});
