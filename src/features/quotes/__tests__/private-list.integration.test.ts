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

import { prisma } from "@/shared/lib/prisma";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import { ANNA_BUYER, removePersonalData, seedPrivate } from "./private-fixture";
import {
  createQuotesWorld,
  NOW,
  SAVED_AT,
  seedCustomer,
  seedPerson,
  seedQuote,
  signInAs,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

async function numbers(input: object = {}): Promise<string[]> {
  const { items, totalItems } = await listQuotesQuery(input);
  expect(totalItems).toBe(items.length);
  return items.map(({ number }) => number).toSorted();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the customer of a row", () => {
  it("is a company with its name, also when it has a recipient", async () => {
    await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { personId: world.own.anna },
    });

    const { items } = await listQuotesQuery({});

    expect(items).toHaveLength(1);
    expect(items[0]?.customer).toStrictEqual({
      kind: "company",
      name: "Northwind",
    });
  });

  it.each([
    [{ firstName: "Anna", lastName: "Nowak" }, "Anna Nowak"],
    [{ firstName: "Anna" }, "Anna"],
    [{ lastName: "Nowak" }, "Nowak"],
  ])("is a private person %j as %j", async (fields, name) => {
    const personId = await seedPerson(world.orgA, fields);
    await seedPrivate(world.orgA, world.own, "Q/1/2027", {
      quote: { personId },
    });

    const { items } = await listQuotesQuery({});

    expect(items).toHaveLength(1);
    expect(items[0]?.customer).toStrictEqual({ kind: "person", name });
  });

  it("is a person without a name after the data was removed", async () => {
    await seedPrivate(world.orgA, world.own, "Q/1/2027", {
      version: { status: "sent", sentAt: SAVED_AT, buyer: ANNA_BUYER },
    });
    await removePersonalData(world.own.anna);

    const { items } = await listQuotesQuery({});

    expect(items).toHaveLength(1);
    expect(items[0]?.customer).toStrictEqual({ kind: "person", name: null });
  });

  it("is null without a company and a person", async () => {
    await seedPrivate(world.orgA, world.own, "Q/1/2027", {
      quote: { personId: null },
    });

    const { items } = await listQuotesQuery({});

    expect(items).toHaveLength(1);
    expect(items[0]?.customer).toBeNull();
  });
});

describe("the list with private persons", () => {
  beforeEach(async () => {
    const nowakCompany = await seedCustomer(world.orgA, "Nowak Windows");
    await seedPrivate(world.orgA, world.own, "Q/1/2027");
    await seedQuote(world.orgA, world.own, "Q/2/2027", {
      quote: { personId: world.own.anna },
    });
    await seedPrivate(world.orgA, world.own, "Q/3/2027", {
      quote: { personId: world.own.ewa },
      version: { status: "approved" },
    });
    await seedPrivate(world.orgA, world.own, "Q/4/2027", {
      quote: { personId: null },
    });
    await seedPrivate(world.orgA, world.own, "Q/5/2027", {
      quote: { archivedAt: SAVED_AT },
    });
    await seedPrivate(world.orgB, world.foreign, "Q/6/2027");
    await seedQuote(world.orgA, world.own, "Q/7/2027", {
      quote: { companyId: nowakCompany },
    });
  });

  it.each([
    [{}, ["1", "2", "3", "4", "7"]],
    [{ search: "nowak" }, ["1", "7"]],
    [{ search: "NOWAK" }, ["1", "7"]],
    [{ search: "anna" }, ["1"]],
    [{ search: "nowak anna" }, ["1"]],
    [{ search: "Anna Nowak" }, ["1"]],
    [{ search: "  nowak   anna " }, ["1"]],
    [{ search: "anna x" }, []],
    [{ search: "x anna" }, []],
    [{ search: "anna adamska" }, []],
    [{ search: "adam" }, ["3"]],
    [{ search: "anna@northwind.example" }, []],
    [{ search: "example" }, []],
    [{ search: "northwind" }, ["2"]],
    [{ search: "nowak windows" }, ["7"]],
    [{ search: "northwind nowak" }, []],
    [{ search: "q/3" }, ["3"]],
    [{ search: "%" }, []],
    [{ search: "_" }, []],
    [{ search: "nowak %" }, []],
    [{ search: "Q/5" }, []],
    [{ search: "Q/6" }, []],
    [{ search: "nowak", archived: "true" }, ["5"]],
    [{ buyer: "company" }, ["2", "7"]],
    [{ buyer: "person" }, ["1", "3", "4"]],
    [{ buyer: "person", search: "nowak" }, ["1"]],
    [{ buyer: "company", search: "nowak" }, ["7"]],
    [{ buyer: "person", status: "approved" }, ["3"]],
    [{ buyer: "person", archived: "true" }, ["5"]],
    [{ buyer: "company", archived: "true" }, []],
    [{ buyer: "x" }, ["1", "2", "3", "4", "7"]],
    [{ buyer: "" }, ["1", "2", "3", "4", "7"]],
    [{ buyer: ["person"] }, ["1", "2", "3", "4", "7"]],
  ])("for %j gives %j", async (input, expected) => {
    expect(await numbers(input)).toEqual(
      expected.map((number) => `Q/${number}/2027`),
    );
  });

  it("of a company has no quote of its employee as a private person", async () => {
    const companyId = world.own.northwind;

    expect(await numbers({ companyId })).toEqual(["Q/2/2027"]);
    expect(await numbers({ companyId, buyer: "company" })).toEqual([
      "Q/2/2027",
    ]);
    expect(await numbers({ companyId, buyer: "person" })).toEqual([]);
  });

  it("does not show a private person of A to B", async () => {
    await signInAs(world.celina, world.orgB);

    expect(await numbers()).toEqual(["Q/6/2027"]);
    expect(await numbers({ search: "nowak" })).toEqual(["Q/6/2027"]);
    expect(await numbers({ search: "adamska" })).toEqual([]);
    expect(await numbers({ buyer: "person" })).toEqual(["Q/6/2027"]);
    expect(await numbers({ buyer: "company" })).toEqual([]);
  });
});

describe("the page of a quote", () => {
  it("has the private person and no company", async () => {
    const { id } = await seedPrivate(world.orgA, world.own, "Q/1/2027");

    const quote = await getQuoteQuery(id);

    expect(quote?.company).toBeNull();
    expect(quote?.person).toStrictEqual({
      id: world.own.anna,
      name: "Anna Nowak",
    });
  });

  it("has neither without a customer", async () => {
    const { id } = await seedPrivate(world.orgA, world.own, "Q/1/2027", {
      quote: { personId: null },
    });

    expect(await getQuoteQuery(id)).toMatchObject({
      number: "Q/1/2027",
      company: null,
      person: null,
    });
  });

  it("has an empty name after the data of a sent quote was removed", async () => {
    const { id } = await seedPrivate(world.orgA, world.own, "Q/1/2027", {
      version: { status: "sent", sentAt: SAVED_AT, buyer: ANNA_BUYER },
    });
    await removePersonalData(world.own.anna);

    const quote = await getQuoteQuery(id);

    expect(quote?.company).toBeNull();
    expect(quote?.person).toStrictEqual({ id: world.own.anna, name: "" });
  });

  it("of a private person of A is not there for B", async () => {
    const { id } = await seedPrivate(world.orgA, world.own, "Q/1/2027");
    await signInAs(world.celina, world.orgB);

    expect(await getQuoteQuery(id)).toBeNull();
  });
});
