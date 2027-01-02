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

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import {
  allowQuoteWrites,
  AMOUNT_TOO_LARGE,
  archiveCompany,
  audits,
  COMPANY_NOT_FOUND,
  createQuotesWorld,
  forgetQuoteTraces,
  INVALID_INPUT,
  leaveOrganization,
  linkPerson,
  NEW_VERSION,
  NOT_A_DRAFT,
  NOT_FOUND,
  NOW,
  OWNER_NOT_MEMBER,
  PERSON_NOT_LINKED,
  PRICE_MISSING,
  quoteInput,
  received,
  RECORD_CHANGED,
  recordQuoteTraces,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  seedGroup,
  seedPriceList,
  seedQuote,
  seedVersion,
  sentEvents,
  signInAs,
  storedItems,
  storedQuote,
  storedQuotes,
  storedSums,
  storedVersions,
  TAX_RATE_NOT_FOUND,
  typedItem,
  UNKNOWN_ID,
  VARIANT_NOT_FOUND,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;
let quote: { id: string; versionId: string };

function save(fields: object = {}) {
  return updateDraftCommand({
    ...quoteInput(world.own, {
      personId: world.own.anna,
      ownerId: world.olga.id,
    }),
    versionId: quote.versionId,
    version: SAVED_VERSION,
    ...fields,
  });
}

async function expectNothingChanged(
  attempt: () => Promise<unknown>,
  refusal: object,
): Promise<void> {
  const before = await storedQuotes();
  expect(await attempt()).toEqual(refusal);
  expect(await storedQuotes()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
  quote = await seedQuote(world.orgA, world.own, "Q/7/2027", {
    quote: { personId: world.own.anna, ownerId: world.olga.id },
    items: [{ name: "First" }, { name: "Second" }],
  });
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a changed draft", () => {
  it("is replaced as a whole and counted with the prices of today", async () => {
    expect(
      await save({
        companyId: world.own.contoso,
        personId: world.own.ewa,
        ownerId: world.marek.id,
        validUntil: "2027-04-15",
        introduction: "Hello",
        terms: "14 days",
        internalNote: "Note",
      }),
    ).toEqual({ success: true });

    expect(await storedQuote(quote.id)).toMatchObject({
      number: "Q/7/2027",
      companyId: world.own.contoso,
      personId: world.own.ewa,
      ownerId: world.marek.id,
      currentVersionId: quote.versionId,
    });
    expect(await storedVersions(quote.id)).toMatchObject([
      {
        id: quote.versionId,
        versionNumber: 1,
        status: "draft",
        validUntil: new Date("2027-04-15T00:00:00.000Z"),
        introduction: "Hello",
        terms: "14 days",
        internalNote: "Note",
        updatedAt: NOW,
      },
    ]);
    expect(await storedItems(quote.versionId)).toMatchObject([
      {
        organizationId: world.orgA,
        position: 0,
        variantId: world.own.cable,
        name: "Cable, 10 m",
        unitPrice: "100",
        listPrice: "100",
        net: "180",
      },
    ]);
    expect(await storedSums(quote.id)).toEqual([
      { net: "180", tax: "41.4", gross: "221.4" },
    ]);
  });

  it("is sent as one event, and the log has the old and the new total", async () => {
    await save();

    expect(sentEvents()).toEqual([
      {
        name: "quotes.draft-updated",
        payload: {
          quoteId: quote.id,
          number: "Q/7/2027",
          versionId: quote.versionId,
          versionNumber: 1,
        },
      },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        action: "quotes.draft-updated",
        entityType: "quotes.quote",
        entityId: quote.id,
        oldData: expect.objectContaining({ gross: "86.1" }),
        newData: expect.objectContaining({ gross: "221.4" }),
      }),
    ]);
  });

  it("gets a new price from a changed list", async () => {
    await save();
    await withoutTenantScope("test seed", () =>
      prisma.priceListItem.updateMany({
        where: { variantId: world.own.cable },
        data: { unitPrice: "110" },
      }),
    );

    expect(await save({ version: NEW_VERSION })).toEqual({ success: true });
    expect(await storedItems(quote.versionId)).toMatchObject([
      { unitPrice: "110", listPrice: "110", net: "198" },
    ]);
  });

  it("can have another currency before the first version is sent", async () => {
    await seedPriceList(world.orgA, "Euro", {
      currency: "EUR",
      prices: [[world.own.cable, "0", "25"]],
    });

    expect(await save({ currency: "EUR" })).toEqual({ success: true });
    expect(await storedQuote(quote.id)).toMatchObject({ currency: "EUR" });
    expect(await storedItems(quote.versionId)).toMatchObject([
      { unitPrice: "25", priceListName: "Euro" },
    ]);
  });

  it("does not change another draft of the company", async () => {
    const other = await seedQuote(world.orgA, world.own, "Q/8/2027");

    expect(await save()).toEqual({ success: true });

    expect(await storedItems(other.versionId)).toMatchObject([
      { name: "Saved item", updatedAt: SAVED_AT },
    ]);
    expect(await storedSums(other.id)).toEqual([
      { net: "70", tax: "16.1", gross: "86.1" },
    ]);
  });
});

