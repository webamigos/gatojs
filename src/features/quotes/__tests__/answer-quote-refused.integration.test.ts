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
const { request } = vi.hoisted(() => ({
  request: { headers: new Headers() },
}));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { randomInt } from "node:crypto";
import { prisma } from "@/shared/lib/prisma";
import { answerQuote } from "../services/commands/answer-quote";
import {
  accept,
  ANSWER_NOT_SAVED,
  EXPIRED,
  LINK_CLOSED,
  OUTDATED,
  reject,
  savedOn,
  seedShared,
  storedAnswers,
  TOO_MANY_ATTEMPTS,
} from "./answer-fixture";
import {
  createApprovalWorld,
  expectNothingMoves,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import { linkFor } from "./customer-fixture";
import {
  allowQuoteWrites,
  audits,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOW,
  received,
  recordQuoteTraces,
  refuseCommits,
  refuseQuoteWrites,
  SAVED_AT,
  seedQuote,
  signInAs,
  storedQuotes,
  UNKNOWN_ID,
} from "./quotes-fixture";
import { NORTHWIND_BUYER, NOT_SENT } from "./send-fixture";

let world: ApprovalWorld;

const at = (moment: string) => vi.setSystemTime(new Date(moment));

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  request.headers = new Headers();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the last valid day", () => {
  it.each([
    ["accepted", accept],
    ["rejected", reject],
  ] as const)(
    "ends for an answer %s at midnight of the organization, also when the version is still sent",
    async (status, answer) => {
      const late = await seedShared(world, { validUntil: "2027-03-01" });
      at("2027-03-01T23:00:00.000Z");
      await expectNothingMoves(() => answer(late), EXPIRED);
      expect(await storedVersion(late.versionId)).toMatchObject({
        status: "sent",
      });

      at("2027-03-01T22:59:59.999Z");
      expect(await answer(late)).toEqual(savedOn("2027-03-01"));
      expect(await storedVersion(late.versionId)).toMatchObject({ status });
    },
  );
});

describe("a version that is not open", () => {
  it.each([
    ["superseded", OUTDATED],
    ["expired", EXPIRED],
    ["draft", NOT_SENT],
    ["pending_approval", NOT_SENT],
    ["approved", NOT_SENT],
  ])("takes no answer when it is %s", async (status, refusal) => {
    const quote = await seedShared(world, { status });

    await expectNothingMoves(() => accept(quote), refusal);
    await expectNothingMoves(() => reject(quote), refusal);
  });
});

describe("an answer with a wrong input", () => {
  it.each([
    { consent: false },
    { consent: undefined },
    { firstName: " " },
    { lastName: "" },
    { email: "ewa@" },
    { locale: "de" },
    { answer: "signed" },
    { comment: "Thanks" },
    { organizationId: UNKNOWN_ID },
    { versionId: UNKNOWN_ID },
    { token: undefined },
  ])("saves nothing for %j", async (fields) => {
    const quote = await seedShared(world);

    await expectNothingMoves(() => accept(quote, fields), INVALID_INPUT);
  });

  it("saves nothing for a long comment or what is not an input", async () => {
    const quote = await seedShared(world);

    await expectNothingMoves(
      () => reject(quote, { comment: "a".repeat(2001) }),
      INVALID_INPUT,
    );
    for (const wrong of [undefined, null, "", [], quote.token, {}]) {
      await expectNothingMoves(() => answerQuote(wrong), INVALID_INPUT);
    }
  });
});

describe("a link that does not work", () => {
  it.each([
    ["closed", { revokedAt: SAVED_AT }],
    ["at its end", { expiresAt: NOW }],
    ["made for another kind of record", { target: "quotes.form" }],
  ])("saves nothing when it is %s", async (_name, fields) => {
    const { versionId } = await seedShared(world);
    const token = await linkFor(world.orgA, versionId, fields);

    await expectNothingMoves(() => accept({ token }), LINK_CLOSED);
    await expectNothingMoves(() => reject({ token }), LINK_CLOSED);
  });

  it("is closed also for an answer that was given before", async () => {
    const quote = await seedShared(world);
    await accept(quote);
    await prisma.shareLink.updateMany({
      where: { id: quote.linkId, organizationId: world.orgA },
      data: { revokedAt: NOW },
    });
    forgetQuoteTraces();

    await expectNothingMoves(() => accept(quote), LINK_CLOSED);
  });

  it.each(["", "token", "A".repeat(65)])(
    "saves nothing for the token %j",
    async (token) => {
      await seedShared(world);

      await expectNothingMoves(() => accept({ token }), LINK_CLOSED);
    },
  );

  it("saves nothing with a link of one organization to a version of another", async () => {
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027", {
      version: { status: "sent", sentAt: SAVED_AT, buyer: NORTHWIND_BUYER },
    });
    const token = await linkFor(world.orgA, foreign.versionId);
    await signInAs(world.celina, world.orgB);
    const before = await storedQuotes();

    for (const answer of [accept, reject]) {
      expect(await answer({ token })).toMatchObject({ success: false });
    }

    expect(await storedQuotes()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it("is refused for a while after 60 wrong tokens from one address, also a good one", async () => {
    request.headers = new Headers({
      "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`,
    });
    const quote = await seedShared(world);
    const wrong = { token: `${quote.token.slice(0, 22)}${"A".repeat(43)}` };
    for (let attempt = 0; attempt < 60; attempt += 1) {
      expect(await accept(wrong)).toEqual(LINK_CLOSED);
    }

    await expectNothingMoves(() => accept(quote), TOO_MANY_ATTEMPTS);
    await expectNothingMoves(() => reject(quote), TOO_MANY_ATTEMPTS);

    request.headers = new Headers({
      "x-forwarded-for": `11.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`,
    });
    expect(await accept(quote)).toEqual(savedOn("2027-03-01"));
  });
});

describe("a database that fails", () => {
  afterEach(allowQuoteWrites);

  it.each(["quote_answers", "quote_versions", "status_changes"] as const)(
    "saves nothing when it refuses a write to %s, and the answer can be given again",
    async (table) => {
      const quote = await seedShared(world);
      await refuseQuoteWrites([table]);

      await expectNothingMoves(() => accept(quote), ANSWER_NOT_SAVED);
      await expectNothingMoves(() => reject(quote), ANSWER_NOT_SAVED);

      await allowQuoteWrites();
      expect(await accept(quote)).toEqual(savedOn("2027-03-01"));
    },
  );

  it("saves and announces nothing when it refuses the commit", async () => {
    const quote = await seedShared(world);
    await refuseCommits("quote_answers");

    await expectNothingMoves(() => accept(quote), ANSWER_NOT_SAVED);
    await expectNothingMoves(() => reject(quote), ANSWER_NOT_SAVED);

    await allowQuoteWrites();
    expect(await accept(quote)).toEqual(savedOn("2027-03-01"));
    expect(await storedAnswers(quote.id)).toHaveLength(1);
  });

  it("gives an answer also when the link cannot be read", async () => {
    const quote = await seedShared(world);
    await prisma.$executeRawUnsafe(
      "ALTER TABLE share_links RENAME TO share_links_away",
    );
    try {
      expect(await accept(quote)).toEqual(ANSWER_NOT_SAVED);
    } finally {
      await prisma.$executeRawUnsafe(
        "ALTER TABLE share_links_away RENAME TO share_links",
      );
    }
    expect(await storedAnswers(quote.id)).toEqual([]);
  });
});
