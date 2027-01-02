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
import { archiveQuoteCommand } from "../services/commands/archive-quote-command";
import { restoreQuoteCommand } from "../services/commands/restore-quote-command";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import {
  ALREADY_ARCHIVED,
  audits,
  createQuotesWorld,
  forgetQuoteTraces,
  NOT_ARCHIVED,
  NOT_FOUND,
  NOW,
  received,
  recordQuoteTraces,
  SAVED_AT,
  seedQuote,
  seedVersion,
  sentEvents,
  signInAs,
  STILL_OPEN,
  storedQuote,
  storedQuotes,
  UNKNOWN_ID,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;
let quote: string;

function entryOf(action: string) {
  return expect.objectContaining({
    action,
    entityType: "quotes.quote",
    entityId: quote,
    organizationId: world.orgA,
    actorUserId: world.marek.id,
  });
}

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
  quote = (await seedQuote(world.orgA, world.own, "Q/1/2027")).id;
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a quote in the archive", () => {
  it("is archived once and leaves the list", async () => {
    expect(await archiveQuoteCommand({ recordId: quote })).toEqual({
      success: true,
      data: { recordId: quote },
    });
    expect(await archiveQuoteCommand({ recordId: quote })).toEqual(
      ALREADY_ARCHIVED,
    );

    expect(await storedQuote(quote)).toMatchObject({
      archivedAt: NOW,
      archivedById: world.marek.id,
    });
    expect(await listQuotesQuery({})).toMatchObject({ totalItems: 0 });
    expect(await listQuotesQuery({ archived: "true" })).toMatchObject({
      items: [{ id: quote }],
    });
    expect(sentEvents()).toEqual([
      { name: "quotes.archived", payload: { recordId: quote } },
    ]);
    expect(audits).toEqual([entryOf("record.archived")]);
  });

  it("comes back once", async () => {
    await archiveQuoteCommand({ recordId: quote });
    forgetQuoteTraces();

    expect(await restoreQuoteCommand({ recordId: quote })).toEqual({
      success: true,
      data: { recordId: quote },
    });
    expect(await restoreQuoteCommand({ recordId: quote })).toEqual(
      NOT_ARCHIVED,
    );

    expect(await storedQuote(quote)).toMatchObject({
      archivedAt: null,
      archivedById: null,
    });
    expect(await listQuotesQuery({})).toMatchObject({
      items: [{ id: quote }],
    });
    expect(sentEvents()).toEqual([
      { name: "quotes.restored", payload: { recordId: quote } },
    ]);
    expect(audits).toEqual([entryOf("record.restored")]);
  });

  it("is not found when it is unknown", async () => {
    expect(await archiveQuoteCommand({ recordId: UNKNOWN_ID })).toEqual(
      NOT_FOUND,
    );
    expect(await restoreQuoteCommand({ recordId: UNKNOWN_ID })).toEqual(
      NOT_FOUND,
    );
    expect(audits).toEqual([]);
  });
});

describe("a quote that somebody waits for", () => {
  it.each(["pending_approval", "approved", "sent"])(
    "is not archived with a version that is %s",
    async (status) => {
      const { id } = await seedQuote(world.orgA, world.own, "Q/2/2027", {
        version: { status },
      });
      const before = await storedQuotes();

      expect(await archiveQuoteCommand({ recordId: id })).toEqual(STILL_OPEN);

      expect(await storedQuotes()).toEqual(before);
      expect(received).toEqual([]);
      expect(audits).toEqual([]);
    },
  );

  it("is not archived when an older version is sent and the newest a draft", async () => {
    const { id } = await seedQuote(world.orgA, world.own, "Q/2/2027", {
      version: { status: "sent", sentAt: SAVED_AT },
    });
    await seedVersion(world.orgA, id, world.own.exempt, { versionNumber: 2 });

    expect(await archiveQuoteCommand({ recordId: id })).toEqual(STILL_OPEN);
    expect(await storedQuote(id)).toMatchObject({ archivedAt: null });
  });

  it.each(["draft", "accepted", "rejected", "expired", "superseded"])(
    "is archived when its version is %s and another quote is open",
    async (status) => {
      await seedQuote(world.orgA, world.own, "Q/2/2027", {
        version: { status: "sent" },
      });
      const { id } = await seedQuote(world.orgA, world.own, "Q/3/2027", {
        version: { status },
      });

      expect(await archiveQuoteCommand({ recordId: id })).toMatchObject({
        success: true,
      });
    },
  );
});
