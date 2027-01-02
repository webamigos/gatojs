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

import { runWhileUncommitted } from "@/features/contacts/__tests__/people-fixture";
import { revokeShareLink } from "@/features/share-links/services/commands/revoke-share-link";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { closeLinksCommand } from "../services/commands/close-links-command";
import { lockQuote } from "../services/quote-client";
import {
  accept,
  ALREADY_ACCEPTED,
  ALREADY_REJECTED,
  dropSlowAnswers,
  historyRows,
  LINK_CLOSED,
  OUTDATED,
  record,
  reject,
  savedOn,
  seedShared,
  slowDownAnswers,
  storedAnswers,
  whileAnswering,
  type SharedQuote,
} from "./answer-fixture";
import {
  createApprovalWorld,
  expectNothingMoves,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import { linkFor } from "./customer-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  signInAs,
} from "./quotes-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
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

function countOf(name: string): number {
  return received.filter((event) => event.name === name).length;
}

async function expectOneAnswer(
  { id, versionId }: SharedQuote,
  answer: "accepted" | "rejected",
): Promise<void> {
  expect(await storedAnswers(id)).toMatchObject([{ answer }]);
  expect(await storedVersion(versionId)).toMatchObject({ status: answer });
  expect(await historyRows(versionId)).toMatchObject([{ toStatus: answer }]);
  expect(countOf("quotes.status-changed")).toBe(1);
  expect(countOf("quotes.accepted")).toBe(answer === "accepted" ? 1 : 0);
  expect(countOf("quotes.rejected")).toBe(answer === "rejected" ? 1 : 0);
  expect(
    audits.filter(({ action }) => action === "workflow.status_changed"),
  ).toHaveLength(1);
}

describe("answers at the same moment", () => {
  it.each([
    ["accepted", accept],
    ["rejected", reject],
  ] as const)(
    "ten times the same one (%s) is one answer and ten successes",
    async (status, answer) => {
      const quote = await seedShared(world);

      const answers = await Promise.all(
        Array.from({ length: 10 }, () => answer(quote)),
      );

      expect(answers).toEqual(new Array(10).fill(savedOn("2027-03-01")));
      await expectOneAnswer(quote, status);
    },
  );

  it("through two links are one acceptance", async () => {
    const quote = await seedShared(world);
    const other = { token: await linkFor(world.orgA, quote.versionId) };

    expect(await Promise.all([accept(quote), accept(other)])).toEqual([
      savedOn("2027-03-01"),
      savedOn("2027-03-01"),
    ]);
    await expectOneAnswer(quote, "accepted");
  });

  it.each([
    ["an acceptance and a rejection", accept, reject],
    ["a rejection and an acceptance", reject, accept],
  ])("%s: only one counts", async (_name, first, second) => {
    const quote = await seedShared(world);

    const answers = await Promise.all([first(quote), second(quote)]);

    const [saved] = await storedAnswers(quote.id);
    const isAccepted = saved?.answer === "accepted";
    expect(answers).toContainEqual(savedOn("2027-03-01"));
    expect(answers).toContainEqual(
      isAccepted ? ALREADY_ACCEPTED : ALREADY_REJECTED,
    );
    await expectOneAnswer(quote, isAccepted ? "accepted" : "rejected");
  });

  it("of the customer and a salesperson: only one is saved", async () => {
    const quote = await seedShared(world);
    await signInAs(world.marek, world.orgA);

    const [byCustomer, bySalesperson] = await Promise.all([
      accept(quote),
      record(quote),
    ]);

    expect(byCustomer).toEqual(savedOn("2027-03-01"));
    expect([savedOn("2027-03-01"), ALREADY_ACCEPTED]).toContainEqual(
      bySalesperson,
    );
    await expectOneAnswer(quote, "accepted");
  });
});

describe("an answer that waited for another change of the quote", () => {
  it.each([
    ["accepted", reject, ALREADY_ACCEPTED],
    ["rejected", accept, ALREADY_REJECTED],
    ["superseded", accept, OUTDATED],
    ["superseded", reject, OUTDATED],
  ] as const)(
    "sees that the version is %s",
    async (status, answer, refusal) => {
      const quote = await seedShared(world);

      const outcome = await runWhileUncommitted(
        async (tx) => {
          await lockQuote(tx, { organizationId: world.orgA }, quote.id);
          await tx.quoteVersion.updateMany({
            where: { id: quote.versionId, organizationId: world.orgA },
            data: { status },
          });
        },
        () => answer(quote),
      );

      expect(outcome).toEqual(refusal);
      expect(await storedAnswers(quote.id)).toEqual([]);
      expect(received).toEqual([]);
    },
  );
});

type Close = (quote: SharedQuote) => Promise<OperationResult<unknown>>;

describe("a link closed at the same moment as the answer", () => {
  const closeAll: Close = ({ versionId }) => closeLinksCommand({ versionId });
  const closeOne: Close = ({ linkId }) => revokeShareLink({ id: linkId });

  beforeEach(() => signInAs(world.marek, world.orgA));
  afterEach(dropSlowAnswers);

  it.each([
    ["every link of the version", true],
    ["only this link", false],
  ])("but first stops the answer: %s", async (_name, withLock) => {
    const quote = await seedShared(world);

    const outcome = await runWhileUncommitted(
      async (tx) => {
        if (withLock) {
          await lockQuote(tx, { organizationId: world.orgA }, quote.id);
        }
        await tx.shareLink.updateMany({
          where: { id: quote.linkId, organizationId: world.orgA },
          data: { revokedAt: NOW },
        });
      },
      () => accept(quote),
    );

    expect(outcome).toEqual(LINK_CLOSED);
    expect(await storedAnswers(quote.id)).toEqual([]);
    expect(await historyRows(quote.versionId)).toEqual([]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "sent",
    });
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.each([
    ["every link of the version", closeAll],
    ["only this link", closeOne],
  ])("waits for an answer that came first: %s", async (_name, close) => {
    const quote = await seedShared(world);
    await slowDownAnswers();

    const [answer, closed] = await whileAnswering(
      () => accept(quote),
      () => close(quote),
    );

    expect(answer).toEqual(savedOn("2027-03-01"));
    expect(closed).toMatchObject({ success: true });
    await expectOneAnswer(quote, "accepted");
    forgetQuoteTraces();
    await expectNothingMoves(() => accept(quote), LINK_CLOSED);
  });

  it.each([
    ["every link of the version", closeAll],
    ["only this link", closeOne],
  ])(
    "leaves an accepted quote or no answer at all: %s",
    async (_name, close) => {
      const quote = await seedShared(world);

      const [answer, closed] = await Promise.all([accept(quote), close(quote)]);

      expect(closed).toMatchObject({ success: true });
      const saved = await storedAnswers(quote.id);
      expect([
        [savedOn("2027-03-01"), 1, "accepted"],
        [LINK_CLOSED, 0, "sent"],
      ]).toContainEqual([
        answer,
        saved.length,
        (await storedVersion(quote.versionId)).status,
      ]);
    },
  );
});
