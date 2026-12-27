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

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { archiveRequestCommand } from "../services/commands/archive-request-command";
import { restoreRequestCommand } from "../services/commands/restore-request-command";
import {
  audits,
  forgetArchiveTraces,
  received,
  recordArchiveTraces,
  seedArchive,
  storedArchive,
} from "./archive-fixture";
import {
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";

const NOT_FOUND = {
  success: false,
  code: "core.record-not-found",
  error: "The record was not found",
};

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

const INVALID_INPUT = {
  success: false,
  code: "core.invalid-input",
  error: "Invalid data",
};

const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};

const CONFIRMATION_REQUIRED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};

const ACTIVE_ROW = {
  status: "draft",
  number: "REQ/1/01/2027",
  title: "Seeded",
  archivedAt: null,
  archivedById: null,
  archiveReason: null,
};

let world: World;
let request: string;
let archived: string;
let foreign: string;
let foreignArchived: string;

async function untouched() {
  return [
    await storedArchive(request),
    await storedArchive(archived),
    await storedArchive(foreign),
    await storedArchive(foreignArchived),
  ];
}

async function expectNothingHappened(): Promise<void> {
  expect(await untouched()).toEqual([
    ACTIVE_ROW,
    {
      ...ACTIVE_ROW,
      number: "REQ/2/01/2027",
      archivedAt: "2027-01-04 10:00:00.000000",
      archivedById: world.basia.id,
      archiveReason: "Older",
    },
    ACTIVE_ROW,
    {
      ...ACTIVE_ROW,
      number: "REQ/2/01/2027",
      archivedAt: "2027-01-04 10:00:00.000000",
      archivedById: world.celina.id,
      archiveReason: "Secret of B",
    },
  ]);
  expect(audits).toEqual([]);
  expect(received).toEqual([]);
}

function recordLogLines(): string[] {
  vi.stubEnv("LOG_LEVEL", "debug");
  vi.stubEnv("LOG_FORMAT", "json");
  const lines: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    lines.push(String(chunk));
    return true;
  });
  return lines;
}

beforeAll(recordArchiveTraces);

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-05T10:00:00.000Z"),
  });
  world = await createWorld();
  const seeded = { organizationId: world.orgA, createdById: world.anna.id };
  request = await seedRequest({ ...seeded, number: "REQ/1/01/2027" });
  archived = await seedRequest({ ...seeded, number: "REQ/2/01/2027" });
  await seedArchive(archived, {
    archivedAt: "2027-01-04T10:00:00.000Z",
    archivedById: world.basia.id,
    reason: "Older",
  });
  foreign = await seedRequest({
    organizationId: world.orgB,
    number: "REQ/1/01/2027",
  });
  foreignArchived = await seedRequest({
    organizationId: world.orgB,
    number: "REQ/2/01/2027",
  });
  await seedArchive(foreignArchived, {
    archivedAt: "2027-01-04T10:00:00.000Z",
    archivedById: world.celina.id,
    reason: "Secret of B",
  });
  await signInAs(world.anna, world.orgA);
  forgetArchiveTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_update() CASCADE",
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("requests.archive", () => {
  it("stores the time, the person and the reason, and keeps the status", async () => {
    expect(
      await archiveRequestCommand({
        recordId: request,
        reason: "  Duplicate ",
      }),
    ).toEqual({ success: true, data: { recordId: request } });

    expect(await storedArchive(request)).toEqual({
      status: "draft",
      number: "REQ/1/01/2027",
      title: "Seeded",
      archivedAt: "2027-01-05 10:00:00.000000",
      archivedById: world.anna.id,
      archiveReason: "Duplicate",
    });
    expect(await historyOf(request)).toEqual([]);
  });

  it("writes the reason to the audit row and not to the event", async () => {
    await archiveRequestCommand({ recordId: request, reason: "Duplicate" });

    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.archived",
        entityType: "requests.request",
        entityId: request,
        organizationId: world.orgA,
        actorUserId: world.anna.id,
        newData: { reason: "Duplicate" },
      }),
    ]);
    expect(received).toEqual([
      expect.objectContaining({
        name: "requests.archived",
        organizationId: world.orgA,
        actorUserId: world.anna.id,
        payload: { recordId: request },
      }),
    ]);
    expect(JSON.stringify(received)).not.toContain("Duplicate");
  });

  it("asks for no reason, because it is optional here", async () => {
    expect(await archiveRequestCommand({ recordId: request })).toMatchObject({
      success: true,
    });
    expect(await storedArchive(request)).toMatchObject({
      archivedAt: "2027-01-05 10:00:00.000000",
      archiveReason: null,
    });
    expect(audits[0]?.newData).toBeUndefined();
  });

  it("refuses the second call and keeps the first time and reason", async () => {
    await archiveRequestCommand({ recordId: request, reason: "First" });
    vi.setSystemTime(new Date("2027-01-06T10:00:00.000Z"));

    expect(
      await archiveRequestCommand({ recordId: request, reason: "Second" }),
    ).toEqual(ALREADY_ARCHIVED);
    expect(await storedArchive(request)).toMatchObject({
      archivedAt: "2027-01-05 10:00:00.000000",
      archiveReason: "First",
    });
    expect(audits).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it("lets one of 20 calls at once win", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        archiveRequestCommand({ recordId: request }),
      ),
    );

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(
      results.filter(({ code }) => code === "core.already-archived"),
    ).toHaveLength(19);
    expect(audits).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it("keeps the reason of the call that won", async () => {
    const [first, second] = await Promise.all([
      archiveRequestCommand({ recordId: request, reason: "First" }),
      archiveRequestCommand({ recordId: request, reason: "Second" }),
    ]);
    const reason = first.success ? "First" : "Second";

    expect(first.success ? second : first).toEqual(ALREADY_ARCHIVED);
    expect((await storedArchive(request))?.archiveReason).toBe(reason);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.archived",
        newData: { reason },
      }),
    ]);
  });
});

