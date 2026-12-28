import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { emitEvent } from "@/shared/lib/events";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import {
  audited,
  auditProbe,
  delivered,
  enqueued,
  recordInTheRealRegistry,
  resetRegistryProbe,
} from "@/shared/lib/import/__tests__/import-registry.fixture";
import { currentImport } from "@/shared/lib/import/import-scope";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";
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
  MAREK_ID,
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

const EVENTS_OF_ACCOUNTS = [
  "auth.signed-up",
  "organizations.member-added",
  "users.banned",
  "users.invitation-accepted",
  "users.role-changed",
  "users.sessions-revoked",
];

const subscriberProbe = { run: async (): Promise<void> => undefined };
const importSeenBySubscriber: boolean[] = [];

let world: PeopleWorld;
let mail: MailCapture;
let rowsOfB: Awaited<ReturnType<typeof rowsOfOrganization>>;

beforeAll(async () => {
  await recordInTheRealRegistry();
  const registry = await import("@/server-registry.generated");
  (registry.moduleSubscribers as unknown[]).push({
    module: "probe",
    value: Object.fromEntries(
      EVENTS_OF_ACCOUNTS.map((name) => [
        name,
        {
          id: `probe.${name.replace(".", "-")}`,
          run: async (event: AnyDomainEvent) => {
            delivered.push(event);
            await subscriberProbe.run();
          },
        },
      ]),
    ),
  });
});

beforeEach(async () => {
  await resetDatabase();
  resetRegistryProbe();
  subscriberProbe.run = async () => undefined;
  importSeenBySubscriber.length = 0;
  world = await seedPeopleWorld();
  rowsOfB = await rowsOfOrganization(ORG_B);
  mail = captureMail();
});

afterEach(async () => {
  mail.restore();
  expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingWritten(
  before: Awaited<ReturnType<typeof accountTables>>,
): Promise<void> {
  expect(await accountTables()).toEqual(before);
  expect(audited).toEqual([]);
}

describe("importPeople with a first file", () => {
  it("reports two active people and a blocked one, with the ids of all three", async () => {
    await expect(
      importFile(peopleFile(ANNA, MAREK, PIOTR_BLOCKED)),
    ).resolves.toEqual({
      created: 2,
      createdBlocked: 1,
      finished: 0,
      skipped: 0,
      blocked: 0,
      stillBlocked: 0,
      roles: { owner: 1, member: 1 },
      owners: ["anna@example.com"],
      stillBlockedEmails: [],
      notMembers: [],
      finishedEmails: [],
      blockedEmails: [],
      hashesIgnored: [],
      otherEmails: [],
      problems: [],
      users: {
        "17": "958d883a-554d-531e-b6ec-d4f15fbbf01c",
        "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
        "19": "23949d2b-9c6d-5fbd-8747-a35ed9a9fc24",
      },
    });
  });

  it("saves an active person with the values of the row, the hash and the membership", async () => {
    await importFile(peopleFile(ANNA));

    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: ANNA_ID } }),
    ).toMatchObject({
      email: "anna@example.com",
      name: "Anna Nowak",
      role: "user",
      emailVerified: true,
      banExpires: null,
      createdAt: new Date("2024-03-01T08:00:00.000Z"),
    });
    expect(
      await prisma.user.count({ where: { id: ANNA_ID, banned: true } }),
    ).toBe(0);
    expect(await credentialsOf(ANNA_ID)).toEqual([
      {
        providerId: "credential",
        accountId: ANNA_ID,
        password: CORRECT_HORSE_HASH,
      },
    ]);
    expect(await membershipsOf(ANNA_ID)).toEqual([
      { organizationId: ORG_A, role: "owner" },
    ]);
  });

  it("saves a person without a hash with no credential account, and keeps an unverified email unverified", async () => {
    await importFile(peopleFile(MAREK));

    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: MAREK_ID } }),
    ).toMatchObject({
      emailVerified: false,
      role: "user",
      createdAt: new Date("2024-04-02T09:30:00.000Z"),
    });
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
  });

  it("saves a blocked person suspended without an end, without the hash and without a membership", async () => {
    await importFile(peopleFile(PIOTR_BLOCKED));

    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: PIOTR_ID } }),
    ).toMatchObject({
      email: "piotr@example.com",
      name: "Piotr Sowa",
      role: "user",
      banned: true,
      banExpires: null,
      banReason: "Imported as blocked",
    });
    expect(await credentialsOf(PIOTR_ID)).toEqual([]);
    expect(await membershipsOf(PIOTR_ID)).toEqual([]);
  });

  it("gives every imported person the global role user, also an administrator or owner of the organization", async () => {
    await importFile(
      peopleFile(ANNA, { ...MAREK, role: "admin" }, PIOTR_BLOCKED),
    );

    expect(
      await prisma.user.findMany({
        where: { id: { in: [ANNA_ID, MAREK_ID, PIOTR_ID] } },
        select: { email: true, role: true },
        orderBy: { email: "asc" },
      }),
    ).toEqual([
      { email: "anna@example.com", role: "user" },
      { email: "marek@example.com", role: "user" },
      { email: "piotr@example.com", role: "user" },
    ]);
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "admin" },
    ]);
  });

  it("saves an email with capital letters in lowercase", async () => {
    await importFile(peopleFile({ ...ANNA, email: "Anna@Example.com" }));

    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: ANNA_ID },
        select: { email: true },
      }),
    ).toEqual({ email: "anna@example.com" });
  });

  it("gives a person without a creation date the time of the import", async () => {
    const { createdAt: _left, ...row } = MAREK;

    await importFile(peopleFile(row));

    const { createdAt } = await prisma.user.findUniqueOrThrow({
      where: { id: MAREK_ID },
      select: { createdAt: true },
    });
    expect(Math.abs(Date.now() - createdAt.getTime())).toBeLessThan(60_000);
  });

  it("does not list a blocked owner among the owners", async () => {
    await expect(
      importFile(peopleFile(ANNA, { ...PIOTR_BLOCKED, role: "owner" })),
    ).resolves.toMatchObject({
      created: 1,
      createdBlocked: 1,
      owners: ["anna@example.com"],
      roles: { owner: 1 },
      problems: [],
    });
    expect(await membershipsOf(PIOTR_ID)).toEqual([]);
  });

  it("gives the same source id of another app another account", async () => {
    await importFile(peopleFile(ANNA));

    const report = await importFile({
      source: "other-app",
      users: [{ ...MAREK, sourceId: "17" }],
    });

    expect(report).toMatchObject({
      created: 1,
      users: { "17": "d60a2bb9-32f8-5bfe-a89b-034202c0204b" },
    });
    expect(await prisma.user.count()).toBe(5);
  });
});

