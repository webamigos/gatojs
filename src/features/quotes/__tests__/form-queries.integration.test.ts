import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { findCompanyOptionQuery } from "../services/queries/find-company-option-query";
import { getFormChoicesQuery } from "../services/queries/get-form-choices-query";
import { listSalespeopleQuery } from "../services/queries/list-salespeople-query";
import {
  archiveCompany,
  createQuotesWorld,
  NOW,
  signInAs,
  UNKNOWN_ID,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

async function seedDefaults(
  organizationId: string,
  validForDays: number,
  currency: string,
  defaultTaxRateId: string,
): Promise<void> {
  await withoutTenantScope("test seed", async () => {
    await prisma.quoteSettings.create({
      data: { organizationId, validForDays },
    });
    await prisma.catalogSettings.create({
      data: {
        organizationId,
        currency,
        defaultTaxRateId,
        defaultMinMarginPercent: "73.31",
      },
    });
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the choices of a new quote", () => {
  it("without settings are 30 days, the signed-in person and the active rates", async () => {
    expect(await getFormChoicesQuery()).toEqual({
      today: "2027-03-01",
      validUntil: "2027-03-31",
      ownerId: world.marek.id,
      currency: null,
      taxRateId: null,
      taxRates: [
        { value: world.inA.standard, label: "Standard" },
        { value: world.inA.reduced, label: "Reduced" },
        { value: world.own.exempt, label: "Exempt" },
      ],
    });
  });

  it("come from the settings of this organization, without the lowest margin", async () => {
    await seedDefaults(world.orgA, 1, "EUR", world.inA.reduced);
    await seedDefaults(world.orgB, 9, "USD", world.inB.standard);

    const choices = await getFormChoicesQuery();

    expect(choices).toMatchObject({
      validUntil: "2027-03-02",
      currency: "EUR",
      taxRateId: world.inA.reduced,
    });
    expect(JSON.stringify(choices)).not.toContain("73.31");

    await signInAs(world.celina, world.orgB);

    expect(await getFormChoicesQuery()).toMatchObject({
      validUntil: "2027-03-10",
      ownerId: world.celina.id,
      currency: "USD",
      taxRates: [
        { value: world.inB.standard },
        { value: world.inB.reduced },
        { value: world.foreign.exempt },
      ],
    });
  });

  it("start today in the timezone of the organization", async () => {
    vi.setSystemTime(new Date("2027-03-01T23:30:00.000Z"));

    expect(await getFormChoicesQuery()).toMatchObject({
      today: "2027-03-02",
      validUntil: "2027-04-01",
    });
  });

  it("have no salesperson in service mode, because support is not a member", async () => {
    await signInAs(world.support, world.orgA);

    expect(await getFormChoicesQuery()).toMatchObject({ ownerId: null });
  });
});

describe("the salespeople", () => {
  it("are the members of the organization by name", async () => {
    expect(await listSalespeopleQuery()).toEqual([
      { value: world.marek.id, label: "marek" },
      { value: world.olga.id, label: "olga" },
    ]);

    await signInAs(world.celina, world.orgB);

    expect(await listSalespeopleQuery()).toEqual([
      { value: world.celina.id, label: "celina" },
    ]);
  });
});

describe("the salespeople with the same name", () => {
  const ZOE = "0190a000-0000-7000-8000-000000000001";
  const FIRST_ADAM = "0190a000-0000-7000-8000-000000000002";
  const SECOND_ADAM = "0190a000-0000-7000-8000-000000000003";

  it("stand in one order, whoever joined first", async () => {
    for (const [id, name] of [
      [SECOND_ADAM, "adam"],
      [ZOE, "zoe"],
      [FIRST_ADAM, "adam"],
    ] as const) {
      await prisma.user.create({
        data: { id, name, email: `${id}@example.com` },
      });
      await prisma.member.create({
        data: {
          organizationId: world.orgA,
          userId: id,
          role: "member",
          createdAt: NOW,
        },
      });
    }

    expect(await listSalespeopleQuery()).toEqual([
      { value: FIRST_ADAM, label: "adam" },
      { value: SECOND_ADAM, label: "adam" },
      { value: world.marek.id, label: "marek" },
      { value: world.olga.id, label: "olga" },
      { value: ZOE, label: "zoe" },
    ]);
  });
});

describe("the company chosen in a filter", () => {
  it("has its name, also from the archive", async () => {
    const option = { value: world.own.northwind, label: "Northwind" };

    expect(await findCompanyOptionQuery(world.own.northwind)).toEqual(option);

    await archiveCompany(world.own.northwind);

    expect(await findCompanyOptionQuery(world.own.northwind)).toEqual(option);
  });

  it("is not there when it belongs to B or is unknown", async () => {
    expect(await findCompanyOptionQuery(world.foreign.northwind)).toBeNull();
    expect(await findCompanyOptionQuery(UNKNOWN_ID)).toBeNull();
  });
});
