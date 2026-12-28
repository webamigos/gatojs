import {
  afterAll,
  afterEach,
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
import { recordVersion } from "@/shared/lib/commands/record-version";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { archiveRequestCommand } from "../services/commands/archive-request-command";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { restoreRequestCommand } from "../services/commands/restore-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { updateRequestCommand } from "../services/commands/update-request-command";
import { getRequestQuery } from "../services/queries/get-request-query";
import {
  amountOf,
  createWorld,
  seedRequest,
  signInAs,
  waitForBlockedQueries,
  type World,
} from "./requests-fixture";

const VERSION = "2026-03-01T10:00:00.123Z";
const STALE_VERSION = "2026-03-01T09:00:00.000Z";
const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";

const CHANGED = {
  success: false,
  code: "core.record-changed",
  error: "Somebody saved this record first. Your changes are not saved.",
};

const NOT_FOUND = {
  success: false,
  code: "core.record-not-found",
  error: "The record was not found",
};

const INVALID_INPUT = {
  success: false,
  code: "core.invalid-input",
  error: "Invalid data",
};

const CONFIRMATION_REQUIRED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};

let world: World;
let request: string;
let neighbour: string;

async function storeUpdatedAt(id: string, updatedAt: string): Promise<void> {
  await withoutTenantScope(
    "test seed",
    () =>
      prisma.$executeRaw`UPDATE requests SET updated_at = ${updatedAt}::timestamptz WHERE id = ${id}::uuid`,
  );
}

async function storedRequest(id: string) {
  const [row] = await withoutTenantScope(
    "test assertion",
    () =>
      prisma.$queryRaw<{ title: string; status: string; updated: string }[]>`
        SELECT title, status,
          to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS updated
        FROM requests WHERE id = ${id}::uuid`,
  );
  return row ?? null;
}

async function titleOf(id: string): Promise<string | undefined> {
  return (await storedRequest(id))?.title;
}

async function expectUntouched(id: string): Promise<void> {
  expect(await storedRequest(id)).toEqual({
    title: "Seeded",
    status: "draft",
    updated: "2026-03-01 10:00:00.123000",
  });
}

async function draft(organizationId: string, number: string): Promise<string> {
  const id = await seedRequest({ organizationId, number });
  await storeUpdatedAt(id, VERSION);
  return id;
}

async function loadedVersion(id: string): Promise<string> {
  const loaded = await getRequestQuery(id);
  if (loaded === null) {
    throw new Error("the request was not loaded");
  }
  return recordVersion(loaded.updatedAt);
}

async function whileTheRowIsLocked<T>(
  id: string,
  start: () => Promise<T>[],
): Promise<T[]> {
  const saves = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const started = start();
      await waitForBlockedQueries(started.length);
      return { started };
    },
    { timeout: 20_000 },
  );
  return Promise.all(saves.started);
}

beforeEach(async () => {
  world = await createWorld();
  request = await draft(world.orgA, "REQ/1/03/2026");
  neighbour = await draft(world.orgA, "REQ/2/03/2026");
  await signInAs(world.anna, world.orgA);
});