describe("importPeople as a dry run", () => {
  it("gives the report of the real run and writes nothing", async () => {
    const before = await accountTables();

    await expect(
      importFile(peopleFile(ANNA, MAREK, PIOTR_BLOCKED), { dryRun: true }),
    ).resolves.toEqual({
      created: 2,
      createdBlocked: 1,
      finished: 0,
      skipped: 0,
      blocked: 0,
      stillBlocked: 0,
      roles: { owner: 1, member: 1 },
      owners: ["anna@example.com"],
      stillBlockedEmails: [],
      notMembers: [],
      finishedEmails: [],
      blockedEmails: [],
      hashesIgnored: [],
      otherEmails: [],
      problems: [],
      users: {
        "17": "958d883a-554d-531e-b6ec-d4f15fbbf01c",
        "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
        "19": "23949d2b-9c6d-5fbd-8747-a35ed9a9fc24",
      },
    });

    await expectNothingWritten(before);
    expect(delivered).toEqual([]);
    expect(enqueued).toEqual([]);
    expect(mail.sent).toEqual([]);
  });
});

describe("importPeople with a problem in one row", () => {
  it.each([
    ["with a dry run", true],
    ["with a real run", false],
  ])("creates nobody %s", async (_name, dryRun) => {
    const before = await accountTables();

    const report = await importFile(
      peopleFile(ANNA, PIOTR_BLOCKED, { ...MAREK, status: "deleted" }),
      { dryRun },
    );

    expect(report).toMatchObject({
      created: 0,
      problems: [{ row: 3, field: "status" }],
      users: {},
    });
    await expectNothingWritten(before);
  });

  it("creates nobody when the last row has a role that the project does not declare", async () => {
    const before = await accountTables();

    const report = await importFile(
      peopleFile(ANNA, { ...MAREK, role: "superadmin" }),
    );

    expect(report).toMatchObject({
      created: 0,
      problems: [{ row: 2, field: "role" }],
    });
    await expectNothingWritten(before);
  });

  it("creates nobody when two rows have one email in other letters", async () => {
    const before = await accountTables();

    const report = await importFile(
      peopleFile(ANNA, { ...MAREK, email: "ANNA@example.COM" }),
    );

    expect(report.created).toBe(0);
    expect(report.problems).not.toEqual([]);
    await expectNothingWritten(before);
  });
});

