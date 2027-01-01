import {
  afterAll,
  afterEach,
  beforeAll,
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
import { createCompanyCommand } from "../services/commands/create-company-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  leaveOrganization,
  NOW,
  OWNER_NOT_MEMBER,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  signInAs,
  storedCompany,
  storedNames,
  type World,
} from "./contacts-fixture";

let world: World;

async function created(input: object) {
  const result = await createCompanyCommand(input);
  expect(result).toEqual({ success: true, data: { id: expect.any(String) } });
  return storedCompany(result.data?.id ?? "");
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("adding a company", () => {
  it("saves the cleaned fields in the active organization", async () => {
    expect(
      await created({
        name: " Northwind Traders ",
        country: "PL",
        identifierType: "other",
        identifierValue: "ABC/1",
        street: "Portowa 1",
        postalCode: "81-350",
        city: "Gdynia",
        email: "Office@Northwind.Example",
        phone: "+48 58 100 20 30",
        website: "example.com",
        ownerId: world.olga.id,
      }),
    ).toEqual({
      id: expect.any(String),
      organizationId: world.orgA,
      name: "Northwind Traders",
      country: "PL",
      identifierType: "other",
      identifierValue: "ABC/1",
      street: "Portowa 1",
      postalCode: "81-350",
      city: "Gdynia",
      email: "office@northwind.example",
      phone: "+48 58 100 20 30",
      website: "https://example.com",
      emailDomain: "northwind.example",
      groupId: null,
      primaryPersonId: null,
      ownerId: world.olga.id,
      duplicateOfId: null,
      createdAt: new Date("2027-03-01T10:00:00.000Z"),
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedAt: null,
      archivedById: null,
    });
  });

  it("needs only a name", async () => {
    expect(await created({ name: "Northwind" })).toMatchObject({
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
      emailDomain: null,
      ownerId: null,
    });
  });

  it("takes the domain from the website when there is no email", async () => {
    expect(
      await created({ name: "A", website: "www.northwind.example" }),
    ).toMatchObject({
      website: "https://www.northwind.example",
      emailDomain: "northwind.example",
    });
  });

  it("keeps no domain of a free mailbox, also with a website", async () => {
    expect(
      await created({
        name: "A",
        email: "northwind@gmail.com",
        website: "northwind.example",
      }),
    ).toMatchObject({ email: "northwind@gmail.com", emailDomain: null });
  });

  it("does not take what only the server writes", async () => {
    expect(
      await created({
        name: "Northwind",
        organizationId: world.orgB,
        emailDomain: "evil.example",
        archivedAt: "2027-01-01T00:00:00.000Z",
      }),
    ).toMatchObject({
      organizationId: world.orgA,
      emailDomain: null,
      archivedAt: null,
    });
    expect(await storedNames(world.orgB)).toEqual([]);
  });

  it("sends one event with only the id", async () => {
    const company = await created({
      name: "Northwind Traders",
      city: "Gdynia",
      email: "office@northwind.example",
    });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.company-created",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { companyId: company?.id },
      }),
    ]);
    expect(JSON.stringify(received)).not.toMatch(/northwind|gdynia/i);
  });

  it("is in the log of changes once, without a value", async () => {
    const company = await created({
      name: "Northwind Traders",
      city: "Gdynia",
      email: "office@northwind.example",
    });

    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.company-created",
        entityType: "contacts.company",
        entityId: company?.id,
        organizationId: world.orgA,
        actorUserId: world.marek.id,
      }),
    ]);
    expect(JSON.stringify(audits)).not.toMatch(/northwind|gdynia/i);
  });
});

describe("a company that is not added", () => {
  afterEach(async () => {
    expect(await storedNames(world.orgA)).toEqual([]);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.each([
    [undefined],
    [null],
    ["Northwind"],
    [{}],
    [{ name: "  " }],
    [{ name: "A", website: "javascript:alert(1)" }],
    [{ name: "A", identifierType: "other" }],
    [{ name: "A", identifierValue: "ABC/1" }],
    [{ name: "A", identifierType: "pl.nip", identifierValue: "1234563218" }],
    [{ name: "A", country: "pl" }],
    [{ name: "a\u0000b" }],
    [{ name: "A", city: "a\u0000b" }],
    [{ name: "A", website: "example.com/\u0000" }],
  ])("has the input %j", async (input) => {
    expect(await createCompanyCommand(input)).toEqual(INVALID_INPUT);
  });

  it("has an owner of another organization, an unknown one or one who left", async () => {
    await leaveOrganization(world.olga, world.orgA);

    for (const ownerId of [
      world.celina.id,
      world.olga.id,
      world.support.id,
      "0190a000-0000-7000-8000-00000000ffff",
    ]) {
      expect(await createCompanyCommand({ name: "A", ownerId })).toEqual(
        OWNER_NOT_MEMBER,
      );
    }
  });

  it("is refused by the database", async () => {
    await refuseWrites();

    expect(await createCompanyCommand({ name: "A" })).toEqual(SAVE_FAILED);
  });
});