afterEach(async () => {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_update() CASCADE",
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("requests.update with the version the request was loaded with", () => {
  it("saves the title of this request and of no other", async () => {
    expect(
      await updateRequestCommand({
        id: request,
        title: "First",
        version: VERSION,
      }),
    ).toMatchObject({ success: true });

    expect(await storedRequest(request)).toMatchObject({
      title: "First",
      status: "draft",
    });
    await expectUntouched(neighbour);
  });

  it.each([
    "2026-03-01T10:00:00.123000Z",
    "2026-03-01T10:00:00.123456Z",
    "2026-03-01T10:00:00.123999Z",
  ])("saves a row the database wrote at %s", async (writtenAt) => {
    await storeUpdatedAt(request, writtenAt);

    expect(await loadedVersion(request)).toBe("2026-03-01T10:00:00.123Z");
    expect(
      await updateRequestCommand({
        id: request,
        title: "First",
        version: "2026-03-01T10:00:00.123Z",
      }),
    ).toMatchObject({ success: true });
    expect(await titleOf(request)).toBe("First");
  });

  it.each(["2026-03-01T10:00:00.122999Z", "2026-03-01T10:00:00.124000Z"])(
    "refuses a row the database wrote at %s",
    async (writtenAt) => {
      await storeUpdatedAt(request, writtenAt);

      expect(
        await updateRequestCommand({
          id: request,
          title: "Second",
          version: "2026-03-01T10:00:00.123Z",
        }),
      ).toEqual(CHANGED);
      expect(await titleOf(request)).toBe("Seeded");
    },
  );
});

describe("requests.update of the amount", () => {
  it("saves the amount of this request and of no other", async () => {
    expect(
      await updateRequestCommand({
        id: request,
        title: "First",
        amount: 13_000,
        version: VERSION,
      }),
    ).toMatchObject({ success: true });

    expect(await titleOf(request)).toBe("First");
    expect(await amountOf(request)).toBe(13_000);
    expect(await amountOf(neighbour)).toBe(0);
  });

  it("keeps the amount when only the title was sent", async () => {
    const server = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/3/03/2026",
      amount: 12_000,
    });
    await storeUpdatedAt(server, VERSION);

    expect(
      await updateRequestCommand({
        id: server,
        title: "First",
        version: VERSION,
      }),
    ).toMatchObject({ success: true });

    expect(await amountOf(server)).toBe(12_000);
  });

  it.each([-1, 1.5, "12000", null, 2_147_483_648])(
    "refuses the amount %j",
    async (amount) => {
      expect(
        await updateRequestCommand({
          id: request,
          title: "First",
          amount,
          version: VERSION,
        }),
      ).toEqual(INVALID_INPUT);
      await expectUntouched(request);
    },
  );
});

