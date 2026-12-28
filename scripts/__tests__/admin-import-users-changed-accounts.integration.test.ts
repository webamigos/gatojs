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
  auditProbe,
  recordInTheRealRegistry,
  resetRegistryProbe,
} from "@/shared/lib/import/__tests__/import-registry.fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs } from "@/test/logs";
import {
  accountTables,
  addToOrganization,
  ANNA,
  ANNA_ID,
  credentialsOf,
  importFile,
  MAREK,
  MAREK_BLOCKED,
  MAREK_ID,
  MAREK_WITH_HASH,
  membershipsOf,
  ORG_A,
  ORG_B,
  peopleFile,
  PIOTR_BLOCKED,
  PIOTR_ID,
  seedPeopleWorld,
  type PeopleRun,
} from "./admin-import-users.fixture";
import {
  pauseWriteFor,
  type PausedWrite,
} from "./admin-import-users-process.fixture";

const WITH_MEMBERSHIPS = { addMemberships: true };
const AS_ADMIN = { actorEmail: "admin@example.com" };
const CHANGED_AT_ROW_2 =
  "The import stopped at row 2: PersonChangedError. The people of the rows before it are saved. Correct the cause and do a dry run of the same file: it lists a person who was left without a membership, and --add-memberships finishes that person.";

beforeAll(recordInTheRealRegistry);

beforeEach(async () => {
  await resetDatabase();
  resetRegistryProbe();
  await seedPeopleWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function saveMarek(changes: object = {}) {
  return prisma.user.create({
    data: {
      id: MAREK_ID,
      email: "marek@example.com",
      name: "Marek Lis",
      emailVerified: false,
      ...changes,
    },
  });
}

function changeMarek(data: object) {
  return prisma.user.update({ where: { id: MAREK_ID }, data });
}

function suspensionOf(id: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id },
    select: { banned: true, banReason: true, banExpires: true },
  });
}

function auditedPeople() {
  return audited.map((event) => [
    event.action,
    "entityId" in event ? event.entityId : null,
  ]);
}

