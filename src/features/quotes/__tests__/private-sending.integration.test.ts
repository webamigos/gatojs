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

import { PERSON_ERASED } from "@/features/contacts/__tests__/contacts-fixture";
import {
  ERASED,
  runWhileUncommitted,
} from "@/features/contacts/__tests__/people-fixture";
import { erasePersonCommand } from "@/features/contacts/services/commands/erase-person-command";
import { lockPerson } from "@/features/contacts/services/person-lock";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { lockQuote } from "../services/quote-client";
import {
  createApprovalWorld,
  expectNothingMoves,
  historyOf,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOT_FOUND,
  NOW,
  PERSON_NOT_FOUND,
  received,
  recordQuoteTraces,
  SAVED_AT,
  seedQuote,
  sentEvents,
  signInAs,
} from "./quotes-fixture";
import {
  BUYER_MISSING,
  HOME_BUYER,
  NAME_ONLY_BUYER,
  PERSONAL_DATA,
  seedHomeOwner,
  seedPrivateApproved,
} from "./private-sending-fixture";
import {
  changePerson,
  changeQuote,
  linksTo,
  NEW_ADDRESS,
  send,
} from "./send-fixture";
import { seedNext } from "./versions-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectStillApproved(versionId: string): Promise<void> {
  expect(await storedVersion(versionId)).toMatchObject({
    status: "approved",
    buyer: null,
    sentAt: null,
  });
  expect(await linksTo(versionId)).toEqual([]);
}

describe("a quote sent to a private person", () => {
  it("keeps exactly the name and the address, without an email and a phone", async () => {
    const quote = await seedPrivateApproved(world);

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    const version = await storedVersion(quote.versionId);
    expect(version).toMatchObject({
      status: "sent",
      sentAt: NOW,
      net: "90",
      tax: "20.7",
      gross: "110.7",
    });
    expect(version.buyer).toEqual({
      kind: "person",
      name: "Anna Nowak",
      identifierValue: null,
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
      person: null,
    });
    expect(await linksTo(quote.versionId)).toHaveLength(1);
  });

  it("can be sent without an address", async () => {
    const quote = await seedPrivateApproved(world, {
      street: null,
      postalCode: null,
      city: null,
      country: null,
    });

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect((await storedVersion(quote.versionId)).buyer).toEqual(
      NAME_ONLY_BUYER,
    );
  });

  it.each([
    [{ firstName: null }, "Nowak"],
    [{ lastName: null }, "Anna"],
  ])("with %j has the name %j", async (names, name) => {
    const quote = await seedPrivateApproved(world, names);

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect((await storedVersion(quote.versionId)).buyer).toEqual({
      ...HOME_BUYER,
      name,
    });
  });

  it("has nothing of the company where the person works", async () => {
    const quote = await seedPrivateApproved(world);
    await changeQuote(quote.id, { personId: world.own.anna });

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect((await storedVersion(quote.versionId)).buyer).toEqual(
      NAME_ONLY_BUYER,
    );
  });

  it("keeps the old address in version 1 when version 2 goes to the new one", async () => {
    const first = await seedPrivateApproved(world);
    await send(first);
    const second = await seedNext(world, first, 2, "approved");
    await changePerson(first.personId, { street: "Nowa 7" });

    expect(await send(second)).toEqual(NEW_ADDRESS);

    expect((await storedVersion(first.versionId)).buyer).toEqual(HOME_BUYER);
    expect((await storedVersion(second.versionId)).buyer).toEqual({
      ...HOME_BUYER,
      street: "Nowa 7",
    });
  });

  it("names no person in the events, the audit, the history and the log", async () => {
    const lines: unknown[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...line: unknown[]) => {
        lines.push(line);
      });
    }
    const quote = await seedPrivateApproved(world);

    const answer = await send(quote);

    expect(answer).toEqual(NEW_ADDRESS);
    expect(sentEvents()).toContainEqual({
      name: "quotes.sent",
      payload: {
        quoteId: quote.id,
        number: "Q/1/2027",
        versionId: quote.versionId,
        versionNumber: 1,
      },
    });
    expect(received).toHaveLength(3);
    expect(audits).toHaveLength(2);
    const written = JSON.stringify([
      answer,
      received,
      audits,
      await historyOf(quote.versionId),
      lines,
    ]);
    expect(written).toContain(quote.versionId);
    expect(written).not.toMatch(PERSONAL_DATA);
  });
});

describe("a quote that cannot be sent to a private person", () => {
  it("is one without any customer", async () => {
    const quote = await seedPrivateApproved(world);
    await changeQuote(quote.id, { personId: null });

    await expectNothingMoves(() => send(quote), BUYER_MISSING);
    await expectStillApproved(quote.versionId);
  });

  it("is one whose customer was removed after the approval, until there is another", async () => {
    const quote = await seedPrivateApproved(world);
    await signInAs(world.olga, world.orgA);
    expect(
      await erasePersonCommand({ id: quote.personId, typedName: "Nowak" }),
    ).toEqual({ success: true });
    await signInAs(world.marek, world.orgA);
    forgetQuoteTraces();

    await expectNothingMoves(() => send(quote), BUYER_MISSING);
    await expectStillApproved(quote.versionId);

    await changeQuote(quote.id, { personId: await seedHomeOwner(world.orgA) });
    expect(await send(quote)).toEqual(NEW_ADDRESS);
  });

  it("is one that still points at a person without personal data", async () => {
    const quote = await seedPrivateApproved(world);
    await changePerson(quote.personId, ERASED);

    await expectNothingMoves(() => send(quote), PERSON_ERASED);
    await expectStillApproved(quote.versionId);
  });

  it("is one for a person in the archive", async () => {
    const quote = await seedPrivateApproved(world);
    await changePerson(quote.personId, { archivedAt: SAVED_AT });

    await expectNothingMoves(() => send(quote), PERSON_NOT_FOUND);
    await expectStillApproved(quote.versionId);
  });

  it("is one for a person of another organization", async () => {
    const quote = await seedPrivateApproved(world);
    await changeQuote(quote.id, { personId: await seedHomeOwner(world.orgB) });

    await expectNothingMoves(() => send(quote), PERSON_NOT_FOUND);
    await expectStillApproved(quote.versionId);
  });

  it("is one of another organization", async () => {
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027", {
      quote: { companyId: null, personId: await seedHomeOwner(world.orgB) },
      version: { status: "approved" },
    });

    await expectNothingMoves(() => send(foreign), NOT_FOUND);
    await expectStillApproved(foreign.versionId);
  });
});

describe("a customer that another request is changing", () => {
  it("is not copied when the data is being removed", async () => {
    const quote = await seedPrivateApproved(world);

    const answer = await runWhileUncommitted(
      async (tx) => {
        await lockPerson(tx, { organizationId: world.orgA }, quote.personId);
        await tx.person.updateMany({
          where: { id: quote.personId, organizationId: world.orgA },
          data: ERASED,
        });
      },
      () => send(quote),
    );

    expect(answer).toEqual(PERSON_ERASED);
    await expectStillApproved(quote.versionId);
  });

  it("is not copied when the quote is losing it", async () => {
    const quote = await seedPrivateApproved(world);

    const answer = await runWhileUncommitted(
      async (tx) => {
        await lockQuote(tx, { organizationId: world.orgA }, quote.id);
        await tx.quote.updateMany({
          where: { id: quote.id, organizationId: world.orgA },
          data: { personId: null },
        });
      },
      () => send(quote),
    );

    expect(answer).toEqual(BUYER_MISSING);
    await expectStillApproved(quote.versionId);
  });
});
