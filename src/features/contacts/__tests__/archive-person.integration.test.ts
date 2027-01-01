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
import { archivePersonCommand } from "../services/commands/archive-person-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";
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
  storedPerson,
} from "./people-fixture";

const ALREADY_ARCHIVED = {
  success: false,
  code: "core.already-archived",
  error: "This record is already archived",
};
const NOT_ARCHIVED = {
  success: false,
  code: "core.not-archived",
  error: "This record is not archived",
};

let world: World;
let anna: string;
let archived: string;

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  anna = await seedPerson(world.orgA, ANNA);
  archived = await seedPerson(world.orgA, {
    ...ANNA,
    lastName: "Old",
    archivedAt: SAVED_AT,
    archivedById: world.marek.id,
  });
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("archiving a person", () => {
  it("saves who and when, and keeps the data and the links", async () => {
    const company = await seedCompany(world.orgA, "Northwind", {
      primaryPersonId: anna,
    });
    await linkPerson(world.orgA, company, anna, "Accountant");

    expect(await archivePersonCommand({ recordId: anna })).toEqual({
      success: true,
      data: { recordId: anna },
    });

    expect(await storedPerson(anna)).toMatchObject({
      ...ANNA,
      archivedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedById: world.olga.id,
      erasedAt: null,
    });
    expect(await storedLinks({ personId: anna })).toEqual([
      { companyId: company, personId: anna, jobTitle: "Accountant" },
    ]);
    expect(await storedCompany(company)).toMatchObject({
      primaryPersonId: anna,
    });
  });

  it("sends an event with only the id and writes one entry of the log", async () => {
    await archivePersonCommand({ recordId: anna });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-archived",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { recordId: anna },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.archived",
        entityType: "contacts.person",
        entityId: anna,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/anna|nowak/i);
  });

  it("works once: the second call keeps the first person and moment", async () => {
    expect(await archivePersonCommand({ recordId: archived })).toEqual(
      ALREADY_ARCHIVED,
    );
    expect(await storedPerson(archived)).toMatchObject({
      archivedAt: SAVED_AT,
      archivedById: world.marek.id,
    });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("at the same moment twice works once", async () => {
    const results = await Promise.all([
      archivePersonCommand({ recordId: anna }),
      archivePersonCommand({ recordId: anna }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      ALREADY_ARCHIVED,
    ]);
    expect(received).toHaveLength(1);
  });
});

describe("restoring a person", () => {
  it("clears the archive and keeps the data", async () => {
    expect(await restorePersonCommand({ recordId: archived })).toEqual({
      success: true,
      data: { recordId: archived },
    });

    expect(await storedPerson(archived)).toMatchObject({
      ...ANNA,
      lastName: "Old",
      archivedAt: null,
      archivedById: null,
    });
    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.person-restored",
        payload: { recordId: archived },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.restored",
        entityType: "contacts.person",
        entityId: archived,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/anna|old/i);
  });

  it("is refused for an active person, also by the second call", async () => {
    await restorePersonCommand({ recordId: archived });

    expect(await restorePersonCommand({ recordId: archived })).toEqual(
      NOT_ARCHIVED,
    );
    expect(await restorePersonCommand({ recordId: anna })).toEqual(
      NOT_ARCHIVED,
    );
    expect(received).toHaveLength(1);
  });

  it("is refused for a person whose data was removed", async () => {
    const erased = await seedPerson(world.orgA, ERASED);

    expect(await restorePersonCommand({ recordId: erased })).toEqual(
      PERSON_ERASED,
    );
    expect(await storedPerson(erased)).toMatchObject(ERASED);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });
});

describe.each([
  ["archiving", archivePersonCommand, () => anna],
  ["restoring", restorePersonCommand, () => archived],
])("%s that is refused", (_name, command, person) => {
  it("does not find an unknown id", async () => {
    expect(await command({ recordId: UNKNOWN_ID })).toEqual(NOT_FOUND);
  });

  it.each([undefined, null, {}, { recordId: "Anna" }, { recordId: {} }])(
    "has the input %j",
    async (input) => {
      expect(await command(input)).toEqual(INVALID_INPUT);
    },
  );

  it("changes nothing when the database refuses the write", async () => {
    const before = await contactsTables();
    await refuseWrites("contact_people");

    expect(await command({ recordId: person() })).toEqual(SAVE_FAILED);

    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });
});
