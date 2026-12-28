import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  audited,
  recordInTheRealRegistry,
  resetRegistryProbe,
} from "@/shared/lib/import/__tests__/import-registry.fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { rowsOfOrganization } from "@/test/integration/organization-rows";
import {
  accountTables,
  addToOrganization,
  ANNA,
  ANNA_ID,
  CORRECT_HORSE_HASH,
  credentialsOf,
  importFile,
  MAREK,
  MAREK_BLOCKED,
  MAREK_ID,
  MAREK_WITH_HASH,
  membershipsOf,
  ORG_A,
  ORG_B,
  OTHER_HASH,
  peopleFile,
  PIOTR_BLOCKED,
  PIOTR_ID,
  seedPeopleWorld,
  type PeopleWorld,
} from "./admin-import-users.fixture";

let world: PeopleWorld;

beforeAll(recordInTheRealRegistry);

beforeEach(async () => {
  await resetDatabase();
  resetRegistryProbe();
  world = await seedPeopleWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function importedBefore(...users: unknown[]) {
  const report = await importFile(peopleFile(...users));
  expect(report.problems).toEqual([]);
  audited.length = 0;
}

async function suspension(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { banned: true, banExpires: true },
  });
}

async function expectNothingWritten(
  before: Awaited<ReturnType<typeof accountTables>>,
): Promise<void> {
  expect(await accountTables()).toEqual(before);
  expect(audited).toEqual([]);
}

describe("the same file a second time", () => {
  it("skips everybody and writes nothing", async () => {
    const file = peopleFile(ANNA, MAREK, PIOTR_BLOCKED);
    await importedBefore(ANNA, MAREK, PIOTR_BLOCKED);
    const before = await accountTables();

    await expect(importFile(file)).resolves.toMatchObject({
      created: 0,
      finished: 0,
      createdBlocked: 0,
      skipped: 3,
      finishedEmails: [],
      blockedEmails: [],
      hashesIgnored: [],
      otherEmails: [],
      blocked: 0,
      stillBlocked: 0,
      roles: {},
      stillBlockedEmails: [],
      notMembers: [],
      problems: [],
      users: {
        "17": "958d883a-554d-531e-b6ec-d4f15fbbf01c",
        "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
        "19": "23949d2b-9c6d-5fbd-8747-a35ed9a9fc24",
      },
    });
    await expectNothingWritten(before);
  });

  it("keeps the password, the name and the role that the app has now", async () => {
    await importedBefore(ANNA, MAREK_WITH_HASH);
    await prisma.account.updateMany({
      where: { userId: MAREK_ID },
      data: { password: OTHER_HASH },
    });
    await prisma.user.update({
      where: { id: MAREK_ID },
      data: { name: "Marek Zmieniony", emailVerified: true },
    });
    await prisma.member.updateMany({
      where: { organizationId: ORG_A, userId: MAREK_ID },
      data: { role: "admin" },
    });
    const before = await accountTables();

    await expect(
      importFile(peopleFile(ANNA, MAREK_WITH_HASH)),
    ).resolves.toMatchObject({ skipped: 2, problems: [] });
    await expectNothingWritten(before);
  });

  it("does not add a hash to a member who has no password", async () => {
    await importedBefore(MAREK);

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH)),
    ).resolves.toMatchObject({ skipped: 1, finished: 0 });
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
  });

  it("creates each person once when two runs start together", async () => {
    const file = peopleFile(ANNA, MAREK, PIOTR_BLOCKED);

    const run = () => importFile(file, { addMemberships: true });

    await Promise.allSettled([run(), run()]);
    await run();

    expect(await prisma.user.count()).toBe(6);
    expect(await credentialsOf(ANNA_ID)).toHaveLength(1);
    expect(await membershipsOf(ANNA_ID)).toEqual([
      { organizationId: ORG_A, role: "owner" },
    ]);
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
    expect(await membershipsOf(PIOTR_ID)).toEqual([]);
  });
});

