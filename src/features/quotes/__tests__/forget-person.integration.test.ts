import {
  afterAll,
  afterEach,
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
import {
  createQuotesWorld,
  NOW,
  SAVED_AT,
  seedQuote,
  seedVersion,
  signInAs,
  storedQuote,
  storedVersions,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

async function personOf(quoteId: string): Promise<string | null | undefined> {
  return (await storedQuote(quoteId))?.personId;
}

function erase() {
  return erasePersonCommand({ id: world.own.anna, typedName: "Nowak" });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.olga, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an erased person", () => {
  it("leaves every quote without a sent version, also an archived one", async () => {
    const quote = { personId: world.own.anna };
    const draft = await seedQuote(world.orgA, world.own, "Q/1/2027", { quote });
    const waiting = await seedQuote(world.orgA, world.own, "Q/2/2027", {
      quote,
      version: { status: "approved" },
    });
    const archived = await seedQuote(world.orgA, world.own, "Q/3/2027", {
      quote: { ...quote, archivedAt: SAVED_AT },
    });

    expect(await erase()).toEqual({ success: true });

    expect(await personOf(draft.id)).toBeNull();
    expect(await personOf(waiting.id)).toBeNull();
    expect(await personOf(archived.id)).toBeNull();
  });

  it("stays in a quote with a sent version, with the copied name", async () => {
    const quote = { personId: world.own.anna };
    const buyer = { company: "Northwind", person: "Anna Nowak" };
    const sent = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote,
      version: { status: "sent", sentAt: SAVED_AT, buyer },
    });
    const again = await seedQuote(world.orgA, world.own, "Q/2/2027", {
      quote,
      version: { status: "superseded", sentAt: SAVED_AT, buyer },
    });
    await seedVersion(world.orgA, again.id, world.own.exempt, {
      versionNumber: 2,
    });

    expect(await erase()).toEqual({ success: true });

    expect(await personOf(sent.id)).toBe(world.own.anna);
    expect(await personOf(again.id)).toBe(world.own.anna);
    expect(await storedVersions(sent.id)).toMatchObject([{ buyer }]);
  });

  it("does not take another person out of quotes, here or in B", async () => {
    const ewa = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { companyId: world.own.contoso, personId: world.own.ewa },
    });
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027", {
      quote: { personId: world.foreign.anna },
    });

    expect(await erase()).toEqual({ success: true });

    expect(await personOf(ewa.id)).toBe(world.own.ewa);
    expect(await personOf(foreign.id)).toBe(world.foreign.anna);
  });
});
