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

import { erasePersonCommand } from "@/features/contacts/services/commands/erase-person-command";
import { prisma } from "@/shared/lib/prisma";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { createApprovalWorld, type ApprovalWorld } from "./approval-fixture";
import {
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  signInAs,
} from "./quotes-fixture";
import {
  seedPrivateApproved,
  seedPrivateSent,
} from "./private-sending-fixture";
import { changePerson, NORTHWIND_BUYER, send } from "./send-fixture";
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

const { kind: _kind, ...COPY_WITHOUT_KIND } = NORTHWIND_BUYER;

describe("a private quote inside the app", () => {
  it("names nobody in the copy before the sending, and the person after it", async () => {
    const quote = await seedPrivateApproved(world);
    expect(await getQuoteQuery(quote.id)).toMatchObject({
      company: null,
      person: { id: quote.personId, name: "Anna Nowak" },
      current: { isSent: false, sentTo: null },
    });

    await send(quote);

    expect(await getQuoteQuery(quote.id)).toMatchObject({
      company: null,
      person: { id: quote.personId, name: "Anna Nowak" },
      current: { isSent: true, sentTo: "Anna Nowak", hasLostPerson: false },
    });
  });

  it("keeps the name from the copy when the person has a new one", async () => {
    const quote = await seedPrivateSent(world);
    await changePerson(quote.personId, { lastName: "Kowalska" });

    expect(await getQuoteQuery(quote.id)).toMatchObject({
      person: { name: "Anna Kowalska" },
      current: { sentTo: "Anna Nowak" },
    });
  });

  it("keeps the name after the data was removed, but not in the next draft", async () => {
    const quote = await seedPrivateSent(world);
    await seedNext(world, quote, 2, "draft");
    await signInAs(world.olga, world.orgA);
    expect(
      await erasePersonCommand({ id: quote.personId, typedName: "Nowak" }),
    ).toEqual({ success: true });

    expect(await getQuoteQuery(quote.id, 1)).toMatchObject({
      current: { versionNumber: 1, isSent: true, sentTo: "Anna Nowak" },
    });
    const draft = await getQuoteQuery(quote.id);
    expect(draft).toMatchObject({
      current: { versionNumber: 2, isSent: false, sentTo: null },
    });
    expect(JSON.stringify(draft)).not.toContain("Nowak");
  });

  it("is still the recipient at a company for a copy saved without a kind", async () => {
    const quote = await seedPrivateSent(world, { buyer: COPY_WITHOUT_KIND });

    expect(await getQuoteQuery(quote.id)).toMatchObject({
      company: { name: "Northwind" },
      current: { sentTo: "Anna Nowak" },
    });
  });

  it("of a company without a recipient names nobody, not the company", async () => {
    const quote = await seedPrivateSent(world, {
      buyer: { ...NORTHWIND_BUYER, person: null },
    });

    expect(await getQuoteQuery(quote.id)).toMatchObject({
      current: { isSent: true, sentTo: null },
    });
  });
});
