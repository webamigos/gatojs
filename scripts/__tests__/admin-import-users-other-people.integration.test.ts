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
import { createSession, resetDatabase } from "@/test/integration/database";
import {
  accountTables,
  addToOrganization,
  ANNA,
  ANNA_ID,
  CORRECT_HORSE_HASH,
  credentialsOf,
  importFile,
  MAREK_ID,
  membershipsOf,
  ORG_A,
  ORG_B,
  OTHER_HASH,
  peopleFile,
  seedPeopleWorld,
  type PeopleRun,
} from "./admin-import-users.fixture";
import {
  pauseWriteFor,
  type PausedWrite,
} from "./admin-import-users-process.fixture";

const EVE = {
  sourceId: "18",
  email: "eve@example.com",
  name: "Eve Other",
  status: "active",
  emailVerified: true,
  role: "admin",
  passwordHash: CORRECT_HORSE_HASH,
};
const EVE_BLOCKED = { ...EVE, status: "blocked" };
const MAREK_ROW = { ...EVE, email: "marek@example.com", role: "member" };
const WITH_MEMBERSHIPS = { addMemberships: true };
const AS_ADMIN = { actorEmail: "admin@example.com" };

beforeAll(recordInTheRealRegistry);

beforeEach(async () => {
  await resetDatabase();
  resetRegistryProbe();
  await seedPeopleWorld();
  await prisma.user.create({
    data: {
      id: MAREK_ID,
      email: "marek@example.com",
      name: "Marek Lis",
      emailVerified: true,
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function linkGoogle(userId: string): Promise<void> {
  await prisma.account.create({
    data: { userId, providerId: "google", accountId: "google-17" },
  });
}

describe("a row whose old id belongs to an account with another email", () => {
  beforeEach(async () => {
    await addToOrganization(ORG_B, MAREK_ID, "member");
    await createSession({ userId: MAREK_ID, activeOrganizationId: ORG_B });
  });

  it.each<[string, object, PeopleRun]>([
    ["add the account", EVE, WITH_MEMBERSHIPS],
    [
      "add the account for an administrator",
      EVE,
      { ...WITH_MEMBERSHIPS, ...AS_ADMIN },
    ],
    ["block the account", EVE_BLOCKED, AS_ADMIN],
  ])("is a problem when the run would %s", async (_name, row, options) => {
    const before = await accountTables();

    for (const dryRun of [true, false]) {
      const report = await importFile(peopleFile(ANNA, row), {
        ...options,
        dryRun,
      });

      expect(report).toMatchObject({
        created: 0,
        finished: 0,
        blocked: 0,
        problems: [{ row: 2, field: "email" }],
        users: {},
      });
      expect(report.problems[0]?.message).toMatch(/another email/i);
    }
    expect(await accountTables()).toEqual(before);
    expect(audited).toEqual([]);
  });

  it("is only listed when the run would not add the person", async () => {
    const before = await accountTables();

    await expect(importFile(peopleFile(EVE))).resolves.toMatchObject({
      finished: 0,
      notMembers: [expect.any(String)],
      otherEmails: [1],
      problems: [],
    });
    expect(await accountTables()).toEqual(before);
  });

  it("is only listed when the account is a member already", async () => {
    await addToOrganization(ORG_A, MAREK_ID, "member");
    const before = await accountTables();

    await expect(
      importFile(peopleFile(EVE), WITH_MEMBERSHIPS),
    ).resolves.toMatchObject({ skipped: 1, otherEmails: [1], problems: [] });
    expect(await accountTables()).toEqual(before);
  });

  it.each([
    ["an active row", EVE, { stillBlocked: 1 }],
    ["a blocked row", EVE_BLOCKED, { skipped: 1, blocked: 0 }],
  ])(
    "is only listed for a suspended account and %s",
    async (_name, row, counts) => {
      await prisma.user.update({
        where: { id: MAREK_ID },
        data: { banned: true, banExpires: null },
      });
      const before = await accountTables();

      await expect(
        importFile(peopleFile(row), { ...WITH_MEMBERSHIPS, ...AS_ADMIN }),
      ).resolves.toMatchObject({ ...counts, otherEmails: [1], problems: [] });
      expect(await accountTables()).toEqual(before);
    },
  );

  it.each(["marek@example.com", "MAREK@Example.com"])(
    "is no such row when the email is the one of the account: %s",
    async (email) => {
      await expect(
        importFile(peopleFile({ ...MAREK_ROW, email }), WITH_MEMBERSHIPS),
      ).resolves.toMatchObject({
        finished: 1,
        finishedEmails: ["marek@example.com"],
        otherEmails: [],
        problems: [],
      });
    },
  );
});

describe("an account that changes while the import writes the person before it", () => {
  let paused: PausedWrite;

  beforeEach(async () => {
    paused = await pauseWriteFor("members", "user_id", ANNA_ID);
  });

  afterEach(async () => {
    await paused.remove();
  });

  async function importWith(
    row: object,
    options: PeopleRun,
    change: () => Promise<unknown>,
  ) {
    const run = Promise.allSettled([
      importFile(peopleFile(ANNA, row), options),
    ]);
    await paused.reached();
    await change();
    await paused.goOn();
    const [result] = await run;
    return result;
  }

  function changeEmail() {
    return prisma.user.update({
      where: { id: MAREK_ID },
      data: { email: "marek.lis@example.com" },
    });
  }

  it("is not added when it has another email now", async () => {
    const result = await importWith(MAREK_ROW, WITH_MEMBERSHIPS, changeEmail);

    expect(result.status).toBe("rejected");
    expect(await membershipsOf(MAREK_ID)).toEqual([]);
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
    expect(await membershipsOf(ANNA_ID)).toHaveLength(1);
  });

  it("is not suspended when it has another email now", async () => {
    const result = await importWith(
      { ...MAREK_ROW, status: "blocked" },
      AS_ADMIN,
      changeEmail,
    );

    expect(result.status).toBe("rejected");
    expect(
      await prisma.user.count({ where: { id: MAREK_ID, banned: true } }),
    ).toBe(0);
  });

  it.each([
    ["a social account", () => linkGoogle(MAREK_ID)],
    [
      "a membership of another organization",
      () => addToOrganization(ORG_B, MAREK_ID, "member"),
    ],
  ])("gets no password of the file when it has %s now", async (_name, use) => {
    await importWith(MAREK_ROW, WITH_MEMBERSHIPS, use);

    expect(
      await prisma.account.count({
        where: { userId: MAREK_ID, providerId: "credential" },
      }),
    ).toBe(0);
  });
});

describe("the hash of a person whose account exists", () => {
  it("is written to an account that nobody has used", async () => {
    await expect(
      importFile(peopleFile(ANNA, MAREK_ROW), WITH_MEMBERSHIPS),
    ).resolves.toMatchObject({
      created: 1,
      finished: 1,
      finishedEmails: ["marek@example.com"],
      hashesIgnored: [],
    });

    expect(await credentialsOf(MAREK_ID)).toEqual([
      {
        providerId: "credential",
        accountId: MAREK_ID,
        password: CORRECT_HORSE_HASH,
      },
    ]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["has a social account", () => linkGoogle(MAREK_ID)],
    [
      "is a member of another organization",
      () => addToOrganization(ORG_B, MAREK_ID, "member"),
    ],
    [
      "has another password",
      () =>
        prisma.account.create({
          data: {
            userId: MAREK_ID,
            providerId: "credential",
            accountId: MAREK_ID,
            password: OTHER_HASH,
          },
        }),
    ],
  ])(
    "is left out, and the row is listed, when the account %s",
    async (_name, use) => {
      await use();
      const { accounts } = await accountTables();

      for (const dryRun of [true, false]) {
        await expect(
          importFile(peopleFile(ANNA, MAREK_ROW), {
            ...WITH_MEMBERSHIPS,
            dryRun,
          }),
        ).resolves.toMatchObject({
          finished: 1,
          hashesIgnored: [2],
          problems: [],
        });
      }

      expect(
        await prisma.account.findMany({
          where: { userId: MAREK_ID },
          orderBy: { id: "asc" },
        }),
      ).toEqual(accounts);
      expect(await membershipsOf(MAREK_ID)).toContainEqual({
        organizationId: ORG_A,
        role: "member",
      });
    },
  );

  it("is not listed when the row has none", async () => {
    const { passwordHash: _hash, ...row } = MAREK_ROW;
    await linkGoogle(MAREK_ID);

    await expect(
      importFile(peopleFile(row), WITH_MEMBERSHIPS),
    ).resolves.toMatchObject({ finished: 1, hashesIgnored: [] });
  });
});