describe("a person who is blocked by a file", () => {
  it("has the reason in the account and in the audit, for a new and for an existing account", async () => {
    await importFile(peopleFile(MAREK, PIOTR_BLOCKED));
    audited.length = 0;

    await expect(
      importFile(peopleFile({ ...MAREK_WITH_HASH, status: "blocked" })),
    ).resolves.toMatchObject({ blocked: 1, hashesIgnored: [] });

    const blocked = {
      banned: true,
      banReason: "Imported as blocked",
      banExpires: null,
    };
    expect(await suspensionOf(PIOTR_ID)).toEqual(blocked);
    expect(await suspensionOf(MAREK_ID)).toEqual(blocked);
    expect(audited).toEqual([
      expect.objectContaining({
        action: "user.suspended",
        entityId: MAREK_ID,
        newData: { reason: "Imported as blocked", expiresAt: null },
      }),
    ]);
  });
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

  function stoppedWith(message: string) {
    return {
      status: "rejected",
      reason: expect.objectContaining({ name: "ImportCommandError", message }),
    };
  }

  it("is skipped when another run has created the person", async () => {
    const result = await importWith(MAREK_WITH_HASH, {}, async () => {
      await saveMarek();
      await addToOrganization(ORG_A, MAREK_ID, "member");
    });

    expect(result).toMatchObject({
      status: "fulfilled",
      value: { created: 1, skipped: 1, finished: 0, hashesIgnored: [] },
    });
    expect(await membershipsOf(MAREK_ID)).toHaveLength(1);
    expect(auditedPeople()).toEqual([["user.imported", ANNA_ID]]);
  });

  it("is only listed when another run has created the account without a membership", async () => {
    const result = await importWith(MAREK_WITH_HASH, {}, () => saveMarek());

    expect(result).toMatchObject({
      status: "fulfilled",
      value: { created: 1, notMembers: ["marek@example.com"] },
    });
    expect(await membershipsOf(MAREK_ID)).toEqual([]);
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
  });

  it("stops the import with the first cause when somebody else has registered the email", async () => {
    const result = await importWith(MAREK_WITH_HASH, {}, () =>
      createUser({ email: "marek@example.com" }),
    );

    expect(result).toEqual(
      stoppedWith(
        "The import stopped at row 2: APIError. The people of the rows before it are saved. Correct the cause and do a dry run of the same file: it lists a person who was left without a membership, and --add-memberships finishes that person.",
      ),
    );
    expect(await prisma.user.count({ where: { id: MAREK_ID } })).toBe(0);
    expect(await membershipsOf(ANNA_ID)).toHaveLength(1);
  });

  it("is skipped by addMemberships when it is a member now", async () => {
    await saveMarek();

    const result = await importWith(MAREK_WITH_HASH, WITH_MEMBERSHIPS, () =>
      addToOrganization(ORG_A, MAREK_ID, "admin"),
    );

    expect(result).toMatchObject({
      status: "fulfilled",
      value: { skipped: 1, finished: 0, hashesIgnored: [], problems: [] },
    });
    expect(await membershipsOf(MAREK_ID)).toEqual([
      { organizationId: ORG_A, role: "admin" },
    ]);
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
    expect(auditedPeople()).toEqual([["user.imported", ANNA_ID]]);
  });

  it("gets no membership when it is suspended now", async () => {
    await saveMarek();

    const result = await importWith(MAREK_WITH_HASH, WITH_MEMBERSHIPS, () =>
      changeMarek({ banned: true }),
    );

    expect(result).toMatchObject({
      status: "fulfilled",
      value: { finished: 0, stillBlockedEmails: ["marek@example.com"] },
    });
    expect(await membershipsOf(MAREK_ID)).toEqual([]);
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
  });

  it.each<[string, object, PeopleRun]>([
    ["added", MAREK_WITH_HASH, WITH_MEMBERSHIPS],
    ["blocked", MAREK_BLOCKED, {}],
  ])(
    "stops the import when it would be %s but is gone",
    async (_name, row, options) => {
      await saveMarek();

      const result = await importWith(row, options, () =>
        prisma.user.delete({ where: { id: MAREK_ID } }),
      );

      expect(result).toEqual(stoppedWith(CHANGED_AT_ROW_2));
      expect(await prisma.user.count({ where: { id: MAREK_ID } })).toBe(0);
      expect(auditedPeople()).toEqual([["user.imported", ANNA_ID]]);
    },
  );

  it("is skipped by a blocked row when it is blocked already", async () => {
    await saveMarek();

    const result = await importWith(MAREK_BLOCKED, {}, () =>
      changeMarek({ banned: true, banReason: "Left the company" }),
    );

    expect(result).toMatchObject({
      status: "fulfilled",
      value: { skipped: 1, blocked: 0, blockedEmails: [], hashesIgnored: [] },
    });
    expect(await suspensionOf(MAREK_ID)).toMatchObject({
      banReason: "Left the company",
    });
    expect(auditedPeople()).toEqual([["user.imported", ANNA_ID]]);
  });

  it.each(["admin", "superadmin"] as const)(
    "is not blocked by an actor with the role %s when it is a superadmin now",
    async (role) => {
      await createUser({ email: "service@example.com", role });
      await saveMarek();
      await createSession({ userId: MAREK_ID, activeOrganizationId: null });

      const result = await importWith(
        MAREK_BLOCKED,
        { actorEmail: "service@example.com" },
        () => changeMarek({ role: "superadmin" }),
      );

      expect(result).toEqual(stoppedWith(CHANGED_AT_ROW_2));
      expect((await suspensionOf(MAREK_ID)).banned).not.toBe(true);
      expect(await prisma.session.count({ where: { userId: MAREK_ID } })).toBe(
        1,
      );
      expect(auditedPeople()).toEqual([["user.imported", ANNA_ID]]);
    },
  );
});

describe("a new account that is suspended before the import adds it to the organization", () => {
  async function removeTrigger(): Promise<void> {
    await prisma.$executeRawUnsafe(
      "DROP FUNCTION IF EXISTS suspend_marek() CASCADE",
    );
  }

  beforeEach(async () => {
    await removeTrigger();
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION suspend_marek() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.id = '${MAREK_ID}' THEN NEW.banned = true; END IF;
        RETURN NEW;
      END $$`);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER suspend_marek BEFORE INSERT ON users
      FOR EACH ROW EXECUTE FUNCTION suspend_marek()`);
  });

  afterEach(removeTrigger);

  it("stays blocked, without access, and does not count as created", async () => {
    await expect(
      importFile(peopleFile(ANNA, MAREK_WITH_HASH)),
    ).resolves.toMatchObject({
      created: 1,
      roles: { owner: 1 },
      stillBlocked: 1,
      stillBlockedEmails: ["marek@example.com"],
      hashesIgnored: [],
    });

    expect(await membershipsOf(MAREK_ID)).toEqual([]);
    expect(await credentialsOf(MAREK_ID)).toEqual([]);
    expect(auditedPeople()).toEqual([["user.imported", ANNA_ID]]);
  });
});