describe("an imported person whose email changed in the app", () => {
  beforeEach(async () => {
    await importedBefore(MAREK);
    await prisma.user.update({
      where: { id: MAREK_ID },
      data: { email: "marek.lis@example.com" },
    });
  });

  it("is found by the id and keeps the new email", async () => {
    const before = await accountTables();

    await expect(importFile(peopleFile(MAREK))).resolves.toMatchObject({
      created: 0,
      skipped: 1,
      otherEmails: [1],
      problems: [],
      users: { "18": MAREK_ID },
    });
    await expectNothingWritten(before);
  });

  it.each([
    ["active", MAREK],
    ["blocked", MAREK_BLOCKED],
  ])(
    "is a problem when somebody else has the old email now and the row is %s",
    async (_name, row) => {
      await createUser({ email: "marek@example.com" });
      const before = await accountTables();

      await expect(importFile(peopleFile(ANNA, row))).resolves.toMatchObject({
        created: 0,
        skipped: 0,
        blocked: 0,
        problems: [{ row: 2, field: "email" }],
        users: {},
      });
      await expectNothingWritten(before);
    },
  );
});

describe("a run that was interrupted", () => {
  async function savedUserRow(banned = false): Promise<void> {
    await prisma.user.create({
      data: {
        id: MAREK_ID,
        email: "marek@example.com",
        name: "Marek Lis",
        emailVerified: false,
        createdAt: new Date("2024-04-02T09:30:00.000Z"),
        banned,
      },
    });
  }

  it("before the hash is finished by a run with addMemberships, with one user row and an audit entry", async () => {
    await savedUserRow();

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH), { addMemberships: true }),
    ).resolves.toMatchObject({
      created: 0,
      finished: 1,
      skipped: 0,
      roles: { member: 1 },
      notMembers: [],
      problems: [],
      users: { "18": MAREK_ID },
    });

    expect(
      await prisma.user.findMany({
        where: { email: "marek@example.com" },
        select: { id: true },
      }),
    ).toEqual([{ id: MAREK_ID }]);
    expect(await credentialsOf(MAREK_ID)).toEqual([
      {
        providerId: "credential",
        accountId: MAREK_ID,
        password: CORRECT_HORSE_HASH,
      },
    ]);
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
    expect(audited).toEqual([
      {
        organizationId: ORG_A,
        actorUserId: world.olga,
        action: "user.imported",
        entityType: "user",
        entityId: MAREK_ID,
        newData: { role: "member", status: "active" },
        channel: "SYSTEM",
      },
    ]);
  });

  it.each([
    ["a dry run", true],
    ["a real run", false],
  ])(
    "is left as it is and reported by %s without addMemberships",
    async (_name, dryRun) => {
      await savedUserRow();
      const before = await accountTables();

      await expect(
        importFile(peopleFile(MAREK_WITH_HASH), { dryRun }),
      ).resolves.toMatchObject({
        created: 0,
        finished: 0,
        blocked: 0,
        stillBlocked: 0,
        roles: {},
        notMembers: ["marek@example.com"],
        problems: [],
        users: { "18": MAREK_ID },
      });
      await expectNothingWritten(before);
    },
  );

  it("before the membership is finished by a run with addMemberships, without a change of the password", async () => {
    await savedUserRow();
    await prisma.account.create({
      data: {
        userId: MAREK_ID,
        accountId: MAREK_ID,
        providerId: "credential",
        password: OTHER_HASH,
      },
    });

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH), { addMemberships: true }),
    ).resolves.toMatchObject({ created: 0, finished: 1, hashesIgnored: [1] });

    expect(await credentialsOf(MAREK_ID)).toEqual([
      { providerId: "credential", accountId: MAREK_ID, password: OTHER_HASH },
    ]);
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
  });

  it("is only counted by a dry run with addMemberships", async () => {
    await savedUserRow();
    const before = await accountTables();

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH), {
        addMemberships: true,
        dryRun: true,
      }),
    ).resolves.toMatchObject({
      finished: 1,
      finishedEmails: ["marek@example.com"],
      roles: { member: 1 },
    });
    await expectNothingWritten(before);
  });

  it("is not finished for a person who is suspended, also with addMemberships", async () => {
    await savedUserRow(true);
    const before = await accountTables();

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH), { addMemberships: true }),
    ).resolves.toMatchObject({
      created: 0,
      finished: 0,
      stillBlocked: 1,
      stillBlockedEmails: ["marek@example.com"],
      notMembers: [],
      roles: {},
    });
    await expectNothingWritten(before);
  });
});

