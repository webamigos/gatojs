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
import { archiveCompanyCommand } from "../services/commands/archive-company-command";
import { restoreCompanyCommand } from "../services/commands/restore-company-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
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
let worse: string;
let better: string;
let archived: string;
let foreign: string;

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  worse = await seedCompany(world.orgA, "Northwind", { city: "Gdynia" });
  better = await seedCompany(world.orgA, "Northwind Traders");
  archived = await seedCompany(world.orgA, "Old", {
    archivedAt: SAVED_AT,
    archivedById: world.olga.id,
    duplicateOfId: better,
  });
  foreign = await seedCompany(world.orgB, "Foreign");
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("archiving a company", () => {
  it("saves who and when, and keeps the data", async () => {
    expect(await archiveCompanyCommand({ recordId: worse })).toEqual({
      success: true,
      data: { recordId: worse },
    });

    expect(await storedCompany(worse)).toMatchObject({
      name: "Northwind",
      city: "Gdynia",
      archivedAt: new Date("2027-03-01T10:00:00.000Z"),
      archivedById: world.olga.id,
      duplicateOfId: null,
    });
    expect(await storedCompany(better)).toMatchObject({ archivedAt: null });
  });

  it("links the better company", async () => {
    expect(
      await archiveCompanyCommand({ recordId: worse, duplicateOfId: better }),
    ).toEqual({ success: true, data: { recordId: worse } });

    expect(await storedCompany(worse)).toMatchObject({
      archivedAt: new Date("2027-03-01T10:00:00.000Z"),
      duplicateOfId: better,
    });
    expect(await storedCompany(better)).toMatchObject({
      archivedAt: null,
      duplicateOfId: null,
      updatedAt: SAVED_AT,
    });
  });

  it("sends an event with only the id and writes one entry of the log", async () => {
    await archiveCompanyCommand({ recordId: worse, duplicateOfId: better });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.company-archived",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { recordId: worse },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.archived",
        entityType: "contacts.company",
        entityId: worse,
        organizationId: world.orgA,
        actorUserId: world.olga.id,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/northwind|gdynia/i);
  });

  it("works once: the second call keeps the first moment and link", async () => {
    await archiveCompanyCommand({ recordId: worse });
    vi.setSystemTime(new Date("2027-03-02T10:00:00.000Z"));

    expect(
      await archiveCompanyCommand({ recordId: worse, duplicateOfId: better }),
    ).toEqual(ALREADY_ARCHIVED);
    expect(await storedCompany(worse)).toMatchObject({
      archivedAt: new Date("2027-03-01T10:00:00.000Z"),
      duplicateOfId: null,
    });
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it("at the same moment twice works once", async () => {
    const results = await Promise.all([
      archiveCompanyCommand({ recordId: worse }),
      archiveCompanyCommand({ recordId: worse }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      ALREADY_ARCHIVED,
    ]);
    expect(received).toHaveLength(1);
  });
});

describe("a company that stays active", () => {
  afterEach(async () => {
    expect(await storedCompany(worse)).toMatchObject({
      archivedAt: null,
      archivedById: null,
      duplicateOfId: null,
      updatedAt: SAVED_AT,
    });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.each([
    ["of itself", () => worse],
    ["of an archived company", () => archived],
    ["of a company of B", () => foreign],
    ["of an unknown company", () => UNKNOWN_ID],
    ["of a text that is not an id", () => "Northwind"],
    ["of null", () => null],
  ])("when it would be a duplicate %s", async (_name, duplicateOfId) => {
    expect(
      await archiveCompanyCommand({
        recordId: worse,
        duplicateOfId: duplicateOfId(),
      }),
    ).toEqual(INVALID_INPUT);
  });

  it("when the database refuses the write", async () => {
    await refuseWrites();

    expect(await archiveCompanyCommand({ recordId: worse })).toEqual(
      SAVE_FAILED,
    );
  });
});

describe("restoring a company", () => {
  it("clears the archive and the link to the better one", async () => {
    expect(await restoreCompanyCommand({ recordId: archived })).toEqual({
      success: true,
      data: { recordId: archived },
    });

    expect(await storedCompany(archived)).toMatchObject({
      name: "Old",
      archivedAt: null,
      archivedById: null,
      duplicateOfId: null,
    });
  });

  it("clears only its own link", async () => {
    const other = await seedCompany(world.orgA, "Older", {
      archivedAt: SAVED_AT,
      archivedById: world.olga.id,
      duplicateOfId: better,
    });

    await restoreCompanyCommand({ recordId: archived });

    expect(await storedCompany(other)).toMatchObject({
      archivedAt: SAVED_AT,
      duplicateOfId: better,
    });
  });

  it("sends an event with only the id and writes one entry of the log", async () => {
    await restoreCompanyCommand({ recordId: archived });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.company-restored",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { recordId: archived },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "record.restored",
        entityType: "contacts.company",
        entityId: archived,
      }),
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("Old");
  });

  it("is refused for an active company, also by the second call", async () => {
    await restoreCompanyCommand({ recordId: archived });

    expect(await restoreCompanyCommand({ recordId: archived })).toEqual(
      NOT_ARCHIVED,
    );
    expect(await restoreCompanyCommand({ recordId: worse })).toEqual(
      NOT_ARCHIVED,
    );
    expect(received).toHaveLength(1);
  });

  it("changes nothing when the database refuses the write", async () => {
    await refuseWrites();

    expect(await restoreCompanyCommand({ recordId: archived })).toEqual(
      SAVE_FAILED,
    );
    expect(await storedCompany(archived)).toMatchObject({
      archivedAt: SAVED_AT,
      duplicateOfId: better,
    });
    expect(received).toEqual([]);
  });
});

describe.each([
  ["archiving", archiveCompanyCommand],
  ["restoring", restoreCompanyCommand],
])("%s without a company", (_name, command) => {
  it("does not find an unknown id", async () => {
    expect(await command({ recordId: UNKNOWN_ID })).toEqual(NOT_FOUND);
  });

  it.each([undefined, null, {}, { recordId: "Northwind" }, { recordId: {} }])(
    "refuses the input %j",
    async (input) => {
      expect(await command(input)).toEqual(INVALID_INPUT);
      expect(received).toEqual([]);
    },
  );
});