describe("the problem of a row whose account may not change", () => {
  async function problemsOf(row: object, options: PeopleRun) {
    const before = await accountTables();
    const { problems } = await importFile(peopleFile(ANNA, row), options);
    expect(await accountTables()).toEqual(before);
    return problems;
  }

  it("says that the actor cannot block themselves", async () => {
    await saveMarek();
    await addToOrganization(ORG_A, MAREK_ID, "owner");

    expect(
      await problemsOf(MAREK_BLOCKED, { actorEmail: "marek@example.com" }),
    ).toEqual([
      {
        row: 2,
        field: "status",
        message: "the person who runs the import cannot block themselves",
      },
    ]);
  });

  it("says that an administrator of the app cannot be blocked", async () => {
    await saveMarek({ role: "admin" });

    expect(await problemsOf(MAREK_BLOCKED, AS_ADMIN)).toEqual([
      {
        row: 2,
        field: "status",
        message: "a file cannot block an administrator of the app",
      },
    ]);
  });

  it("says who can block a member of another organization", async () => {
    await saveMarek();
    await addToOrganization(ORG_B, MAREK_ID, "member");

    expect(await problemsOf(MAREK_BLOCKED, {})).toEqual([
      {
        row: 2,
        field: "status",
        message:
          "the person is also a member of another organization, so only an administrator of the app can block them",
      },
    ]);
  });

  it("says that the email belongs to another account", async () => {
    await createUser({ email: "marek@example.com" });

    expect(await problemsOf(MAREK, {})).toEqual([
      {
        row: 2,
        field: "email",
        message:
          "another account has this email, and it is not the account of this row. Remove the row and invite the person in the app",
      },
    ]);
  });

  it("says that the account of the old id has another email", async () => {
    await saveMarek({ email: "marek.lis@example.com" });

    expect(await problemsOf(MAREK, WITH_MEMBERSHIPS)).toEqual([
      {
        row: 2,
        field: "email",
        message:
          "the account of this sourceId has another email in the app: marek.lis@example.com. For the same person write that email in the file. For somebody else use another source",
      },
    ]);
  });

  it("says that sessions outside the database cannot be ended", async () => {
    const { auth } = await import("@/shared/lib/auth");
    await saveMarek();
    Reflect.set(auth.options, "secondaryStorage", {});
    try {
      expect(await problemsOf(MAREK_BLOCKED, AS_ADMIN)).toEqual([
        {
          row: 2,
          field: "status",
          message:
            "secondary storage keeps sessions that this script cannot end, so the person cannot be blocked here",
        },
      ]);
    } finally {
      Reflect.deleteProperty(auth.options, "secondaryStorage");
    }
  });
});

describe("the hash of a row", () => {
  it("is not listed by a dry run for a member, because nothing is added", async () => {
    await importFile(peopleFile(ANNA, MAREK_WITH_HASH));

    await expect(
      importFile(peopleFile(ANNA, MAREK_WITH_HASH), {
        ...WITH_MEMBERSHIPS,
        dryRun: true,
      }),
    ).resolves.toMatchObject({ skipped: 2, hashesIgnored: [] });
  });
});

describe("a date with an offset", () => {
  it("is saved as the same moment", async () => {
    await importFile(
      peopleFile({ ...MAREK, createdAt: "2024-04-02T11:30:00.000+02:00" }),
    );

    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: MAREK_ID },
        select: { createdAt: true },
      }),
    ).toEqual({ createdAt: new Date("2024-04-02T09:30:00.000Z") });
  });
});

describe("a file of 501 people who all have an account", () => {
  it("creates nobody and skips everybody", async () => {
    const file = peopleFile(
      ...Array.from({ length: 501 }, (_, index) => ({
        ...PIOTR_BLOCKED,
        sourceId: `old-${index}`,
        email: `old-${index}@example.com`,
      })),
    );
    const { createdBlocked, users } = await importFile(file, { dryRun: true });
    expect(createdBlocked).toBe(501);
    await prisma.user.createMany({
      data: Object.entries(users).map(([sourceId, id]) => ({
        id,
        email: `${sourceId}@example.com`,
        name: "Piotr Sowa",
        emailVerified: true,
        banned: true,
      })),
    });

    await expect(importFile(file)).resolves.toMatchObject({
      createdBlocked: 0,
      skipped: 501,
      problems: [],
    });
    expect(audited).toEqual([]);
  });
});

describe("an audit entry that cannot be written in a call without a watch", () => {
  it("is logged with its own error, and the person is saved", async () => {
    auditProbe.beforeRecord = async () => {
      throw new RangeError("the audit storage is full");
    };
    const logs = captureLogs();
    try {
      await expect(importFile(peopleFile(MAREK))).resolves.toMatchObject({
        created: 1,
      });
    } finally {
      logs.restore();
    }

    const failures = JSON.stringify(
      logs.records.filter(({ level }) => level === "error"),
    );
    expect(failures).toContain("RangeError");
    expect(failures).not.toContain("TypeError");
    expect(await membershipsOf(MAREK_ID)).toHaveLength(1);
  });
});
