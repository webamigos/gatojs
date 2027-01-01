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
import { linkPersonCommand } from "../services/commands/link-person-command";
import {
  allowWrites,
  audits,
  COMPANY_NOT_FOUND,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOW,
  PERSON_ERASED,
  PERSON_NOT_FOUND,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedCompany,
  signInAs,
  storedCompany,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  contactsTables,
  ERASED,
  linkPerson,
  seedPerson,
  storedLinks,
} from "./people-fixture";

let world: World;
let northwind: string;
let contoso: string;
let anna: string;
let ewa: string;

function link(fields: object = {}) {
  return linkPersonCommand({
    companyId: northwind,
    personId: anna,
    jobTitle: "Accountant",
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

describe("linking a person to a company", () => {
  it("saves the job title and leaves the company as it was", async () => {
    expect(await link({ jobTitle: " Accountant " })).toEqual({ success: true });
    expect(await link({ companyId: contoso, jobTitle: "" })).toEqual({
      success: true,
    });

    expect(await storedLinks({ companyId: northwind })).toEqual([
      { companyId: northwind, personId: anna, jobTitle: "Accountant" },
    ]);
    expect(await storedLinks({ companyId: contoso })).toEqual([
      { companyId: contoso, personId: anna, jobTitle: null },
    ]);
    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: null,
      updatedAt: SAVED_AT,
    });
  });

  it("writes the link in the active organization", async () => {
    await link({ organizationId: world.orgB });

    expect(await contactsTables()).toMatchObject({
      links: [{ organization_id: world.orgA }],
    });
  });

  it("a second time changes only the job title of this link", async () => {
    await linkPerson(world.orgA, northwind, anna, "Assistant");
    await linkPerson(world.orgA, northwind, ewa, "Assistant");
    await linkPerson(world.orgA, contoso, anna, "Assistant");

    expect(await link()).toEqual({ success: true });

    expect(await storedLinks({ companyId: northwind })).toEqual([
      { companyId: northwind, personId: anna, jobTitle: "Accountant" },
      { companyId: northwind, personId: ewa, jobTitle: "Assistant" },
    ]);
    expect(await storedLinks({ companyId: contoso })).toEqual([
      { companyId: contoso, personId: anna, jobTitle: "Assistant" },
    ]);
  });

  it("a second time can empty the job title and keeps the main person", async () => {
    const main = await seedCompany(world.orgA, "Fabrikam", {
      primaryPersonId: anna,
    });
    await linkPerson(world.orgA, main, anna, "Assistant");

    expect(await link({ companyId: main, jobTitle: null })).toEqual({
      success: true,
    });

    expect(await storedLinks({ companyId: main })).toEqual([
      { companyId: main, personId: anna, jobTitle: null },
    ]);
    expect(await storedCompany(main)).toMatchObject({ primaryPersonId: anna });
  });

  it("twice at the same moment leaves one link", async () => {
    const results = await Promise.all([link(), link(), link()]);

    expect(results).toEqual([
      { success: true },
      { success: true },
      { success: true },
    ]);
    expect(await storedLinks({ personId: anna })).toEqual([
      { companyId: northwind, personId: anna, jobTitle: "Accountant" },
    ]);
  });

  it("sends an event with the two ids and writes one entry of the log", async () => {
    await link();

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-linked",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { companyId: northwind, personId: anna },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.person-linked",
        entityType: "contacts.company",
        entityId: northwind,
        newData: { personId: anna },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(
      /anna|nowak|accountant|northwind/i,
    );
  });

  it("is refused for a person who is unknown, foreign or archived", async () => {
    const foreign = await seedPerson(world.orgB, ANNA);
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
    });

    for (const personId of [foreign, archived, UNKNOWN_ID]) {
      await expectRefused(() => link({ personId }), PERSON_NOT_FOUND);
    }
  });

  it("is refused for a person whose data was removed", async () => {
    const personId = await seedPerson(world.orgA, ERASED);

    await expectRefused(() => link({ personId }), PERSON_ERASED);
  });

  it("is refused for a company that is unknown, foreign or archived", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });

    for (const companyId of [foreign, archived, UNKNOWN_ID]) {
      await expectRefused(() => link({ companyId }), COMPANY_NOT_FOUND);
    }
  });

  it.each([
    [{ companyId: "northwind" }],
    [{ personId: null }],
    [{ jobTitle: "x".repeat(101) }],
    [{ jobTitle: "a\u0000b" }],
    [{ jobTitle: undefined }],
  ])("is refused with %j", async (fields) => {
    await expectRefused(() => link(fields), INVALID_INPUT);
  });

  it("is refused by the database", async () => {
    await refuseWrites("contact_company_people");

    await expectRefused(() => link(), SAVE_FAILED);
  });
});