describe("importPeople with the email of an account that no import made", () => {
  let zofia: string;

  beforeEach(async () => {
    const created = await createUser({
      email: "zofia@example.com",
      role: "admin",
    });
    zofia = created.id;
    await prisma.account.create({
      data: {
        userId: zofia,
        accountId: zofia,
        providerId: "credential",
        password: OTHER_HASH,
      },
    });
    await prisma.session.create({
      data: {
        userId: zofia,
        token: "zofia-session",
        expiresAt: new Date("2099-01-01T00:00:00.000Z"),
      },
    });
  });

  it.each([
    ["an active person", { status: "active", email: "zofia@example.com" }],
    [
      "an active person in other letters",
      { status: "active", email: "Zofia@Example.com" },
    ],
    ["a blocked person", { status: "blocked", email: "zofia@example.com" }],
  ])("refuses %s and leaves the account as it was", async (_name, change) => {
    const before = await accountTables();

    const report = await importFile(peopleFile(ANNA, { ...MAREK, ...change }));

    expect(report).toMatchObject({
      created: 0,
      finished: 0,
      skipped: 0,
      blocked: 0,
      problems: [{ row: 2, field: "email" }],
      users: {},
    });
    await expectNothingWritten(before);
  });

  it("refuses the person of the old app who comes again under another source", async () => {
    await importFile(peopleFile(ANNA));
    audited.length = 0;
    const before = await accountTables();

    const report = await importFile({ source: "other-app", users: [ANNA] });

    expect(report).toMatchObject({
      created: 0,
      problems: [{ row: 1, field: "email" }],
    });
    await expectNothingWritten(before);
  });
});

describe("the organization and the person who runs importPeople", () => {
  async function banned(email: string, role: "user" | "admin", until?: Date) {
    const { id } = await createUser({ email, role });
    await prisma.user.update({
      where: { id },
      data: { banned: true, banExpires: until ?? null },
    });
    return id;
  }

  it.each([true, false])(
    "are refused for an unknown organization (dry run: %s)",
    async (dryRun) => {
      const before = await accountTables();

      await expect(
        importFile(peopleFile(ANNA), { organizationSlug: "gamma", dryRun }),
      ).rejects.toMatchObject({
        name: "ImportRefusedError",
        reason: "unknown-organization",
      });
      await expectNothingWritten(before);
    },
  );

  it.each<[string, () => Promise<unknown>, string]>([
    ["an unknown person", async () => undefined, "nobody@example.com"],
    [
      "an owner of another organization",
      async () => undefined,
      "celina@example.com",
    ],
    [
      "a person without a membership",
      () => createUser({ email: "guest@example.com" }),
      "guest@example.com",
    ],
    [
      "a member",
      async () => {
        const { id } = await createUser({ email: "clerk@example.com" });
        await addToOrganization(ORG_A, id, "member");
      },
      "clerk@example.com",
    ],
    [
      "an administrator of the organization",
      async () => {
        const { id } = await createUser({ email: "lead@example.com" });
        await addToOrganization(ORG_A, id, "admin");
      },
      "lead@example.com",
    ],
    [
      "a suspended administrator of the app",
      () => banned("former@example.com", "admin"),
      "former@example.com",
    ],
    [
      "an administrator of the app who is suspended for a time",
      () =>
        banned(
          "former@example.com",
          "admin",
          new Date("2099-01-01T00:00:00.000Z"),
        ),
      "former@example.com",
    ],
    [
      "a suspended owner",
      async () => {
        await addToOrganization(
          ORG_A,
          await banned("former@example.com", "user"),
          "owner",
        );
      },
      "former@example.com",
    ],
  ])("are refused for %s", async (_name, prepare, actorEmail) => {
    await prepare();
    const before = await accountTables();

    for (const dryRun of [true, false]) {
      await expect(
        importFile(peopleFile(ANNA), { actorEmail, dryRun }),
      ).rejects.toMatchObject({
        name: "ImportRefusedError",
        reason: "actor-not-allowed",
      });
    }
    await expectNothingWritten(before);
  });

  it.each<[string, () => Promise<unknown>, string]>([
    ["an owner", async () => undefined, "olga@example.com"],
    [
      "an administrator of the app without a membership",
      async () => undefined,
      "admin@example.com",
    ],
    [
      "a superadmin without a membership",
      () => createUser({ email: "service@example.com", role: "superadmin" }),
      "service@example.com",
    ],
    [
      "an administrator of the app whose suspension has ended",
      () =>
        banned(
          "returned@example.com",
          "admin",
          new Date("2020-01-01T00:00:00.000Z"),
        ),
      "returned@example.com",
    ],
  ])("are accepted for %s", async (_name, prepare, actorEmail) => {
    await prepare();

    await expect(
      importFile(peopleFile(MAREK), { actorEmail }),
    ).resolves.toMatchObject({ created: 1, problems: [] });
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "member" },
    ]);
  });
});

