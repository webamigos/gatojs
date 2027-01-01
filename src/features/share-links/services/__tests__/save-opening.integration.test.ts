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

vi.mock(
  "@/gato.config",
  async () => (await import("../../__tests__/openings-mocks")).guardThatRefuses,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/openings-mocks")).englishIntl,
);

import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  ORG_A,
  ORG_B,
  OTHER_SECRET_HASH,
} from "../../__tests__/share-links-fixture";
import {
  allowWrites,
  audits,
  createWorld,
  LINK_SECRETS,
  listenToLog,
  NOW,
  received,
  recordTraces,
  RECORD_ID,
  refuseWritesTo,
  seedLink,
  seedOpening,
  setTime,
  storedLink,
  storedOpenings,
  YESTERDAY,
} from "../../__tests__/openings-world";
import { saveClosedOpening, saveOpening } from "../save-opening";

let id: string;

function opened(linkId = id) {
  return saveOpening({
    id: linkId,
    organizationId: ORG_A,
    target: "test.record",
    targetId: RECORD_ID,
  });
}

function closed(revokedAt: Date | null) {
  return saveClosedOpening({ id, organizationId: ORG_A, revokedAt });
}

beforeAll(recordTraces);

beforeEach(async () => {
  await createWorld();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  id = await seedLink(ORG_A);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an opening of a working link", () => {
  it("is a row, the last opening of the link, and one event without a person", async () => {
    await expect(opened()).resolves.toBeUndefined();

    expect(await storedOpenings(ORG_A)).toEqual([
      { shareLinkId: id, result: "opened", openedAt: NOW },
    ]);
    expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: NOW });
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "share-links.opened",
        scope: "organization",
        organizationId: ORG_A,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          shareLinkId: id,
          target: "test.record",
          targetId: RECORD_ID,
        },
      },
    ]);
    expect(audits).toEqual([]);
  });

  it("is not saved again 29 minutes and 59.999 seconds later", async () => {
    await opened();
    setTime("2027-03-01T10:29:59.999Z");
    await opened();

    expect(await storedOpenings(ORG_A)).toHaveLength(1);
    expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: NOW });
    expect(received).toHaveLength(1);
  });

  it("is saved again after exactly 30 minutes", async () => {
    await opened();
    setTime("2027-03-01T10:30:00.000Z");
    await opened();

    expect(await storedOpenings(ORG_A)).toMatchObject([
      { openedAt: NOW },
      { openedAt: new Date("2027-03-01T10:30:00.000Z") },
    ]);
    expect(await storedLink(ORG_A, id)).toMatchObject({
      lastOpenedAt: new Date("2027-03-01T10:30:00.000Z"),
    });
    expect(received).toHaveLength(2);
  });

  it("at 10:00, 10:10 and 10:31 gives two rows and two events", async () => {
    await opened();
    setTime("2027-03-01T10:10:00.000Z");
    await opened();
    setTime("2027-03-01T10:31:00.000Z");
    await opened();

    expect(await storedOpenings(ORG_A)).toEqual([
      { shareLinkId: id, result: "opened", openedAt: NOW },
      {
        shareLinkId: id,
        result: "opened",
        openedAt: new Date("2027-03-01T10:31:00.000Z"),
      },
    ]);
    expect(received.map(({ name }) => name)).toEqual([
      "share-links.opened",
      "share-links.opened",
    ]);
  });

  it("is one row and one event when several arrive at the same moment", async () => {
    await Promise.all([opened(), opened(), opened(), opened(), opened()]);

    expect(await storedOpenings(ORG_A)).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it("is saved although another link of the record was just opened", async () => {
    const other = await seedLink(ORG_A, { tokenHash: OTHER_SECRET_HASH });
    await opened(other);
    await opened();

    expect(
      (await storedOpenings(ORG_A))
        .map(({ shareLinkId }) => shareLinkId)
        .sort(),
    ).toEqual([id, other].sort());
    expect(received).toHaveLength(2);
  });

  it.each(["expired", "revoked"])(
    "is saved although an attempt %s was just saved",
    async (result) => {
      await seedOpening(ORG_A, id, result, NOW);
      await opened();

      expect(
        (await storedOpenings(ORG_A)).map((row) => row.result).sort(),
      ).toEqual([result, "opened"].sort());
      expect(received).toHaveLength(1);
    },
  );

  it("does not touch the other organization", async () => {
    const ofB = await seedLink(ORG_B);
    await opened();

    expect(await storedOpenings(ORG_B)).toEqual([]);
    expect(await storedLink(ORG_B, ofB)).toMatchObject({ lastOpenedAt: null });
  });

  it.each(["share_links", "share_link_openings"] as const)(
    "leaves no trace when a write to %s fails",
    async (table) => {
      await refuseWritesTo(table);
      await opened().catch(() => undefined);

      expect(await storedOpenings(ORG_A)).toEqual([]);
      expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: null });
      expect(received).toEqual([]);
    },
  );
});

describe("an attempt on a closed link", () => {
  it.each([
    ["expired", null],
    ["revoked", YESTERDAY],
  ] as const)(
    "is a row %s without an event, at most once in 30 minutes",
    async (result, revokedAt) => {
      const row = { shareLinkId: id, result };
      await expect(closed(revokedAt)).resolves.toBeUndefined();
      setTime("2027-03-01T10:29:59.999Z");
      await closed(revokedAt);
      expect(await storedOpenings(ORG_A)).toEqual([{ ...row, openedAt: NOW }]);

      setTime("2027-03-01T10:30:00.000Z");
      await closed(revokedAt);
      expect(await storedOpenings(ORG_A)).toEqual([
        { ...row, openedAt: NOW },
        { ...row, openedAt: new Date("2027-03-01T10:30:00.000Z") },
      ]);
      expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: null });
      expect(received).toEqual([]);
      expect(audits).toEqual([]);
    },
  );

  it("is saved for each result on its own", async () => {
    await seedOpening(ORG_A, id, "opened", NOW);
    await closed(null);
    await closed(YESTERDAY);

    expect(
      (await storedOpenings(ORG_A)).map(({ result }) => result).sort(),
    ).toEqual(["expired", "opened", "revoked"]);
  });

  it("is one row when several arrive at the same moment", async () => {
    await Promise.all([
      closed(null),
      closed(null),
      closed(null),
      closed(null),
      closed(null),
    ]);

    expect(await storedOpenings(ORG_A)).toHaveLength(1);
  });

  it("ends quietly when the database fails, with only the id of the link in the log", async () => {
    await refuseWritesTo("share_link_openings");
    const log = listenToLog();

    await expect(closed(YESTERDAY)).resolves.toBeUndefined();

    expect(log()).toContain(id);
    for (const secret of LINK_SECRETS) {
      expect(log()).not.toContain(secret);
    }
    expect(await storedOpenings(ORG_A)).toEqual([]);
  });
});
