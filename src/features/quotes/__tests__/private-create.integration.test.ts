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
import type { QuoteInput } from "../contracts/quote.schemas";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import {
  ANY_NAME,
  archivePerson,
  expectNothingWritten,
  PERSON_ERASED,
  removePersonalData,
} from "./private-fixture";
import {
  audits,
  createQuotesWorld,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOW,
  PERSON_NOT_FOUND,
  PERSON_NOT_LINKED,
  quoteInput,
  received,
  recordQuoteTraces,
  seedPerson,
  sentEvents,
  signInAs,
  storedQuote,
  storedSums,
  UNKNOWN_ID,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

function create(fields: Partial<QuoteInput> = {}) {
  return createQuoteCommand(
    quoteInput(world.own, {
      companyId: null,
      personId: world.own.anna,
      ...fields,
    }),
  );
}

async function created(fields: Partial<QuoteInput> = {}): Promise<string> {
  const result = await create(fields);
  expect(result).toMatchObject({ success: true });
  return result.data?.id ?? "";
}

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a new quote for a private person", () => {
  it("is a draft of a person without any company", async () => {
    const personId = await seedPerson(world.orgA, {
      firstName: "Jan",
      lastName: "Lis",
    });

    const id = await created({ personId });

    expect(await storedQuote(id)).toMatchObject({
      organizationId: world.orgA,
      number: "Q/1/2027",
      companyId: null,
      personId,
    });
    expect(await storedSums(id)).toEqual([
      { net: "180", tax: "41.4", gross: "221.4" },
    ]);
    expect(await listQuotesQuery({})).toMatchObject({
      totalItems: 1,
      items: [{ id, customer: { kind: "person", name: "Jan Lis" } }],
    });
    expect(await getQuoteQuery(id)).toMatchObject({
      company: null,
      person: { id: personId, name: "Jan Lis" },
    });
  });

  it("can be for a person who also belongs to a company", async () => {
    const id = await created();

    expect(await storedQuote(id)).toMatchObject({
      companyId: null,
      personId: world.own.anna,
    });
  });

  it("is sent as one event and is in the log, without the name", async () => {
    const id = await created();

    expect(sentEvents()).toEqual([
      {
        name: "quotes.created",
        payload: {
          quoteId: id,
          number: "Q/1/2027",
          versionId: expect.any(String),
          versionNumber: 1,
        },
      },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({ action: "quotes.created", entityId: id }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(ANY_NAME);
  });

  it("is made twice, with two numbers, for two requests", async () => {
    const ids = await Promise.all([created(), created()]);
    const numbers = await Promise.all(
      ids.map(async (id) => (await storedQuote(id))?.number),
    );

    expect(numbers.toSorted()).toEqual(["Q/1/2027", "Q/2/2027"]);
  });
});

describe("a refused quote for a private person", () => {
  it.each<[string, () => Promise<Partial<QuoteInput>>, object]>([
    ["nobody", async () => ({ personId: null }), INVALID_INPUT],
    [
      "a person of B",
      async () => ({ personId: world.foreign.anna }),
      PERSON_NOT_FOUND,
    ],
    [
      "an unknown person",
      async () => ({ personId: UNKNOWN_ID }),
      PERSON_NOT_FOUND,
    ],
    [
      "the id of a company",
      async () => ({ personId: world.own.northwind }),
      PERSON_NOT_FOUND,
    ],
    [
      "a person in the archive",
      async () => {
        await archivePerson(world.own.anna);
        return {};
      },
      PERSON_NOT_FOUND,
    ],
    [
      "a person with removed data",
      async () => {
        await removePersonalData(world.own.anna);
        return {};
      },
      PERSON_ERASED,
    ],
    [
      "a company and a person who is not linked to it",
      async () => ({
        companyId: world.own.northwind,
        personId: world.own.ewa,
      }),
      PERSON_NOT_LINKED,
    ],
  ])(
    "with %s writes nothing and uses no number",
    async (_name, prepare, refusal) => {
      const fields = await prepare();

      await expectNothingWritten(() => create(fields), refusal);

      const next = await created({
        companyId: world.own.contoso,
        personId: world.own.ewa,
      });
      expect(await storedQuote(next)).toMatchObject({ number: "Q/1/2027" });
    },
  );
});
