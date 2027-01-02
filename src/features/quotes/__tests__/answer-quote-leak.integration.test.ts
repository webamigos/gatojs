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

import { wholeText } from "@/features/catalog/__tests__/costs-fixture";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { getAnswerQuery } from "../services/queries/get-answer-query";
import {
  accept,
  ANSWER_NOT_SAVED,
  historyRows,
  record,
  reject,
  savedOn,
} from "./answer-fixture";
import { createApprovalWorld, type ApprovalWorld } from "./approval-fixture";
import { linkFor } from "./customer-fixture";
import {
  hideSecrets,
  secretsOfCompany,
  secretsOfPage,
  seedSecrets,
  withoutStyles,
} from "./leak-fixture";
import {
  allowQuoteWrites,
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  refuseQuoteWrites,
  signInAs,
} from "./quotes-fixture";
import { changeQuote } from "./send-fixture";

const OF_CUSTOMER = {
  firstName: "SECRET-FIRST",
  lastName: "SECRET-LAST",
  email: "SECRET-ANSWER@example.com",
};
const TYPED_COMMENT = { comment: "SECRET-COMMENT" };

let mails: MailCapture;

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await hideSecrets(world);
  mails = captureMail();
  forgetQuoteTraces();
});

afterEach(() => {
  mails.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function seedOpen() {
  const quote = await seedSecrets(world, "sent");
  return { ...quote, token: await linkFor(world.orgA, quote.versionId) };
}

describe("the answer of a customer", () => {
  it.each([
    ["an acceptance", accept, OF_CUSTOMER],
    ["a rejection", reject, TYPED_COMMENT],
  ])(
    "gives no secret of the company or the customer in a result, an event, the log or the history: %s",
    async (_name, answer, typed) => {
      const quote = await seedOpen();

      const results = [await answer(quote, typed), await answer(quote, typed)];

      expect(results).toEqual([savedOn("2027-03-01"), savedOn("2027-03-01")]);
      expect(secretsOfPage(wholeText(results))).toEqual([]);
      expect(received).toHaveLength(2);
      expect(audits).toHaveLength(1);
      const history = (await historyRows(quote.versionId)).filter(
        ({ source }) => source === "external",
      );
      expect(history).toHaveLength(1);
      for (const trace of [received, audits, history]) {
        expect(secretsOfCompany(wholeText(trace))).toEqual([]);
      }
    },
  );

  it.each([
    ["an acceptance", accept, OF_CUSTOMER],
    ["a rejection", reject, TYPED_COMMENT],
  ])(
    "gives no secret, amount or data of the customer in the mail: %s",
    async (_name, answer, typed) => {
      const quote = await seedOpen();

      await answer(quote, typed);

      expect(mails.sent).toHaveLength(1);
      const { subject, html, text, props } = mails.sent[0] ?? {};
      for (const part of [
        subject,
        text,
        withoutStyles(html ?? ""),
        wholeText(props),
      ]) {
        const shown = (part ?? "").replaceAll(quote.id, "");
        expect(secretsOfCompany(shown)).toEqual([]);
        expect(shown).not.toMatch(
          /Northwind|Nowak|(?<!\d)(?:331|275|56)(?:[.,]00)?(?!\d)|PLN/,
        );
      }
    },
  );

  it("gives no secret in a refusal", async () => {
    const quote = await seedOpen();
    const refusals: unknown[] = [
      await accept(quote, { ...OF_CUSTOMER, consent: false }),
      await accept({ token: "SECRET-TOKEN" }, OF_CUSTOMER),
    ];
    await refuseQuoteWrites(["quote_answers"]);
    try {
      const failed = await accept(quote, OF_CUSTOMER);
      expect(failed).toEqual(ANSWER_NOT_SAVED);
      refusals.push(failed);
    } finally {
      await allowQuoteWrites();
    }
    vi.setSystemTime(new Date("2027-03-21T10:00:00.000Z"));
    refusals.push(await reject(quote, TYPED_COMMENT));
    vi.setSystemTime(NOW);
    await accept(quote, OF_CUSTOMER);
    refusals.push(await reject(quote, TYPED_COMMENT));

    expect(refusals).toMatchObject([
      { code: "core.invalid-input" },
      { code: "quotes.link-closed" },
      { code: "quotes.answer-not-saved" },
      { code: "quotes.expired" },
      { code: "quotes.already-accepted" },
    ]);
    expect(secretsOfPage(wholeText(refusals))).toEqual([]);
  });
});

describe("an answer that a salesperson writes down", () => {
  it("gives no data of the customer in the result, an event, the log or the mail", async () => {
    const quote = await seedOpen();
    await changeQuote(quote.id, { ownerId: world.olga.id });
    await signInAs(world.marek, world.orgA);

    const result = await record(quote, {
      firstName: "SECRET-FIRST",
      lastName: "SECRET-LAST",
      comment: "SECRET-COMMENT",
    });

    expect(result).toEqual(savedOn("2027-03-01"));
    expect(mails.sent).toHaveLength(1);
    const [mail] = mails.sent;
    for (const value of [
      result,
      received,
      audits,
      [mail?.subject, mail?.text, mail?.props],
    ]) {
      expect(secretsOfCompany(wholeText(value))).toEqual([]);
    }
    expect(await getAnswerQuery(quote.id)).toMatchObject({
      name: "SECRET-FIRST SECRET-LAST",
      comment: "SECRET-COMMENT",
    });
  });
});
