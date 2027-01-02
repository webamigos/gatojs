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

import { prisma } from "@/shared/lib/prisma";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import {
  createApprovalWorld,
  expectNothingMoves,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  ANNA_BUYER,
  ANY_NAME,
  archivePerson,
  PERSON_ERASED,
  removePersonalData,
  seedPrivateSent,
} from "./private-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  signInAs,
  storedQuote,
  storedVersions,
} from "./quotes-fixture";
import { seedSent } from "./send-fixture";
import { madeVersion, makeVersion, VERSION_IN_WORK } from "./versions-fixture";

let world: ApprovalWorld;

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

describe("a new version of a quote for a private person", () => {
  it("keeps the person, and no event or entry of the log has the name", async () => {
    const quote = await seedPrivateSent(world);

    expect(await makeVersion(quote)).toEqual(madeVersion(2));

    expect(await storedQuote(quote.id)).toMatchObject({
      companyId: null,
      personId: world.own.anna,
    });
    expect(await getQuoteQuery(quote.id)).toMatchObject({
      company: null,
      person: { id: world.own.anna, name: "Anna Nowak" },
      current: { versionNumber: 2, status: "draft", hasLostPerson: false },
    });
    expect((await storedVersion(quote.versionId)).buyer).toEqual(ANNA_BUYER);
    expect(received).not.toEqual([]);
    expect(audits).not.toEqual([]);
    expect(JSON.stringify([received, audits])).not.toMatch(ANY_NAME);
  });

  it("keeps the person from the archive", async () => {
    const quote = await seedPrivateSent(world);
    await archivePerson(world.own.anna);

    expect(await makeVersion(quote)).toEqual(madeVersion(2));
    expect(await storedQuote(quote.id)).toMatchObject({
      companyId: null,
      personId: world.own.anna,
    });
  });

  it("is not made after the data of the person was removed", async () => {
    const quote = await seedPrivateSent(world);
    await removePersonalData(world.own.anna);

    await expectNothingMoves(() => makeVersion(quote), PERSON_ERASED);
    expect(await storedVersions(quote.id)).toHaveLength(1);
    expect(await storedQuote(quote.id)).toMatchObject({
      personId: world.own.anna,
      currentVersionId: quote.versionId,
    });
  });

  it("is not made twice", async () => {
    const quote = await seedPrivateSent(world);

    const answers = await Promise.all([makeVersion(quote), makeVersion(quote)]);

    expect(answers).toHaveLength(2);
    expect(answers).toContainEqual(madeVersion(2));
    expect(answers).toContainEqual(VERSION_IN_WORK);
    expect(await storedVersions(quote.id)).toHaveLength(2);
  });
});

describe("a new version of a quote for a company", () => {
  it.each([
    ["in the archive", archivePerson],
    ["with removed data", removePersonalData],
  ])("loses a recipient %s and keeps the company", async (_name, leave) => {
    const quote = await seedSent(world);
    await leave(world.own.anna);

    expect(await makeVersion(quote)).toEqual(madeVersion(2));
    expect(await storedQuote(quote.id)).toMatchObject({
      companyId: world.own.northwind,
      personId: null,
    });
  });
});
