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
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { prisma } from "@/shared/lib/prisma";
import { getAnswerQuery } from "../services/queries/get-answer-query";
import {
  accept,
  ENGLISH_CONSENT,
  record,
  recordRejection,
  reject,
  seedShared,
} from "./answer-fixture";
import { createApprovalWorld, type ApprovalWorld } from "./approval-fixture";
import {
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  signInAs,
  signOut,
  UNKNOWN_ID,
} from "./quotes-fixture";
import { changeQuote } from "./send-fixture";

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

describe("the answer of a customer for the people of the company", () => {
  it("has the person, the day and the text of an acceptance through the link", async () => {
    const quote = await seedShared(world);
    at("2027-03-04T23:30:00.000Z");
    await accept(quote);

    expect(await getAnswerQuery(quote.id)).toStrictEqual({
      answer: "accepted",
      answeredOn: "2027-03-05",
      name: "Ewa Adamska",
      email: "ewa@northwind.example",
      comment: null,
      consentText: ENGLISH_CONSENT,
      recordedBy: null,
    });
  });

  it("has only the comment of a rejection through the link", async () => {
    const quote = await seedShared(world);
    await reject(quote);

    expect(await getAnswerQuery(quote.id)).toStrictEqual({
      answer: "rejected",
      answeredOn: "2027-03-01",
      name: null,
      email: null,
      comment: "Too expensive",
      consentText: null,
      recordedBy: null,
    });
  });

  it("has who wrote it down, until the account is gone", async () => {
    const quote = await seedShared(world);
    await record(quote);

    expect(await getAnswerQuery(quote.id)).toStrictEqual({
      answer: "accepted",
      answeredOn: "2027-03-01",
      name: "Ewa Adamska",
      email: null,
      comment: null,
      consentText: null,
      recordedBy: "marek",
    });

    await signInAs(world.olga, world.orgA);
    await prisma.user.delete({ where: { id: world.marek.id } });
    expect(await getAnswerQuery(quote.id)).toMatchObject({
      name: "Ewa Adamska",
      recordedBy: null,
    });
  });

  it("has the part of a name that is known", async () => {
    const quote = await seedShared(world);
    await recordRejection(quote, { lastName: "Adamska" });

    expect(await getAnswerQuery(quote.id)).toMatchObject({ name: "Adamska" });
  });

  it("stays for an archived quote", async () => {
    const quote = await seedShared(world);
    await reject(quote);
    await changeQuote(quote.id, { archivedAt: SAVED_AT });

    expect(await getAnswerQuery(quote.id)).toMatchObject({
      answer: "rejected",
    });
  });
});

describe("no answer", () => {
  it("is for a quote without one, an unknown one and a wrong id", async () => {
    const quote = await seedShared(world);

    for (const id of [quote.id, quote.versionId, UNKNOWN_ID, "new", ""]) {
      expect(await getAnswerQuery(id)).toBeNull();
    }
  });

  it("is for a member of another organization", async () => {
    const quote = await seedShared(world);
    await accept(quote);
    await signInAs(world.celina, world.orgB);

    expect(await getAnswerQuery(quote.id)).toBeNull();
  });

  it("is for a visitor without a session", async () => {
    const quote = await seedShared(world);
    signOut();

    await expect(getAnswerQuery(quote.id)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});
