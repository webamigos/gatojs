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
import { getNewCustomerQuery } from "../services/queries/get-new-customer-query";
import { archivePerson, removePersonalData } from "./private-fixture";
import {
  archiveCompany,
  createQuotesWorld,
  linkPerson,
  REDIRECT_TO_SIGN_IN,
  seedPerson,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

function northwind() {
  return { id: world.own.northwind, name: "Northwind" };
}

function anna() {
  return { id: world.own.anna, name: "Anna Nowak" };
}

beforeEach(async () => {
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the customer from the address of a new quote", () => {
  it("is a company with a person who is linked to it", async () => {
    expect(
      await getNewCustomerQuery({
        companyId: world.own.northwind,
        personId: world.own.anna,
      }),
    ).toStrictEqual({ company: northwind(), person: anna() });
  });

  it("is a company alone", async () => {
    expect(
      await getNewCustomerQuery({ companyId: world.own.northwind }),
    ).toStrictEqual({ company: northwind(), person: null });
  });

  it("is a private person when there is no company", async () => {
    expect(
      await getNewCustomerQuery({ personId: world.own.anna }),
    ).toStrictEqual({ company: null, person: anna() });
  });

  it("can be a private person with one name", async () => {
    const personId = await seedPerson(world.orgA, { firstName: "Ola" });

    expect(await getNewCustomerQuery({ personId })).toStrictEqual({
      company: null,
      person: { id: personId, name: "Ola" },
    });
  });

  it.each([
    [undefined],
    [null],
    [{}],
    ["companyId"],
    [{ company: "1", search: "Northwind" }],
  ])("is nobody for %j", async (input) => {
    expect(await getNewCustomerQuery(input)).toBeNull();
  });
});

describe("a company that cannot be the customer", () => {
  it("gives nobody, also with a right person", async () => {
    const { northwind: companyId, anna: personId } = world.own;
    await linkPerson(world.orgA, world.own.contoso, personId);
    await archiveCompany(world.own.contoso);

    for (const wrong of [
      world.foreign.northwind,
      world.own.contoso,
      UNKNOWN_ID,
      "northwind",
      [companyId],
      [companyId, companyId],
    ]) {
      expect(await getNewCustomerQuery({ companyId: wrong })).toBeNull();
      expect(
        await getNewCustomerQuery({ companyId: wrong, personId }),
      ).toBeNull();
    }
  });
});

describe("a person who cannot be the customer", () => {
  it("leaves a right company without a person, and alone gives nobody", async () => {
    const { northwind: companyId, anna: personId } = world.own;
    const archived = await seedPerson(world.orgA, { lastName: "Old" });
    const erased = await seedPerson(world.orgA, { lastName: "Gone" });
    await linkPerson(world.orgA, companyId, archived);
    await linkPerson(world.orgA, companyId, erased);
    await archivePerson(archived);
    await removePersonalData(erased);

    for (const wrong of [
      world.foreign.anna,
      archived,
      erased,
      UNKNOWN_ID,
      "anna",
      [personId],
      [personId, personId],
    ]) {
      expect(
        await getNewCustomerQuery({ companyId, personId: wrong }),
      ).toStrictEqual({ company: northwind(), person: null });
      expect(await getNewCustomerQuery({ personId: wrong })).toBeNull();
    }
  });

  it("is not linked to the company", async () => {
    expect(
      await getNewCustomerQuery({
        companyId: world.own.northwind,
        personId: world.own.ewa,
      }),
    ).toStrictEqual({ company: northwind(), person: null });
  });
});

it("a visitor without a session is sent to sign in", async () => {
  signOut();

  await expect(
    getNewCustomerQuery({ companyId: world.own.northwind }),
  ).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
});