describe("a run that the database stops at the second person", () => {
  async function repairDatabase(): Promise<void> {
    await prisma.$executeRawUnsafe(
      "DROP FUNCTION IF EXISTS refuse_marek() CASCADE",
    );
  }

  beforeEach(async () => {
    await repairDatabase();
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION refuse_marek() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.user_id = '${MAREK_ID}' THEN RAISE EXCEPTION 'refused'; END IF;
        RETURN NEW;
      END $$`);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER refuse_marek BEFORE INSERT ON members
      FOR EACH ROW EXECUTE FUNCTION refuse_marek()`);
  });

  afterEach(repairDatabase);

  it("leaves the audit entry of the first person only, and the next run adds the other one", async () => {
    const file = peopleFile(ANNA, MAREK_WITH_HASH);
    const entries = () =>
      audited.map((event) => [
        event.action,
        "entityId" in event ? event.entityId : null,
      ]);

    await expect(importFile(file)).rejects.toThrow();
    expect(entries()).toEqual([["user.imported", ANNA_ID]]);
    expect(await membershipsOf(MAREK_ID)).toEqual([]);

    await repairDatabase();
    await importFile(file, { addMemberships: true });

    expect(entries()).toEqual([
      ["user.imported", ANNA_ID],
      ["user.imported", MAREK_ID],
    ]);
    expect(await credentialsOf(MAREK_ID)).toHaveLength(1);
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
  });
});

describe("an imported person who was removed from the organization in the app", () => {
  beforeEach(async () => {
    await importedBefore(ANNA, MAREK_WITH_HASH);
    await prisma.member.deleteMany({
      where: { organizationId: ORG_A, userId: MAREK_ID },
    });
  });

  it("does not come back with the same file", async () => {
    const before = await accountTables();

    await expect(
      importFile(peopleFile(ANNA, MAREK_WITH_HASH)),
    ).resolves.toMatchObject({
      skipped: 1,
      finished: 0,
      notMembers: ["marek@example.com"],
      roles: {},
      problems: [],
    });
    await expectNothingWritten(before);
  });

  it("comes back with addMemberships", async () => {
    await expect(
      importFile(peopleFile(ANNA, MAREK_WITH_HASH), { addMemberships: true }),
    ).resolves.toMatchObject({ finished: 1, notMembers: [] });

    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
  });

  it.each([true, false])(
    "is suspended and not reported as missing by a blocked row (addMemberships: %s)",
    async (addMemberships) => {
      await expect(
        importFile(peopleFile(MAREK_BLOCKED), { addMemberships }),
      ).resolves.toMatchObject({ blocked: 1, finished: 0, notMembers: [] });

      expect(await suspension(MAREK_ID)).toEqual({
        banned: true,
        banExpires: null,
      });
      expect(await membershipsOf(MAREK_ID)).toEqual([]);
    },
  );
});

