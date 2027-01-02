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

import { erasePersonCommand } from "@/features/contacts/services/commands/erase-person-command";
import { prisma } from "@/shared/lib/prisma";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import { ANNA_BUYER, ANY_NAME, seedPrivate } from "./private-fixture";
import {
  audits,
  createQuotesWorld,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  SAVED_AT,
  seedQuote,
  seedVersion,
  signInAs,
  storedQuote,
  storedVersions,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

function erase() {
  return erasePersonCommand({ id: world.own.anna, typedName: "Nowak" });
}

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.olga, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a private customer whose data is removed", () => {
  it.each(["draft", "pending_approval", "approved"])(
    "leaves an unsent quote that is %s, which then has no customer",
    async (status) => {
      const { id } = await seedPrivate(world.orgA, world.own, "Q/1/2027", {
        version: { status },
      });

      expect(await erase()).toEqual({ success: true });

      expect(await storedQuote(id)).toMatchObject({
        companyId: null,
        personId: null,
      });
      expect(await storedVersions(id)).toMatchObject([
        { status, updatedAt: SAVED_AT },
      ]);
      expect(await listQuotesQuery({})).toMatchObject({
        totalItems: 1,
        items: [{ number: "Q/1/2027", customer: null }],
      });
      expect(await getQuoteQuery(id)).toMatchObject({
        company: null,
        person: null,
      });
    },
  );

  it("leaves an unsent quote in the archive", async () => {
    const { id } = await seedPrivate(world.orgA, world.own, "Q/1/2027", {
      quote: { archivedAt: SAVED_AT },
    });

    expect(await erase()).toEqual({ success: true });

    expect(await storedQuote(id)).toMatchObject({ personId: null });
    expect(await listQuotesQuery({ archived: "true" })).toMatchObject({
      items: [{ customer: null }],
    });
  });

  it("stays in a quote with a sent version, without a name", async () => {
    const version = { status: "sent", sentAt: SAVED_AT, buyer: ANNA_BUYER };
    const sent = await seedPrivate(world.orgA, world.own, "Q/1/2027", {
      version,
    });
    const again = await seedPrivate(world.orgA, world.own, "Q/2/2027", {
      version: { ...version, status: "rejected" },
    });
    await seedVersion(world.orgA, again.id, world.own.exempt, {
      versionNumber: 2,
    });

    expect(await erase()).toEqual({ success: true });

    for (const { id } of [sent, again]) {
      expect(await storedQuote(id)).toMatchObject({
        companyId: null,
        personId: world.own.anna,
      });
      expect(await getQuoteQuery(id)).toMatchObject({
        company: null,
        person: { id: world.own.anna, name: "" },
        wasSent: true,
      });
    }
    expect((await storedVersions(sent.id))[0]?.buyer).toEqual(ANNA_BUYER);
    expect(await listQuotesQuery({})).toMatchObject({
      totalItems: 2,
      items: [
        { customer: { kind: "person", name: null } },
        { customer: { kind: "person", name: null } },
      ],
    });
  });

  it("does not take the company, another person or the same name in B out of quotes", async () => {
    const ofCompany = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { personId: world.own.anna },
    });
    const ewa = await seedPrivate(world.orgA, world.own, "Q/2/2027", {
      quote: { personId: world.own.ewa },
    });
    const foreign = await seedPrivate(world.orgB, world.foreign, "Q/1/2027");

    expect(await erase()).toEqual({ success: true });

    expect(await storedQuote(ofCompany.id)).toMatchObject({
      companyId: world.own.northwind,
      personId: null,
    });
    expect(await storedQuote(ewa.id)).toMatchObject({
      personId: world.own.ewa,
    });
    expect(await storedQuote(foreign.id)).toMatchObject({
      personId: world.foreign.anna,
    });
  });

  it("is not named in an event or in the log of quotes", async () => {
    await seedPrivate(world.orgA, world.own, "Q/1/2027");

    expect(await erase()).toEqual({ success: true });

    expect(JSON.stringify([received, audits])).not.toMatch(ANY_NAME);
  });
});