describe("a draft that two people change", () => {
  it("is saved once at the same moment", async () => {
    const results = await Promise.all([
      save({ internalNote: "one" }),
      save({ internalNote: "two" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([RECORD_CHANGED]);
    expect(await storedVersions(quote.id)).toMatchObject([
      { internalNote: results[0]?.success ? "one" : "two" },
    ]);
    expect(await storedItems(quote.versionId)).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it("is not saved twice with the same version, also when only the salesperson changed", async () => {
    expect(await save({ ownerId: world.marek.id })).toEqual({ success: true });
    forgetQuoteTraces();

    await expectNothingChanged(() => save({ ownerId: null }), RECORD_CHANGED);
    expect(await save({ version: NEW_VERSION, ownerId: null })).toEqual({
      success: true,
    });
  });

  it.each(["2027-03-01T08:59:59.999Z", "2027-03-01T09:00:00.001Z"])(
    "is refused with the version %s",
    async (version) => {
      await expectNothingChanged(() => save({ version }), RECORD_CHANGED);
    },
  );
});

describe("a version that is not a draft", () => {
  it.each([
    "pending_approval",
    "approved",
    "sent",
    "accepted",
    "rejected",
    "expired",
    "superseded",
  ])("does not change when it is %s", async (status) => {
    const closed = await seedQuote(world.orgA, world.own, "Q/8/2027", {
      version: { status },
    });

    await expectNothingChanged(
      () => save({ versionId: closed.versionId }),
      NOT_A_DRAFT,
    );
  });
});

describe("a draft after an earlier version was sent", () => {
  beforeEach(async () => {
    quote = await seedQuote(world.orgA, world.own, "Q/9/2027", {
      quote: { personId: world.own.anna, ownerId: world.olga.id },
      version: { status: "rejected", sentAt: SAVED_AT },
    });
    quote.versionId = await seedVersion(
      world.orgA,
      quote.id,
      world.own.exempt,
      { versionNumber: 2 },
    );
  });

  it("keeps its company", async () => {
    await expectNothingChanged(
      () => save({ companyId: world.own.contoso, personId: null }),
      INVALID_INPUT,
    );
  });

  it("keeps its currency", async () => {
    await expectNothingChanged(
      () => save({ currency: "EUR", items: [typedItem(world.own.exempt)] }),
      INVALID_INPUT,
    );
  });

  it("can change in everything else, and the sent version stays", async () => {
    const [sent] = await storedVersions(quote.id);
    const sentItems = await storedItems(sent?.id ?? "");

    expect(await save({ ownerId: null, personId: null })).toEqual({
      success: true,
    });

    expect(await storedQuote(quote.id)).toMatchObject({
      ownerId: null,
      personId: null,
      currentVersionId: quote.versionId,
    });
    expect((await storedVersions(quote.id))[0]).toEqual(sent);
    expect(await storedItems(sent?.id ?? "")).toEqual(sentItems);
    expect(sentEvents()).toMatchObject([{ payload: { versionNumber: 2 } }]);
  });
});

describe("a draft whose people and company changed in the meantime", () => {
  it("opens and saves with the same company after it was archived", async () => {
    await archiveCompany(world.own.northwind);

    expect(await getQuoteQuery(quote.id)).toMatchObject({
      company: { id: world.own.northwind, name: "Northwind", isArchived: true },
    });
    expect(await save()).toEqual({ success: true });
    expect(await storedSums(quote.id)).toEqual([
      { net: "180", tax: "41.4", gross: "221.4" },
    ]);
  });

  it("keeps the price of the group of an archived company", async () => {
    const groupId = await seedGroup(world.orgA, "Wholesale", "wholesale");
    await withoutTenantScope("test seed", () =>
      prisma.company.updateMany({
        where: { id: world.own.northwind },
        data: { groupId, archivedAt: SAVED_AT },
      }),
    );
    await seedPriceList(world.orgA, "Wholesale", {
      forEveryone: false,
      groupIds: [groupId],
      prices: [[world.own.cable, "0", "80"]],
    });

    expect(await save()).toEqual({ success: true });
    expect(await storedItems(quote.versionId)).toMatchObject([
      { unitPrice: "80" },
    ]);
  });

  it("cannot move to an archived company", async () => {
    await archiveCompany(world.own.contoso);

    await expectNothingChanged(
      () => save({ companyId: world.own.contoso, personId: null }),
      COMPANY_NOT_FOUND,
    );
  });

  it.each([
    ["an archived company", () => world.own.contoso],
    ["a company of B", () => world.foreign.contoso],
    ["an unknown company", () => UNKNOWN_ID],
  ])(
    "cannot move to %s, also with the person who was there",
    async (_name, companyId) => {
      await archiveCompany(world.own.contoso);

      await expectNothingChanged(
        () => save({ companyId: companyId() }),
        COMPANY_NOT_FOUND,
      );
    },
  );

  it("keeps a person who is no longer linked and a salesperson who left", async () => {
    await withoutTenantScope("test seed", () =>
      prisma.companyPerson.deleteMany({
        where: { personId: world.own.anna },
      }),
    );
    await leaveOrganization(world.olga, world.orgA);

    expect(await save()).toEqual({ success: true });
    expect(await storedQuote(quote.id)).toMatchObject({
      personId: world.own.anna,
      ownerId: world.olga.id,
    });
  });

  it("checks the same person again when the company is another one", async () => {
    await expectNothingChanged(
      () => save({ companyId: world.own.contoso }),
      PERSON_NOT_LINKED,
    );
  });

  it("keeps the person when the other company has the same one", async () => {
    await linkPerson(world.orgA, world.own.contoso, world.own.anna);

    expect(await save({ companyId: world.own.contoso })).toEqual({
      success: true,
    });
    expect(await storedQuote(quote.id)).toMatchObject({
      companyId: world.own.contoso,
      personId: world.own.anna,
    });
  });
});

describe("a refused change of a draft", () => {
  const catalogItem = (variantId: string, fields: object = {}) => ({
    variantId,
    quantity: "1",
    discountPercent: "0",
    ...fields,
  });

  it.each<[string, () => object, object]>([
    [
      "a typed price of a product with a price",
      () => ({
        items: [catalogItem(world.own.cable, { unitPrice: "1" })],
      }),
      INVALID_INPUT,
    ],
    [
      "a product without a price",
      () => ({ items: [catalogItem(world.own.unpriced)] }),
      PRICE_MISSING,
    ],
    [
      "an amount above the limit",
      () => ({
        items: [typedItem(world.own.exempt, { unitPrice: "1000000000000" })],
      }),
      AMOUNT_TOO_LARGE,
    ],
    [
      "a last day more than five years ahead",
      () => ({ validUntil: "2032-03-02" }),
      INVALID_INPUT,
    ],
    [
      "a company of B",
      () => ({ companyId: world.foreign.northwind, personId: null }),
      COMPANY_NOT_FOUND,
    ],
    [
      "a person of another company",
      () => ({ personId: world.own.ewa }),
      PERSON_NOT_LINKED,
    ],
    [
      "a salesperson of B",
      () => ({ ownerId: world.celina.id }),
      OWNER_NOT_MEMBER,
    ],
    [
      "a product of B",
      () => ({ items: [catalogItem(world.foreign.cable)] }),
      VARIANT_NOT_FOUND,
    ],
    [
      "a tax rate of B",
      () => ({ items: [typedItem(world.foreign.exempt)] }),
      TAX_RATE_NOT_FOUND,
    ],
    ["an unknown version", () => ({ versionId: UNKNOWN_ID }), NOT_FOUND],
    ["the id of the quote", () => ({ versionId: quote.id }), NOT_FOUND],
  ])("with %s leaves the draft as it was", async (_name, fields, refusal) => {
    await expectNothingChanged(() => save(fields()), refusal);
  });

  it("for an archived quote leaves it as it was", async () => {
    const archived = await seedQuote(world.orgA, world.own, "Q/8/2027", {
      quote: { archivedAt: SAVED_AT },
    });

    await expectNothingChanged(
      () => save({ versionId: archived.versionId }),
      NOT_FOUND,
    );
  });

  it("because the database fails at the items keeps the old ones", async () => {
    await refuseQuoteWrites(["quote_items"]);
    try {
      await expectNothingChanged(() => save(), SAVE_FAILED);
    } finally {
      await allowQuoteWrites();
    }
    expect(await storedItems(quote.versionId)).toMatchObject([
      { name: "First" },
      { name: "Second" },
    ]);
  });
});