describe("a later file that blocks an imported member", () => {
  beforeEach(async () => {
    await importedBefore(ANNA, MAREK_WITH_HASH);
    await createSession({ userId: MAREK_ID, activeOrganizationId: ORG_A });
    await createSession({ userId: MAREK_ID, activeOrganizationId: null });
    await createSession({ userId: ANNA_ID, activeOrganizationId: ORG_A });
    await prisma.session.create({
      data: {
        userId: world.celina,
        impersonatedBy: MAREK_ID,
        token: "started-by-marek",
        expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      },
    });
  });

  it("suspends the person without an end and ends the sessions, also those started as another person", async () => {
    await expect(
      importFile(peopleFile(ANNA, MAREK_BLOCKED)),
    ).resolves.toMatchObject({
      created: 0,
      finished: 0,
      skipped: 1,
      blocked: 1,
      blockedEmails: ["marek@example.com"],
      stillBlocked: 0,
      roles: {},
      problems: [],
      users: { "17": ANNA_ID, "18": MAREK_ID },
    });

    expect(await suspension(MAREK_ID)).toEqual({
      banned: true,
      banExpires: null,
    });
    expect(await prisma.session.findMany({ select: { userId: true } })).toEqual(
      [{ userId: ANNA_ID }],
    );
    expect(await suspension(ANNA_ID)).not.toMatchObject({ banned: true });
  });

  it("keeps the membership and the password account", async () => {
    await importFile(peopleFile(MAREK_BLOCKED));

    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
    expect(await credentialsOf(MAREK_ID)).toEqual([
      {
        providerId: "credential",
        accountId: MAREK_ID,
        password: CORRECT_HORSE_HASH,
      },
    ]);
  });

  it("leaves one audit entry of a suspension, without the email and the hash", async () => {
    await importFile(peopleFile(ANNA, MAREK_BLOCKED));

    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({
      organizationId: ORG_A,
      actorUserId: world.olga,
      action: "user.suspended",
      entityType: "user",
      entityId: MAREK_ID,
      channel: "SYSTEM",
    });
    expect(JSON.stringify(audited)).not.toContain("example.com");
    expect(JSON.stringify(audited)).not.toContain(CORRECT_HORSE_HASH);
  });

  it("only counts the person in a dry run", async () => {
    const before = await accountTables();

    await expect(
      importFile(peopleFile(ANNA, MAREK_BLOCKED), { dryRun: true }),
    ).resolves.toMatchObject({
      skipped: 1,
      blocked: 1,
      blockedEmails: ["marek@example.com"],
      createdBlocked: 0,
      problems: [],
    });
    await expectNothingWritten(before);
  });

  it("does not suspend anybody when another row has a problem", async () => {
    const before = await accountTables();

    await expect(
      importFile(
        peopleFile(MAREK_BLOCKED, { ...PIOTR_BLOCKED, status: "deleted" }),
      ),
    ).resolves.toMatchObject({ blocked: 0, problems: [{ row: 2 }] });
    await expectNothingWritten(before);
  });

  it("skips the person when the blocking file comes a second time", async () => {
    await importedBefore(MAREK_BLOCKED);
    const before = await accountTables();

    await expect(importFile(peopleFile(MAREK_BLOCKED))).resolves.toMatchObject({
      skipped: 1,
      blocked: 0,
      stillBlocked: 0,
    });
    await expectNothingWritten(before);
  });

  it.each(["admin", "superadmin"])(
    "is refused for a person who has the global role %s now",
    async (role) => {
      await prisma.user.update({ where: { id: MAREK_ID }, data: { role } });
      const before = await accountTables();

      for (const dryRun of [true, false]) {
        const report = await importFile(
          peopleFile({ ...PIOTR_BLOCKED, status: "active" }, MAREK_BLOCKED),
          { actorEmail: "admin@example.com", dryRun },
        );

        expect(report).toMatchObject({
          created: 0,
          blocked: 0,
          problems: [{ row: 2 }],
          users: {},
        });
      }
      await expectNothingWritten(before);
    },
  );
});