describe("the traces of importPeople", () => {
  it("are one audit entry for each created person, with the role and the status only", async () => {
    await importFile(peopleFile(ANNA, MAREK, PIOTR_BLOCKED));

    expect(audited).toHaveLength(3);
    expect(audited).toEqual(
      expect.arrayContaining([
        {
          organizationId: ORG_A,
          actorUserId: world.olga,
          action: "user.imported",
          entityType: "user",
          entityId: ANNA_ID,
          newData: { role: "owner", status: "active" },
          channel: "SYSTEM",
        },
        {
          organizationId: ORG_A,
          actorUserId: world.olga,
          action: "user.imported",
          entityType: "user",
          entityId: MAREK_ID,
          newData: { role: "member", status: "active" },
          channel: "SYSTEM",
        },
        {
          organizationId: ORG_A,
          actorUserId: world.olga,
          action: "user.imported",
          entityType: "user",
          entityId: PIOTR_ID,
          newData: { role: "member", status: "blocked" },
          channel: "SYSTEM",
        },
      ]),
    );
  });

  it("of one person are written when that person is complete and the next one does not exist yet", async () => {
    const membersAtEachEntry: string[][] = [];
    const usersAtEachEntry: string[][] = [];
    auditProbe.beforeRecord = async () => {
      const users = await prisma.user.findMany({
        where: { id: { in: [ANNA_ID, MAREK_ID] } },
        orderBy: { email: "asc" },
        select: { email: true, members: { select: { role: true } } },
      });
      usersAtEachEntry.push(users.map(({ email }) => email));
      membersAtEachEntry.push(
        users.flatMap(({ members }) => members.map(({ role }) => role)),
      );
    };

    await importFile(peopleFile(ANNA, MAREK));

    expect(usersAtEachEntry).toEqual([
      ["anna@example.com"],
      ["anna@example.com", "marek@example.com"],
    ]);
    expect(membersAtEachEntry).toEqual([["owner"], ["owner", "member"]]);
  });

  it("are no mail, no event and no job when people are created", async () => {
    await importFile(peopleFile(ANNA, MAREK, PIOTR_BLOCKED));

    expect(delivered).toEqual([]);
    expect(enqueued).toEqual([]);
    expect(mail.sent).toEqual([]);
  });

  it("are the event of a suspension, delivered once, when an account that exists is blocked", async () => {
    await importFile(peopleFile(ANNA, MAREK));

    await importFile(peopleFile({ ...MAREK, status: "blocked" }), {
      dryRun: true,
    });
    expect(delivered).toEqual([]);
    await importFile(peopleFile({ ...MAREK, status: "blocked" }));
    await importFile(peopleFile({ ...MAREK, status: "blocked" }));

    expect(delivered).toEqual([
      expect.objectContaining({
        name: "users.banned",
        actorUserId: world.olga,
        payload: {
          userId: MAREK_ID,
          reason: expect.any(String),
          expiresAt: null,
        },
      }),
    ]);
    expect(enqueued).toEqual([]);
    expect(mail.sent).toEqual([]);
  });

  it("are written by a subscriber of the suspension outside the import", async () => {
    await importFile(peopleFile(MAREK));
    subscriberProbe.run = async () => {
      importSeenBySubscriber.push(currentImport() !== undefined);
    };

    await importFile(peopleFile({ ...MAREK, status: "blocked" }));

    expect(importSeenBySubscriber).toEqual([false]);
  });

  it("come after the suspension is saved, so a subscriber reads it", async () => {
    await importFile(peopleFile(MAREK));
    const seen: unknown[] = [];
    subscriberProbe.run = async () => {
      seen.push(
        await prisma.user.findUnique({
          where: { id: MAREK_ID },
          select: { banned: true },
        }),
      );
    };

    await importFile(peopleFile({ ...MAREK, status: "blocked" }));

    expect(seen).toEqual([{ banned: true }]);
  });

  it("would be visible to this test, because the same event outside an import is delivered", async () => {
    await emitEvent(
      { organizationId: ORG_A, actorUserId: null },
      "organizations.member-added",
      { memberId: "member-1", userId: world.olga, role: "owner" },
    );

    expect(delivered).toHaveLength(1);
  });
});
