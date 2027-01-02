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

// WHY: a project can narrow people by its own rule, whoever looks after the company.
vi.mock("../services/person-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    personScope: defineDataScope({
      model: "Person",
      everyRecord: "contacts.archive",
      own: () => ({ phone: "public" }),
    }),
  };
});

import { prisma } from "@/shared/lib/prisma";
import { listCompanyPeopleQuery } from "../services/queries/list-company-people-query";
import {
  createWorld,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { linkPerson, seedPerson } from "./people-fixture";

let world: World;
let company: string;
let open: string;
let hidden: string;

beforeEach(async () => {
  world = await createWorld();
  company = await seedCompany(world.orgA, "Northwind");
  open = await seedPerson(world.orgA, { lastName: "Open", phone: "public" });
  hidden = await seedPerson(world.orgA, { lastName: "Hidden" });
  await linkPerson(world.orgA, company, open);
  await linkPerson(world.orgA, company, hidden);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that hides some people", () => {
  it("does not show them to a member in a company either", async () => {
    await signInAs(world.marek, world.orgA);

    expect(await listCompanyPeopleQuery(company)).toMatchObject([{ id: open }]);
    expect(await listCompanyPeopleQuery(company)).toHaveLength(1);
  });

  it("shows them to an owner", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await listCompanyPeopleQuery(company)).toMatchObject([
      { id: hidden },
      { id: open },
    ]);
  });
});
