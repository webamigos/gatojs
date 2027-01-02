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
import { updatePersonCommand } from "../services/commands/update-person-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  PERSON_ERASED,
  received,
  RECORD_CHANGED,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  contactsTables,
  ERASED,
  linkPerson,
  seedPerson,
  storedPerson,
} from "./people-fixture";

let world: World;
let anna: string;

function update(fields: object, id = anna) {
  return updatePersonCommand({
    id,
    version: SAVED_VERSION,
    ...ANNA,
    ...fields,
  });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  anna = await seedPerson(world.orgA, ANNA);
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("changing a person", () => {
  it("saves the cleaned fields and nothing that only the server writes", async () => {
    expect(
      await update({
        firstName: " Ewa ",
        lastName: " Kowalska ",
        email: "Ewa@Contoso.Example",
        phone: " 200 ",
        organizationId: world.orgB,
        erasedAt: "2027-01-01T00:00:00.000Z",
        archivedAt: "2027-01-01T00:00:00.000Z",
      }),
    ).toEqual({ success: true });

    expect(await storedPerson(anna)).toEqual({
      id: anna,
      organizationId: world.orgA,
      firstName: "Ewa",
      lastName: "Kowalska",
      email: "ewa@contoso.example",
      phone: "200",
      street: null,
      postalCode: null,
      city: null,
      country: null,
      createdAt: SAVED_AT,
      updatedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedAt: null,
      archivedById: null,
      erasedAt: null,
    });
  });

  it("empties every field but one name", async () => {
    expect(await update({ firstName: "", email: null, phone: "  " })).toEqual({
      success: true,
    });

    expect(await storedPerson(anna)).toMatchObject({
      firstName: null,
      lastName: "Nowak",
      email: null,
      phone: null,
    });
  });

  it("changes only this person", async () => {
    const other = await seedPerson(world.orgA, ANNA);

    expect(await update({ lastName: "Kowalska" })).toEqual({ success: true });

    expect(await storedPerson(other)).toMatchObject({
      lastName: "Nowak",
      updatedAt: SAVED_AT,
    });
  });

  it("finds a record saved by SQL with microseconds", async () => {
    await prisma.$executeRaw`UPDATE contact_people
      SET updated_at = '2027-03-01T09:00:00.000456Z' WHERE id = ${anna}::uuid`;

    expect(await update({ phone: "200" })).toEqual({ success: true });
  });

  it("sends the names of the changed fields in their order, and no value", async () => {
    await update({ phone: "200", lastName: "Kowalska" });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-updated",
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        payload: { personId: anna, changedFields: ["lastName", "phone"] },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.person-updated",
        entityType: "contacts.person",
        entityId: anna,
        newData: { changedFields: ["lastName", "phone"] },
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(
      /anna|nowak|kowalska|555100|"200"/i,
    );
  });
});

describe("a form of a person saved without a change", () => {
  it("writes nothing, sends nothing and succeeds", async () => {
    expect(
      await update({
        firstName: " Anna ",
        email: "ANNA@northwind.example",
      }),
    ).toEqual({ success: true });

    expect(await storedPerson(anna)).toMatchObject({ updatedAt: SAVED_AT });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("is refused when the form is old", async () => {
    expect(await update({ version: "2027-03-01T08:00:00.000Z" })).toEqual(
      RECORD_CHANGED,
    );
  });
});

describe("two people who change one person", () => {
  it("are told about it: the second one changes nothing", async () => {
    expect(await update({ phone: "200" })).toEqual({ success: true });
    expect(await update({ phone: "300" })).toEqual(RECORD_CHANGED);

    expect(await storedPerson(anna)).toMatchObject({ phone: "200" });
    expect(received).toHaveLength(1);
  });

  it("at the same moment: exactly one is saved", async () => {
    const results = await Promise.all([
      update({ phone: "200" }),
      update({ phone: "300" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(await storedPerson(anna)).toMatchObject({
      phone: results[0]?.success ? "200" : "300",
    });
    expect(received).toHaveLength(1);
  });
});

describe("a change of a person that is refused", () => {
  async function expectNoChange(call: () => Promise<unknown>, answer: object) {
    const before = await contactsTables();

    expect(await call()).toEqual(answer);

    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  }

  it.each([
    [{ firstName: "", lastName: null }],
    [{ email: "anna" }],
    [{ firstName: "x".repeat(101) }],
    [{ phone: "a\u0000b" }],
    [{ version: "yesterday" }],
    [{ version: undefined }],
    [{ id: "anna" }],
  ])("has the input %j", async (fields) => {
    await expectNoChange(
      () => update({ lastName: "Kowalska", ...fields }),
      INVALID_INPUT,
    );
  });

  it("is of an archived person or an unknown one", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
      archivedById: world.olga.id,
    });

    for (const id of [archived, UNKNOWN_ID]) {
      await expectNoChange(() => update({ phone: "200" }, id), NOT_FOUND);
    }
  });

  it.each([SAVED_VERSION, "2027-03-01T08:00:00.000Z"])(
    "is of a person whose data was removed, with the version %s",
    async (version) => {
      const erased = await seedPerson(world.orgA, ERASED);

      await expectNoChange(
        () => update({ phone: "200", version }, erased),
        PERSON_ERASED,
      );
    },
  );

  it("is refused by the database", async () => {
    const company = await seedCompany(world.orgA, "Northwind");
    await linkPerson(world.orgA, company, anna);
    await refuseWrites("contact_people");

    await expectNoChange(() => update({ phone: "200" }), SAVE_FAILED);
  });
});