describe("two people who edit one request", () => {
  it("the second save is refused, and succeeds with the version loaded after it", async () => {
    const versionOfAnna = await loadedVersion(request);
    await signInAs(world.basia, world.orgA);
    const versionOfBasia = await loadedVersion(request);

    await signInAs(world.anna, world.orgA);
    expect(
      await updateRequestCommand({
        id: request,
        title: "First",
        version: versionOfAnna,
      }),
    ).toMatchObject({ success: true });

    await signInAs(world.basia, world.orgA);
    expect(
      await updateRequestCommand({
        id: request,
        title: "Second",
        version: versionOfBasia,
      }),
    ).toEqual(CHANGED);
    expect(await titleOf(request)).toBe("First");

    expect(
      await updateRequestCommand({
        id: request,
        title: "Second",
        version: await loadedVersion(request),
      }),
    ).toMatchObject({ success: true });
    expect(await titleOf(request)).toBe("Second");
  });

  it("of two saves at the same time one succeeds and one is refused", async () => {
    const results = await whileTheRowIsLocked(request, () => [
      updateRequestCommand({ id: request, title: "First", version: VERSION }),
      updateRequestCommand({ id: request, title: "Second", version: VERSION }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([CHANGED]);
    expect(await titleOf(request)).toBe(
      results[0]?.success ? "First" : "Second",
    );
  });

  it("the same save sent twice is refused the second time", async () => {
    const input = { id: request, title: "First", version: VERSION };

    expect(await updateRequestCommand(input)).toMatchObject({ success: true });
    expect(await updateRequestCommand(input)).toEqual(CHANGED);
  });

  it("a request deleted in the meantime is not found", async () => {
    expect(await deleteRequestCommand({ id: request })).toMatchObject({
      success: true,
    });
    await signInAs(world.basia, world.orgA);

    expect(
      await updateRequestCommand({
        id: request,
        title: "Second",
        version: VERSION,
      }),
    ).toEqual(NOT_FOUND);
    expect(await storedRequest(request)).toBeNull();
  });

  it("a change of the status in the meantime refuses the save", async () => {
    expect(
      await transitionRequestCommand({
        recordId: request,
        transition: "submit",
        from: "draft",
      }),
    ).toMatchObject({ success: true });
    await signInAs(world.basia, world.orgA);

    expect(
      await updateRequestCommand({
        id: request,
        title: "Second",
        version: VERSION,
      }),
    ).toEqual(CHANGED);
    expect(await storedRequest(request)).toMatchObject({
      title: "Seeded",
      status: "submitted",
    });
  });
});

describe("an edit form that was open before the archive", () => {
  it.each([
    ["loaded before it", () => Promise.resolve(VERSION)],
    ["of the archived request", () => loadedVersion(request)],
  ])(
    "does not change the archived request with the version %s",
    async (_which, versionToSend) => {
      expect(await archiveRequestCommand({ recordId: request })).toMatchObject({
        success: true,
      });
      const before = await storedRequest(request);
      const version = await versionToSend();

      expect(
        await updateRequestCommand({ id: request, title: "Second", version }),
      ).toEqual(NOT_FOUND);
      expect(await storedRequest(request)).toEqual(before);
      expect(before).toMatchObject({ title: "Seeded", status: "draft" });
    },
  );

  it("is refused after the restore, and saves with the version loaded then", async () => {
    await archiveRequestCommand({ recordId: request });
    expect(await restoreRequestCommand({ recordId: request })).toMatchObject({
      success: true,
    });

    expect(
      await updateRequestCommand({
        id: request,
        title: "Second",
        version: VERSION,
      }),
    ).toEqual(CHANGED);
    expect(await titleOf(request)).toBe("Seeded");
    expect(
      await updateRequestCommand({
        id: request,
        title: "Second",
        version: await loadedVersion(request),
      }),
    ).toMatchObject({ success: true });
    expect(await titleOf(request)).toBe("Second");
  });
});

describe("requests.update from another organization", () => {
  it.each([
    ["the right version", VERSION],
    ["an old version", STALE_VERSION],
  ])("does not find the request with %s", async (_name, version) => {
    await signInAs(world.celina, world.orgB);

    expect(
      await updateRequestCommand({ id: request, title: "Second", version }),
    ).toEqual(NOT_FOUND);
    await expectUntouched(request);
  });

  it("gives the same answer for a request that does not exist", async () => {
    expect(
      await updateRequestCommand({
        id: UNKNOWN_ID,
        title: "Second",
        version: VERSION,
      }),
    ).toEqual(NOT_FOUND);
  });
});

describe("requests.update that must not reach the row", () => {
  it.each([
    ["no version", { title: "Second" }],
    ["an empty version", { title: "Second", version: "" }],
    ["a version of null", { title: "Second", version: null }],
    ["a date as the version", { title: "Second", version: "2026-03-01" }],
    ["a word as the version", { title: "Second", version: "yesterday" }],
    ["an empty title", { title: "", version: VERSION }],
    ["a title of spaces", { title: "   ", version: VERSION }],
    ["a title of 201 characters", { title: "x".repeat(201), version: VERSION }],
    [
      "an id that is not a uuid",
      { id: "not-a-uuid", title: "Second", version: VERSION },
    ],
  ])("refuses %s", async (_name, input) => {
    expect(await updateRequestCommand({ id: request, ...input })).toEqual(
      INVALID_INPUT,
    );
    await expectUntouched(request);
  });

  it("asks for the confirmation of this organization in service mode", async () => {
    await signInAs(world.support, world.orgA);
    const input = { id: request, title: "First", version: VERSION };

    expect(await updateRequestCommand(input)).toEqual(CONFIRMATION_REQUIRED);
    expect(
      await updateRequestCommand(input, {
        serviceModeConfirmed: true,
        organizationId: world.orgB,
      }),
    ).toEqual(CONFIRMATION_REQUIRED);
    await expectUntouched(request);
    expect(
      await updateRequestCommand(input, {
        serviceModeConfirmed: true,
        organizationId: world.orgA,
      }),
    ).toMatchObject({ success: true });
    expect(await titleOf(request)).toBe("First");
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    await expect(
      updateRequestCommand({ id: request, title: "First", version: VERSION }),
    ).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
    await expectUntouched(request);
  });

  it("reports a failing database as a failed save, not as a changed request", async () => {
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION refuse_update() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'the test refuses this update'; END $$`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER refuse_update BEFORE UPDATE ON requests
       FOR EACH ROW EXECUTE FUNCTION refuse_update()`,
    );

    expect(
      await updateRequestCommand({
        id: request,
        title: "First",
        version: VERSION,
      }),
    ).toEqual({
      success: false,
      code: "requests.update-failed",
      error: "The changes could not be saved",
    });
    await expectUntouched(request);
  });
});