describe("a file that calls a suspended person active", () => {
  it.each([
    ["the person was created as blocked", () => importedBefore(MAREK_BLOCKED)],
    [
      "an administrator suspended the person in the app",
      async () => {
        await importedBefore(MAREK);
        await prisma.user.update({
          where: { id: MAREK_ID },
          data: { banned: true, banReason: "Left the company" },
        });
      },
    ],
    [
      "an earlier file blocked the person",
      async () => {
        await importedBefore(MAREK);
        await importedBefore(MAREK_BLOCKED);
      },
    ],
  ])("never lifts the suspension when %s", async (_name, prepare) => {
    await prepare();
    const before = await accountTables();

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH)),
    ).resolves.toMatchObject({
      created: 0,
      finished: 0,
      blocked: 0,
      stillBlocked: 1,
      stillBlockedEmails: ["marek@example.com"],
      roles: {},
      problems: [],
      users: { "18": MAREK_ID },
    });
    expect((await suspension(MAREK_ID)).banned).toBe(true);
    await expectNothingWritten(before);
  });
});

describe("a suspension with an end date", () => {
  const FUTURE = new Date("2099-01-01T00:00:00.000Z");
  const PAST = new Date("2020-01-01T00:00:00.000Z");

  async function suspendMarekUntil(banExpires: Date): Promise<void> {
    await prisma.user.update({
      where: { id: MAREK_ID },
      data: { banned: true, banReason: "Holiday", banExpires },
    });
  }

  beforeEach(async () => {
    await importedBefore(MAREK_WITH_HASH);
  });

  it.each([
    ["in the future", FUTURE],
    ["in the past", PAST],
  ])("%s loses its end with a blocked row", async (_name, banExpires) => {
    await suspendMarekUntil(banExpires);
    await createSession({ userId: MAREK_ID, activeOrganizationId: ORG_A });

    await expect(importFile(peopleFile(MAREK_BLOCKED))).resolves.toMatchObject({
      skipped: 0,
      blocked: 1,
      stillBlocked: 0,
      problems: [],
    });

    expect(await suspension(MAREK_ID)).toEqual({
      banned: true,
      banExpires: null,
    });
    expect(await prisma.session.count({ where: { userId: MAREK_ID } })).toBe(0);
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({
      action: "user.suspended",
      entityId: MAREK_ID,
    });
  });

  it("in the future keeps its end with an active row", async () => {
    await suspendMarekUntil(FUTURE);
    const before = await accountTables();

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH)),
    ).resolves.toMatchObject({
      skipped: 0,
      stillBlocked: 1,
      stillBlockedEmails: ["marek@example.com"],
    });
    await expectNothingWritten(before);
  });

  it("in the past does not count for a member with an active row", async () => {
    await suspendMarekUntil(PAST);
    const before = await accountTables();

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH)),
    ).resolves.toMatchObject({
      skipped: 1,
      stillBlocked: 0,
      stillBlockedEmails: [],
    });
    await expectNothingWritten(before);
  });

  it("in the past does not stop a new membership", async () => {
    await suspendMarekUntil(PAST);
    await prisma.member.deleteMany({
      where: { organizationId: ORG_A, userId: MAREK_ID },
    });

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH), { addMemberships: true }),
    ).resolves.toMatchObject({ finished: 1, stillBlocked: 0 });
    expect(await membershipsOf(MAREK_ID)).toHaveLength(1);
  });
});

