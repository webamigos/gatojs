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
import { unlinkPersonCommand } from "../services/commands/unlink-person-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOW,
  PERSON_NOT_LINKED,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedCompany,
  signInAs,
  storedCompany,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  contactsTables,
  linkPerson,
  seedPerson,
  storedLinks,
} from "./people-fixture";

let world: World;
let northwind: string;
let contoso: string;
let anna: string;
let ewa: string;

function unlink(fields: object = {}) {
  return unlinkPersonCommand({
    companyId: northwind,
    personId: anna,
    ...fields,
  });
}

async function expectRefused(
  call: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await contactsTables();

  expect(await call()).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  contoso = await seedCompany(world.orgA, "Contoso");
  anna = await seedPerson(world.orgA, ANNA);
  ewa = await seedPerson(world.orgA, { firstName: "Ewa" });
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("unlinking a person", () => {
  beforeEach(async () => {
    await linkPerson(world.orgA, northwind, anna, "Accountant");
    await linkPerson(world.orgA, contoso, anna, "Accountant");
    await linkPerson(world.orgA, northwind, ewa);
  });

  async function makeMain(companyId: string, primaryPersonId: string) {
    await prisma.company.updateMany({
      where: { id: companyId, organizationId: world.orgA },
      data: { primaryPersonId, updatedAt: SAVED_AT },
    });
  }

  it("removes this link and no other one", async () => {
    expect(await unlink()).toEqual({ success: true });

    expect(await storedLinks({ personId: anna })).toEqual([
      { companyId: contoso, personId: anna, jobTitle: "Accountant" },
    ]);
    expect(await storedLinks({ companyId: northwind })).toEqual([
      { companyId: northwind, personId: ewa, jobTitle: null },
    ]);
  });

  it("clears the main person of this company only", async () => {
    await makeMain(northwind, anna);
    await makeMain(contoso, anna);

    expect(await unlink()).toEqual({ success: true });

    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: null,
      updatedAt: SAVED_AT,
    });
    expect(await storedCompany(contoso)).toMatchObject({
      primaryPersonId: anna,
      updatedAt: SAVED_AT,
    });
  });

  it("keeps another main person", async () => {
    await makeMain(northwind, ewa);

    expect(await unlink()).toEqual({ success: true });

    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: ewa,
      updatedAt: SAVED_AT,
    });
  });

  it("sends an event with the two ids and writes one entry of the log", async () => {
    await unlink();

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-unlinked",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { companyId: northwind, personId: anna },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.person-unlinked",
        entityType: "contacts.company",
        entityId: northwind,
        newData: { personId: anna },
      }),
    ]);
  });

  it("is refused for a person who is not linked", async () => {
    await expectRefused(
      () => unlink({ companyId: contoso, personId: ewa }),
      PERSON_NOT_LINKED,
    );
  });

  it("twice at the same moment works once", async () => {
    const results = await Promise.all([unlink(), unlink()]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      PERSON_NOT_LINKED,
    ]);
    expect(received).toHaveLength(1);
  });

  it.each([[{ companyId: "northwind" }], [{ personId: null }]])(
    "is refused with %j",
    async (fields) => {
      await expectRefused(() => unlink(fields), INVALID_INPUT);
    },
  );

  it.each([
    ["contact_company_people", "DELETE"],
    ["contact_companies", "UPDATE"],
  ] as const)("changes nothing when %s refuses %s", async (table, writes) => {
    await makeMain(northwind, anna);
    await refuseWrites(table, writes);

    await expectRefused(() => unlink(), SAVE_FAILED);
  });
});
