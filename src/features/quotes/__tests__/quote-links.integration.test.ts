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

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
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

import { runWhileUncommitted } from "@/features/contacts/__tests__/people-fixture";
import { withShareLink } from "@/features/share-links/server";
import { prisma } from "@/shared/lib/prisma";
import { closeLinksCommand } from "../services/commands/close-links-command";
import { createLinkCommand } from "../services/commands/create-link-command";
import { lockQuote } from "../services/quote-client";
import {
  createApprovalWorld,
  expectNothingMoves,
  historyOf,
  storedVersion,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import {
  audits,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  received,
  recordQuoteTraces,
  SAVED_AT,
  sentEvents,
  signInAs,
  UNKNOWN_ID,
} from "./quotes-fixture";
import {
  changeQuote,
  linksTo,
  NEW_ADDRESS,
  NOT_SENT,
  seedApproved,
  seedLinkTo,
  seedSent,
  send,
  tokenOf,
  TOO_MANY_LINKS,
  VALIDITY_ENDED,
} from "./send-fixture";

let world: ApprovalWorld;

const at = (moment: string) => vi.setSystemTime(new Date(moment));

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const anotherLink = ({ versionId }: SeededQuote) =>
  createLinkCommand({ versionId });
const stop = ({ versionId }: SeededQuote) => closeLinksCommand({ versionId });

function visit(token: string) {
  return withShareLink(
    { token, target: "quotes.version" },
    async ({ targetId }) => targetId,
  );
}

async function workingLinks({ versionId }: SeededQuote): Promise<number> {
  return (await linksTo(versionId)).filter(
    ({ revokedAt }) => revokedAt === null,
  ).length;
}

describe("another link to a sent version", () => {
  it("works next to the first one, and the version does not change", async () => {
    const quote = await seedApproved(world);
    const first = tokenOf(await send(quote));
    forgetQuoteTraces();
    const before = await storedVersion(quote.versionId);
    at("2027-03-02T10:00:00.000Z");

    const answer = await anotherLink(quote);

    expect(answer).toEqual(NEW_ADDRESS);
    expect(tokenOf(answer)).not.toBe(first);
    for (const token of [first, tokenOf(answer)]) {
      expect(await visit(token)).toEqual({
        status: "open",
        value: quote.versionId,
      });
    }
    expect(await storedVersion(quote.versionId)).toEqual(before);
    expect(await historyOf(quote.versionId)).toHaveLength(1);
    const [, second] = await linksTo(quote.versionId);
    expect(second).toMatchObject({
      organizationId: world.orgA,
      target: "quotes.version",
      expiresAt: new Date("2027-06-18T22:00:00.000Z"),
      createdById: world.marek.id,
      revokedAt: null,
    });
    expect(sentEvents()).toEqual([
      {
        name: "share-links.created",
        payload: {
          shareLinkId: second?.id,
          target: "quotes.version",
          targetId: quote.versionId,
        },
      },
    ]);
    expect(audits).toHaveLength(1);
  });

  it.each([
    "draft",
    "pending_approval",
    "approved",
    "accepted",
    "rejected",
    "expired",
    "superseded",
  ])("is not made for a version that is %s", async (status) => {
    const quote = await seedSent(world, { status });

    await expectNothingMoves(() => anotherLink(quote), NOT_SENT);
  });

  it("is made after the last valid day, until the end of the links", async () => {
    const quote = await seedSent(world, { validUntil: "2026-12-01" });
    at("2027-03-01T22:59:59.999Z");

    expect(await anotherLink(quote)).toEqual(NEW_ADDRESS);
    expect(await linksTo(quote.versionId)).toMatchObject([
      { expiresAt: new Date("2027-03-01T23:00:00.000Z") },
    ]);

    forgetQuoteTraces();
    at("2027-03-01T23:00:00.000Z");
    await expectNothingMoves(() => anotherLink(quote), VALIDITY_ENDED);
    at("2027-05-01T10:00:00.000Z");
    await expectNothingMoves(() => anotherLink(quote), VALIDITY_ENDED);
  });

  it("is refused when ten links work", async () => {
    const quote = await seedSent(world);
    for (let made = 0; made < 10; made += 1) {
      await seedLinkTo(world.orgA, quote.versionId);
    }

    await expectNothingMoves(() => anotherLink(quote), TOO_MANY_LINKS);
  });

  it("is not made when another request replaced the version first", async () => {
    const quote = await seedSent(world);

    const answer = await runWhileUncommitted(
      async (tx) => {
        await lockQuote(tx, { organizationId: world.orgA }, quote.id);
        await tx.quoteVersion.updateMany({
          where: { id: quote.versionId, organizationId: world.orgA },
          data: { status: "superseded" },
        });
      },
      () => anotherLink(quote),
    );

    expect(answer).toEqual(NOT_SENT);
    expect(await linksTo(quote.versionId)).toEqual([]);
  });
});

describe("the end of every link to a version", () => {
  it("closes those that work, with one event for each, and nothing else", async () => {
    const quote = await seedSent(world);
    const other = await seedSent(world, {}, "Q/2/2027");
    const first = await seedLinkTo(world.orgA, quote.versionId);
    const second = await seedLinkTo(world.orgA, quote.versionId);
    const before = {
      ended: await seedLinkTo(world.orgA, quote.versionId, {
        expiresAt: NOW,
      }),
      closed: await seedLinkTo(world.orgA, quote.versionId, {
        revokedAt: SAVED_AT,
        revokedById: world.olga.id,
      }),
      form: await seedLinkTo(world.orgA, quote.versionId, {
        target: "quotes.form",
      }),
      foreign: await seedLinkTo(world.orgB, quote.versionId),
      other: await seedLinkTo(world.orgA, other.versionId),
    };
    const version = await storedVersion(quote.versionId);

    expect(await stop(quote)).toEqual({ success: true, data: { closed: 2 } });

    const links = [
      ...(await linksTo(quote.versionId)),
      ...(await linksTo(other.versionId)),
    ];
    const ends = Object.fromEntries(
      links.map(({ id, revokedAt, revokedById }) => [
        id,
        { revokedAt, revokedById },
      ]),
    );
    const works = { revokedAt: null, revokedById: null };
    const closedNow = { revokedAt: NOW, revokedById: world.marek.id };
    expect(ends).toEqual({
      [first]: closedNow,
      [second]: closedNow,
      [before.ended]: works,
      [before.closed]: { revokedAt: SAVED_AT, revokedById: world.olga.id },
      [before.form]: works,
      [before.foreign]: works,
      [before.other]: works,
    });
    expect(received).toHaveLength(2);
    expect(sentEvents()).toEqual(
      expect.arrayContaining(
        [first, second].map((shareLinkId) => ({
          name: "share-links.revoked",
          payload: {
            shareLinkId,
            target: "quotes.version",
            targetId: quote.versionId,
          },
        })),
      ),
    );
    expect(audits.map(({ action }) => action)).toEqual([
      "share-links.revoked",
      "share-links.revoked",
    ]);
    expect(await storedVersion(quote.versionId)).toEqual(version);
  });

  it("is a success with zero the second time, and for a version without a link", async () => {
    const quote = await seedSent(world);
    await seedLinkTo(world.orgA, quote.versionId);
    expect(await stop(quote)).toEqual({ success: true, data: { closed: 1 } });
    forgetQuoteTraces();
    at("2027-03-01T11:00:00.000Z");

    await expectNothingMoves(() => stop(quote), {
      success: true,
      data: { closed: 0 },
    });
  });

  it("stops the customer, and a link made later works", async () => {
    const quote = await seedApproved(world);
    const first = tokenOf(await send(quote));
    await stop(quote);

    expect(await visit(first)).toEqual({ status: "closed" });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "sent",
    });

    const later = tokenOf(await anotherLink(quote));
    expect(await visit(later)).toMatchObject({ status: "open" });
    expect(await visit(first)).toEqual({ status: "closed" });
  });

  it.each(["accepted", "rejected", "expired", "superseded"])(
    "is possible also for a version that is %s",
    async (status) => {
      const quote = await seedSent(world, { status });
      await seedLinkTo(world.orgA, quote.versionId);

      expect(await stop(quote)).toEqual({ success: true, data: { closed: 1 } });
    },
  );

  it("waits for a link that another request is making, and closes it too", async () => {
    const quote = await seedSent(world);
    await seedLinkTo(world.orgA, quote.versionId);

    const answer = await runWhileUncommitted(
      async (tx) => {
        await lockQuote(tx, { organizationId: world.orgA }, quote.id);
        await tx.shareLink.create({
          data: {
            organizationId: world.orgA,
            target: "quotes.version",
            targetId: quote.versionId,
            tokenHash: "made-at-the-same-moment",
            expiresAt: new Date("2027-06-18T22:00:00.000Z"),
          },
        });
      },
      () => stop(quote),
    );

    expect(answer).toEqual({ success: true, data: { closed: 2 } });
    expect(await workingLinks(quote)).toBe(0);
  });

  it("at the same moment as a new link closes it, or comes before it", async () => {
    const quote = await seedSent(world);
    await seedLinkTo(world.orgA, quote.versionId);

    const [made, stopped] = await Promise.all([
      anotherLink(quote),
      stop(quote),
    ]);

    expect(made).toEqual(NEW_ADDRESS);
    expect([1, 2]).toContain(stopped.data?.closed);
    expect(await workingLinks(quote)).toBe(stopped.data?.closed === 2 ? 0 : 1);
  });
});

describe.each([
  ["createLink", createLinkCommand],
  ["closeLinks", closeLinksCommand],
])("%s", (_name, command) => {
  it("finds no version of an archived quote, no unknown one and no quote by its id", async () => {
    const quote = await seedSent(world);
    await seedLinkTo(world.orgA, quote.versionId);
    for (const versionId of [UNKNOWN_ID, quote.id]) {
      await expectNothingMoves(() => command({ versionId }), NOT_FOUND);
    }

    await changeQuote(quote.id, { archivedAt: SAVED_AT });

    await expectNothingMoves(
      () => command({ versionId: quote.versionId }),
      NOT_FOUND,
    );
  });

  it.each([
    { expiresAt: "2099-01-01T00:00:00.000Z" },
    { target: "quotes.form" },
    { version: "2027-03-01T09:00:00.000Z" },
  ])("refuses an input with %j", async (fields) => {
    const quote = await seedSent(world);
    await seedLinkTo(world.orgA, quote.versionId);

    await expectNothingMoves(
      () => command({ versionId: quote.versionId, ...fields }),
      INVALID_INPUT,
    );
  });
});