describe("requests.restore", () => {
  it("empties the columns, and the reason stays only in the first audit row", async () => {
    await archiveRequestCommand({ recordId: request, reason: "Duplicate" });

    expect(await restoreRequestCommand({ recordId: request })).toEqual({
      success: true,
      data: { recordId: request },
    });

    expect(await storedArchive(request)).toEqual(ACTIVE_ROW);
    expect(audits).toHaveLength(2);
    expect(audits[0]?.newData).toEqual({ reason: "Duplicate" });
    expect(audits[1]).toMatchObject({
      action: "record.restored",
      entityType: "requests.request",
      entityId: request,
      organizationId: world.orgA,
      actorUserId: world.anna.id,
    });
    expect(JSON.stringify(audits[1])).not.toContain("Duplicate");
    expect(received.map(({ name, payload }) => ({ name, payload }))).toEqual([
      { name: "requests.archived", payload: { recordId: request } },
      { name: "requests.restored", payload: { recordId: request } },
    ]);
  });

  it("lets the next archive start without a reason", async () => {
    await archiveRequestCommand({ recordId: request, reason: "Duplicate" });
    await restoreRequestCommand({ recordId: request });
    await archiveRequestCommand({ recordId: request });

    expect(await storedArchive(request)).toMatchObject({
      archivedAt: "2027-01-05 10:00:00.000000",
      archiveReason: null,
    });
  });

  it("restores a request that SQL archived between two milliseconds", async () => {
    await seedArchive(request, {
      archivedAt: "2027-01-04T10:00:00.123456Z",
      archivedById: world.basia.id,
    });

    expect(await restoreRequestCommand({ recordId: request })).toMatchObject({
      success: true,
    });
    expect(await storedArchive(request)).toEqual(ACTIVE_ROW);
  });

  it("lets one of two calls at once win", async () => {
    const results = await Promise.all([
      restoreRequestCommand({ recordId: archived }),
      restoreRequestCommand({ recordId: archived }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([NOT_ARCHIVED]);
    expect(audits).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it("refuses a request that is not archived", async () => {
    expect(await restoreRequestCommand({ recordId: request })).toEqual(
      NOT_ARCHIVED,
    );
    await expectNothingHappened();
  });
});

describe.each([
  ["requests.archive", archiveRequestCommand],
  ["requests.restore", restoreRequestCommand],
])("%s that must not reach a row", (_key, command) => {
  it("does not find a request of another organization or an unknown one", async () => {
    for (const recordId of [foreign, foreignArchived, UNKNOWN_ID]) {
      expect(await command({ recordId })).toEqual(NOT_FOUND);
    }
    await expectNothingHappened();
  });

  it.each([
    undefined,
    null,
    {},
    { recordId: "REQ/1/01/2027" },
    { recordId: { not: null } },
  ])("refuses the input %j", async (input) => {
    expect(await command(input)).toEqual(INVALID_INPUT);
    await expectNothingHappened();
  });

  it("is denied to a member", async () => {
    await signInAs(world.basia, world.orgA);

    for (const recordId of [request, archived]) {
      expect(await command({ recordId })).toEqual(DENIED);
    }
    await expectNothingHappened();
  });

  it("asks for the confirmation of this organization in service mode", async () => {
    await signInAs(world.support, world.orgA);

    for (const recordId of [request, archived]) {
      expect(await command({ recordId })).toEqual(CONFIRMATION_REQUIRED);
      expect(
        await command(
          { recordId },
          { serviceModeConfirmed: true, organizationId: world.orgB },
        ),
      ).toEqual(CONFIRMATION_REQUIRED);
    }
    await expectNothingHappened();
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    for (const recordId of [request, archived]) {
      await expect(command({ recordId })).rejects.toMatchObject({
        digest: "NEXT_REDIRECT;replace;/sign-in;307;",
      });
    }
    await expectNothingHappened();
  });
});

describe("the reason of requests.archive", () => {
  it("cannot have a null character, which the database refuses", async () => {
    expect(
      await archiveRequestCommand({ recordId: request, reason: "a\u0000b" }),
    ).toEqual(INVALID_INPUT);
    await expectNothingHappened();
  });

  it("cannot have half of a character, and can have an emoji", async () => {
    expect(
      await archiveRequestCommand({ recordId: request, reason: "x\ud800" }),
    ).toEqual(INVALID_INPUT);
    await expectNothingHappened();

    expect(
      await archiveRequestCommand({
        recordId: request,
        reason: "Sold \ud83d\ude00",
      }),
    ).toMatchObject({ success: true });
    expect((await storedArchive(request))?.archiveReason).toBe(
      "Sold \u{1f600}",
    );
  });

  it("can have 1,000 characters and not 1,001", async () => {
    expect(
      await archiveRequestCommand({
        recordId: request,
        reason: "x".repeat(1_001),
      }),
    ).toEqual({
      success: false,
      code: "core.archive-reason-too-long",
      error: "The reason for archiving can have at most 1,000 characters",
    });
    await expectNothingHappened();
    expect(
      await archiveRequestCommand({
        recordId: request,
        reason: "x".repeat(1_000),
      }),
    ).toMatchObject({ success: true });
    expect((await storedArchive(request))?.archiveReason).toBe(
      "x".repeat(1_000),
    );
  });

  it("is in no log line, whether the archive succeeds, is refused or fails", async () => {
    const lines = recordLogLines();
    const reason = "password: hunter2, Desk was bought twice";

    const succeeded = await archiveRequestCommand({
      recordId: request,
      reason,
    });
    const refused = await archiveRequestCommand({ recordId: request, reason });
    await restoreRequestCommand({ recordId: request });
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION refuse_update() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'the test refuses this update'; END $$`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_update BEFORE UPDATE ON requests
       FOR EACH ROW EXECUTE FUNCTION refuse_update()`,
    );
    const failed = await archiveRequestCommand({ recordId: request, reason });
    vi.mocked(process.stdout.write).mockRestore();

    expect(succeeded.success).toBe(true);
    expect(refused).toEqual(ALREADY_ARCHIVED);
    expect(failed).toEqual({
      success: false,
      code: "requests.archive-failed",
      error: "The request could not be archived",
    });
    expect(lines.join("\n")).toContain("requests.archive-failed");
    expect(lines.join("\n")).not.toContain("hunter2");
    expect(lines.join("\n")).not.toContain("bought twice");
    expect(audits.map(({ newData }) => newData)).toEqual([
      { reason: "password: hunter2, Desk was bought twice" },
      undefined,
    ]);
  });
});

const auditLogsInstalled =
  Object.keys(import.meta.glob("../../audit-logs/module.ts")).length > 0;

describe.skipIf(!auditLogsInstalled)("the audit log of a request", () => {
  it("keeps the reason as it was typed after a restore", async () => {
    await archiveRequestCommand({
      recordId: request,
      reason: "password: hunter2",
    });
    vi.setSystemTime(new Date("2027-01-05T10:00:01.000Z"));
    await restoreRequestCommand({ recordId: request });

    expect(
      await withoutTenantScope(
        "test assertion",
        () =>
          prisma.$queryRaw`
            SELECT action, entity_type, entity_id, user_id::text, new_data,
                   organization_id::text
              FROM audit_logs WHERE action LIKE 'record.%' ORDER BY action`,
      ),
    ).toEqual([
      {
        action: "record.archived",
        entity_type: "requests.request",
        entity_id: request,
        user_id: world.anna.id,
        new_data: { reason: "password: hunter2" },
        organization_id: world.orgA,
      },
      {
        action: "record.restored",
        entity_type: "requests.request",
        entity_id: request,
        user_id: world.anna.id,
        new_data: null,
        organization_id: world.orgA,
      },
    ]);
  });
});
