import { afterAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: { permissions: { "contacts.view": ["owner"] } },
      quotes: { permissions: { "quotes.edit": ["owner", "member"] } },
    },
  },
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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { getNewCustomerQuery } from "../services/queries/get-new-customer-query";
import {
  createQuotesWorld,
  giveRole,
  linkPerson,
  PAGE_NOT_FOUND,
  signInAs,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

// WHY: without contacts.view a member sees only own companies and the people in them.
beforeEach(async () => {
  world = await createQuotesWorld();
  await withoutTenantScope("test seed", () =>
    prisma.company.updateMany({
      where: { id: world.own.northwind },
      data: { ownerId: world.marek.id },
    }),
  );
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

it("a member gets only a company and a person that they see", async () => {
  const { northwind, contoso, anna, ewa } = world.own;
  const ownCompany = { id: northwind, name: "Northwind" };
  const person = { id: anna, name: "Anna Nowak" };

  expect(
    await getNewCustomerQuery({ companyId: northwind, personId: anna }),
  ).toEqual({ company: ownCompany, person });
  expect(await getNewCustomerQuery({ personId: anna })).toEqual({
    company: null,
    person,
  });
  expect(await getNewCustomerQuery({ companyId: contoso })).toBeNull();
  expect(
    await getNewCustomerQuery({ companyId: contoso, personId: ewa }),
  ).toBeNull();
  expect(await getNewCustomerQuery({ personId: ewa })).toBeNull();
});

it("a person seen through an own company is not chosen with a company that is hidden", async () => {
  const { contoso, anna } = world.own;
  await linkPerson(world.orgA, contoso, anna);

  expect(
    await getNewCustomerQuery({ companyId: contoso, personId: anna }),
  ).toBeNull();
});

it("an owner gets every company", async () => {
  await signInAs(world.olga, world.orgA);

  expect(
    await getNewCustomerQuery({
      companyId: world.own.contoso,
      personId: world.own.ewa,
    }),
  ).toEqual({
    company: { id: world.own.contoso, name: "Contoso" },
    person: { id: world.own.ewa, name: "Ewa Adamska" },
  });
});

it("a person without the right to edit quotes finds nothing", async () => {
  await giveRole(world.marek, world.orgA, "admin");

  await expect(
    getNewCustomerQuery({ companyId: world.own.northwind }),
  ).rejects.toMatchObject(PAGE_NOT_FOUND);
});
