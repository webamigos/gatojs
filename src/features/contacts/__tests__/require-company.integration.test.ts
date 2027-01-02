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
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { requireCompany } from "../api";
import {
  createWorld,
  SAVED_AT,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";

const COMPANY_NOT_FOUND = {
  name: "DomainError",
  code: "contacts.company-not-found",
};

let world: World;
let company: string;

async function required(id: string) {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => requireCompany(tx, context, id)),
  );
}

beforeEach(async () => {
  world = await createWorld();
  company = await seedCompany(world.orgA, "Northwind", {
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
  await signInAs(world.marek, world.orgA);
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("a company that another module points at", () => {
  it("is given with its data and nothing more", async () => {
    expect(await required(company)).toStrictEqual({
      id: company,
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
      groupId: null,
    });
  });

  it("must not be archived", async () => {
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });

    await expect(required(archived)).rejects.toMatchObject(COMPANY_NOT_FOUND);
  });

  it("must belong to the organization", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");

    await expect(required(foreign)).rejects.toMatchObject(COMPANY_NOT_FOUND);

    await signInAs(world.celina, world.orgB);

    await expect(required(company)).rejects.toMatchObject(COMPANY_NOT_FOUND);
    expect(await required(foreign)).toMatchObject({ name: "Foreign" });
  });

  it.each([
    UNKNOWN_ID,
    "Northwind",
    "",
    undefined as unknown as string,
    { not: null } as unknown as string,
  ])("must have a known id, and %j is none", async (id) => {
    await expect(required(id)).rejects.toMatchObject(COMPANY_NOT_FOUND);
  });
});
