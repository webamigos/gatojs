import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import {
  createQuotesWorld,
  quoteInput,
  SAVED_AT,
  seedQuote,
  signInAs,
  storedQuote,
  storedQuotes,
  storedVersions,
  type QuotesWorld,
  type Records,
} from "./quotes-fixture";

let world: QuotesWorld;

async function fill(
  organizationId: string,
  records: Records,
  ownerId: string,
): Promise<string> {
  const draft = await seedQuote(organizationId, records, "Q/1/2026", {
    quote: { ownerId, personId: records.anna },
    version: { createdById: ownerId },
    items: [{ variantId: records.cable }],
  });
  await seedQuote(organizationId, records, "Q/2/2026", {
    version: { status: "sent", sentAt: SAVED_AT },
  });
  const accepted = await seedQuote(organizationId, records, "Q/3/2026", {
    quote: { archivedAt: SAVED_AT },
    version: { status: "accepted", sentAt: SAVED_AT },
  });
  await withoutTenantScope("test seed", async () => {
    await prisma.quoteAnswer.create({
      data: {
        organizationId,
        quoteId: accepted.id,
        versionId: accepted.versionId,
        acceptedQuoteId: accepted.id,
        answer: "accepted",
        answeredAt: SAVED_AT,
        channel: "link",
      },
    });
    await prisma.quoteSettings.create({ data: { organizationId } });
    await prisma.shareLink.create({
      data: {
        organizationId,
        target: "quotes.version",
        targetId: accepted.versionId,
        tokenHash: "hash-of-a-link",
        expiresAt: new Date("2027-06-18T22:00:00.000Z"),
      },
    });
  });
  return draft.id;
}

beforeEach(async () => {
  world = await createQuotesWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the tables of quotes", () => {
  it("lose everything of a deleted organization and nothing of another one", async () => {
    await fill(world.orgA, world.own, world.olga.id);
    await fill(world.orgB, world.foreign, world.celina.id);
    await signInAs(world.olga, world.orgA);
    expect(
      await createQuoteCommand(
        quoteInput(world.own, { validUntil: "2027-12-31" }),
      ),
    ).toMatchObject({ success: true });
    const ofB = await storedQuotes(world.orgB);

    await prisma.organization.delete({ where: { id: world.orgA } });

    expect(await storedQuotes(world.orgA)).toEqual({
      quotes: [],
      versions: [],
      items: [],
      answers: [],
      settings: [],
      links: [],
    });
    expect(ofB.quotes).toHaveLength(3);
    expect(ofB.links).toHaveLength(1);
    expect(await storedQuotes(world.orgB)).toEqual(ofB);
  });

  it("keep a quote whose salesperson and author is deleted", async () => {
    const quote = await fill(world.orgA, world.own, world.marek.id);

    await prisma.user.delete({ where: { id: world.marek.id } });

    expect(await storedQuote(quote)).toMatchObject({ ownerId: null });
    expect(await storedVersions(quote)).toMatchObject([{ createdById: null }]);
  });

  it("do not let a company, a product or a person of a quote be deleted", async () => {
    await fill(world.orgA, world.own, world.olga.id);

    await withoutTenantScope("test", async () => {
      await expect(
        prisma.company.deleteMany({ where: { id: world.own.northwind } }),
      ).rejects.toThrow();
      await expect(
        prisma.productVariant.deleteMany({ where: { id: world.own.cable } }),
      ).rejects.toThrow();
      await expect(
        prisma.taxRate.deleteMany({ where: { id: world.own.exempt } }),
      ).rejects.toThrow();
      await expect(
        prisma.person.deleteMany({ where: { id: world.own.anna } }),
      ).rejects.toThrow();
    });
  });
});