describe("a blocked row of a person who is a member of another organization", () => {
  beforeEach(async () => {
    await importedBefore(ANNA, MAREK_WITH_HASH);
    await addToOrganization(ORG_B, MAREK_ID, "member");
    await createSession({ userId: MAREK_ID, activeOrganizationId: ORG_B });
  });

  async function expectRefusedForOlga(): Promise<void> {
    const before = await accountTables();
    for (const dryRun of [true, false]) {
      await expect(
        importFile(peopleFile(PIOTR_BLOCKED, MAREK_BLOCKED), { dryRun }),
      ).resolves.toMatchObject({
        created: 0,
        blocked: 0,
        problems: [{ row: 2 }],
        users: {},
      });
    }
    await expectNothingWritten(before);
  }

  it("is a problem for an owner of the organization of the run", async () => {
    await expectRefusedForOlga();
  });

  it("is a problem for a person who owns both organizations", async () => {
    await addToOrganization(ORG_B, world.olga, "owner");

    await expectRefusedForOlga();
  });

  it("is a problem when the other organization is the only one", async () => {
    await prisma.member.deleteMany({
      where: { organizationId: ORG_A, userId: MAREK_ID },
    });

    await expectRefusedForOlga();
  });

  it.each(["admin", "superadmin"] as const)(
    "suspends the person for an actor with the global role %s",
    async (role) => {
      await createUser({ email: "service@example.com", role });

      await expect(
        importFile(peopleFile(MAREK_BLOCKED), {
          actorEmail: "service@example.com",
        }),
      ).resolves.toMatchObject({ blocked: 1, problems: [] });

      expect(await suspension(MAREK_ID)).toEqual({
        banned: true,
        banExpires: null,
      });
      expect(await prisma.session.count({ where: { userId: MAREK_ID } })).toBe(
        0,
      );
      expect(await membershipsOf(MAREK_ID)).toEqual([
        { organizationId: ORG_A, role: "member" },
        { organizationId: ORG_B, role: "member" },
      ]);
    },
  );
});

describe("a blocked row of the person who runs the import", () => {
  it("is a problem and nobody is suspended", async () => {
    await importedBefore(ANNA, MAREK);
    const before = await accountTables();

    for (const dryRun of [true, false]) {
      await expect(
        importFile(peopleFile(MAREK_BLOCKED, { ...ANNA, status: "blocked" }), {
          actorEmail: "anna@example.com",
          dryRun,
        }),
      ).resolves.toMatchObject({
        blocked: 0,
        problems: [{ row: 2 }],
        users: {},
      });
    }
    await expectNothingWritten(before);
  });
});

describe("the same file for a second organization", () => {
  const intoB = { organizationSlug: "beta", actorEmail: "celina@example.com" };
  const intoBWithMemberships = { ...intoB, addMemberships: true };

  it("only names the person without addMemberships", async () => {
    await importedBefore(MAREK_WITH_HASH);
    const before = await accountTables();

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH), intoB),
    ).resolves.toMatchObject({
      created: 0,
      finished: 0,
      roles: {},
      notMembers: ["marek@example.com"],
      problems: [],
      users: { "18": MAREK_ID },
    });
    await expectNothingWritten(before);
  });

  it("adds a second membership to the same account with addMemberships, and leaves the first organization alone", async () => {
    await importedBefore(MAREK_WITH_HASH);
    const rowsOfA = await rowsOfOrganization(ORG_A);
    expect(rowsOfA).toMatchObject({ members: { rows: 2 } });

    await expect(
      importFile(peopleFile(MAREK_WITH_HASH), intoBWithMemberships),
    ).resolves.toMatchObject({
      created: 0,
      finished: 1,
      skipped: 0,
      roles: { member: 1 },
      users: { "18": MAREK_ID },
    });

    expect(
      await prisma.user.count({ where: { email: "marek@example.com" } }),
    ).toBe(1);
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
      { organizationId: ORG_B, role: "member" },
    ]);
    expect(await credentialsOf(MAREK_ID)).toHaveLength(1);
    expect(await rowsOfOrganization(ORG_A)).toEqual(rowsOfA);
  });

  it("gives a blocked person no membership there", async () => {
    await importedBefore(PIOTR_BLOCKED);

    await expect(
      importFile(peopleFile(PIOTR_BLOCKED), intoBWithMemberships),
    ).resolves.toMatchObject({
      created: 0,
      finished: 0,
      skipped: 1,
      notMembers: [],
    });
    expect(await membershipsOf(PIOTR_ID)).toEqual([]);
  });
});
