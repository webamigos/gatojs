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
import { setPrimaryPersonCommand } from "../services/commands/set-primary-person-command";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOW,
  PERSON_NOT_LINKED,
  RECORD_CHANGED,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  storedCompany,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  contactsTables,
  linkPerson,
  runWhileUncommitted,
  seedPerson,
} from "./people-fixture";

let world: World;
let northwind: string;
let contoso: string;
let anna: string;
let ewa: string;

function setMain(personId: string | null, companyId = northwind) {
  return setPrimaryPersonCommand({ companyId, personId });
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
  northwind = await seedCompany(world.orgA, "Northwind", { city: "Gdynia" });
  contoso = await seedCompany(world.orgA, "Contoso");
  anna = await seedPerson(world.orgA, ANNA);
  ewa = await seedPerson(world.orgA, { firstName: "Ewa" });
  await linkPerson(world.orgA, northwind, anna);
  await linkPerson(world.orgA, northwind, ewa);
  await linkPerson(world.orgA, contoso, anna);
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the main person of a company", () => {
  it("is chosen, changed and cleared, one at a time", async () => {
    expect(await setMain(anna)).toEqual({ success: true });
    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: anna,
    });
    expect(await storedCompany(contoso)).toMatchObject({
      primaryPersonId: null,
    });

    expect(await setMain(ewa)).toEqual({ success: true });
    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: ewa,
    });

    expect(await setMain(null)).toEqual({ success: true });
    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: null,
    });
  });

  it("does not make an open form of the company old", async () => {
    await setMain(anna);

    expect(await storedCompany(northwind)).toMatchObject({
      updatedAt: SAVED_AT,
    });
    expect(
      await updateCompanyCommand({
        id: northwind,
        version: SAVED_VERSION,
        city: "Sopot",
      }),
    ).toEqual({ success: true });
    expect(await storedCompany(northwind)).toMatchObject({
      city: "Sopot",
      primaryPersonId: anna,
    });
  });

  it("is saved in a company written by SQL with microseconds", async () => {
    await prisma.$executeRaw`UPDATE contact_companies
      SET updated_at = '2027-03-01T09:00:00.000456Z' WHERE id = ${northwind}::uuid`;

    expect(await setMain(anna)).toEqual({ success: true });
    expect(await storedCompany(northwind)).toMatchObject({
      primaryPersonId: anna,
      updatedAt: SAVED_AT,
    });
  });

  it("does not hide a change of the company saved at the same moment", async () => {
    const answer = await runWhileUncommitted(
      async (tx) => {
        await tx.company.updateMany({
          where: { id: northwind },
          data: { city: "Sopot", updatedAt: NOW },
        });
      },
      () => setMain(anna),
    );

    expect([{ success: true }, RECORD_CHANGED]).toContainEqual(answer);

    expect(await storedCompany(northwind)).toMatchObject({
      city: "Sopot",
      updatedAt: NOW,
    });
  });

  it("sends the name of the field and not who it is", async () => {
    await setMain(anna);

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.company-updated",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { companyId: northwind, changedFields: ["primaryPersonId"] },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.company-updated",
        entityType: "contacts.company",
        entityId: northwind,
        newData: { changedFields: ["primaryPersonId"] },
      }),
    ]);
  });

  it("sends the same event when it is cleared", async () => {
    await setMain(anna);
    forgetTraces();

    await setMain(null);

    expect(received.map(({ name, payload }) => [name, payload])).toEqual([
      [
        "contacts.company-updated",
        { companyId: northwind, changedFields: ["primaryPersonId"] },
      ],
    ]);
  });
});

describe("a main person who is refused", () => {
  it("is not linked to this company", async () => {
    const foreign = await seedPerson(world.orgB, ANNA);

    for (const personId of [foreign, UNKNOWN_ID]) {
      await expectRefused(() => setMain(personId), PERSON_NOT_LINKED);
    }
    await expectRefused(() => setMain(ewa, contoso), PERSON_NOT_LINKED);
  });

  it("is of a company that is foreign, archived or unknown", async () => {
    const foreign = await seedCompany(world.orgB, "Foreign");
    const archived = await seedCompany(world.orgA, "Old", {
      archivedAt: SAVED_AT,
    });
    await linkPerson(world.orgA, archived, anna);

    for (const companyId of [foreign, archived, UNKNOWN_ID]) {
      for (const personId of [anna, null]) {
        await expectRefused(
          () => setMain(personId, companyId),
          expect.objectContaining({
            success: false,
            code: expect.stringMatching(
              /^(contacts\.company-not-found|core\.record-not-found)$/,
            ),
          }),
        );
      }
    }
  });

  it.each([
    [undefined],
    [{ companyId: "northwind", personId: null }],
    [{ companyId: UNKNOWN_ID }],
    [{ companyId: UNKNOWN_ID, personId: "anna" }],
  ])("has the input %j", async (input) => {
    await expectRefused(() => setPrimaryPersonCommand(input), INVALID_INPUT);
  });

  it("is refused by the database", async () => {
    await refuseWrites("contact_companies", "UPDATE");

    await expectRefused(() => setMain(anna), SAVE_FAILED);
  });
});
