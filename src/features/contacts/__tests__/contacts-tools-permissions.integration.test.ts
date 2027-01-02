import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: { permissions: { "contacts.view": ["owner", "admin"] } },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["contacts.view"],
      },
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

import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import { callAs } from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import { prisma } from "@/shared/lib/prisma";
import { findCompaniesQuery } from "../services/queries/find-companies-query";
import { findFollowUpsQuery } from "../services/queries/find-follow-ups-query";
import { readCompanyQuery } from "../services/queries/read-company-query";
import { readPersonQuery } from "../services/queries/read-person-query";
import {
  createWorld,
  giveRole,
  PAGE_NOT_FOUND,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedFollowUp } from "./follow-ups-fixture";
import { seedPerson } from "./people-fixture";

let world: World;
let company: string;
let person: string;

const window = { limit: 50, offset: 0 };

const cases: [string, () => Record<string, unknown>, () => Promise<unknown>][] =
  [
    [
      "contacts.search-companies",
      () => ({}),
      () => findCompaniesQuery({ ...window }),
    ],
    [
      "contacts.get-company",
      () => ({ id: company }),
      () => readCompanyQuery({ id: company }),
    ],
    [
      "contacts.get-person",
      () => ({ id: person }),
      () => readPersonQuery({ id: person }),
    ],
    [
      "contacts.list-follow-ups",
      () => ({}),
      () => findFollowUpsQuery({ ...window }),
    ],
  ];

beforeEach(async () => {
  world = await createWorld();
  company = await seedCompany(world.orgA, "Acme", { ownerId: world.marek.id });
  person = await seedPerson(world.orgA, { lastName: "Nowak" });
  await seedFollowUp(world.orgA, "2027-03-05", {
    companyId: company,
    assigneeId: world.marek.id,
  });
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(cases)("%s", (key, input, query) => {
  it("is refused without contacts.view, in a direct call and for an AI app", async () => {
    const marek = { userId: world.marek.id, organizationId: world.orgA };

    await expect(query()).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(callAs(marek, key, input())).rejects.toBeInstanceOf(
      ModuleAccessDeniedError,
    );
  });

  it("answers a role that has only contacts.view", async () => {
    await giveRole(world.marek, world.orgA, "reader");

    expect(JSON.stringify(await query())).toMatch(/Acme|Nowak/);
  });
});

describe("text that is not an id", () => {
  it("is refused too without contacts.view", async () => {
    await expect(readCompanyQuery({ id: "x" })).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
    await expect(readPersonQuery({ id: "x" })).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
  });
});
