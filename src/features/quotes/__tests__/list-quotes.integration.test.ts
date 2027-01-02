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
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import {
  createQuotesWorld,
  NOW,
  SAVED_AT,
  seedQuote,
  seedVersion,
  signInAs,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

async function numbers(input: object = {}): Promise<string[]> {
  const { items } = await listQuotesQuery(input);
  return items.map(({ number }) => number);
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

describe("the list of quotes", () => {
  beforeEach(async () => {
    await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: {
        ownerId: world.olga.id,
        createdAt: new Date("2027-02-01T10:00:00.000Z"),
      },
      version: { validUntil: "2027-06-30" },
    });
    await seedQuote(world.orgA, world.own, "Q/2/2027", {
      quote: {
        companyId: world.own.contoso,
        ownerId: world.marek.id,
        currency: "EUR",
        createdAt: new Date("2027-02-03T10:00:00.000Z"),
      },
      version: { status: "sent", validUntil: "2027-05-31" },
    });
    await seedQuote(world.orgA, world.own, "Q/3/2027", {
      quote: { createdAt: new Date("2027-02-02T10:00:00.000Z") },
      version: { status: "accepted", validUntil: "2027-07-31" },
    });
    await seedQuote(world.orgA, world.own, "Q/4/2027", {
      quote: { archivedAt: SAVED_AT, ownerId: world.olga.id },
    });
    await seedQuote(world.orgB, world.foreign, "Q/5/2027");
  });

  it("starts with the newest and has the fields of a row", async () => {
    const page = await listQuotesQuery({});

    expect(page).toMatchObject({
      totalItems: 3,
      totalPages: 1,
      currentPage: 1,
      pageSize: 50,
    });
    expect(page.items.map(({ number }) => number)).toEqual([
      "Q/2/2027",
      "Q/3/2027",
      "Q/1/2027",
    ]);
    expect(page.items[0]).toStrictEqual({
      id: expect.any(String),
      number: "Q/2/2027",
      customer: { kind: "company", name: "Contoso" },
      ownerName: "marek",
      currency: "EUR",
      status: "sent",
      validUntil: "2027-05-31",
      net: "70",
      tax: "16.1",
      gross: "86.1",
    });
    expect(page.items[1]).toMatchObject({ ownerName: null });
  });

  it.each([
    [{ sortBy: "createdAt", sortDir: "asc" }, ["1", "3", "2"]],
    [{ sortBy: "validUntil" }, ["2", "1", "3"]],
    [{ sortBy: "validUntil", sortDir: "desc" }, ["3", "1", "2"]],
    [{ archived: "true" }, ["4"]],
    [{ status: "sent" }, ["2"]],
    [{ status: "draft" }, ["1"]],
    [{ status: "expired" }, []],
    [{ search: "q/3" }, ["3"]],
    [{ search: "CONTO" }, ["2"]],
    [{ search: "%" }, []],
    [{ search: "contoso", status: "draft" }, []],
    [{ search: "Q/4" }, []],
    [{ search: "Q/5" }, []],
  ])("for %j gives %j", async (input, expected) => {
    expect(await numbers(input)).toEqual(
      expected.map((number) => `Q/${number}/2027`),
    );
  });

  it("is narrowed by a salesperson and a company", async () => {
    expect(await numbers({ ownerId: world.olga.id })).toEqual(["Q/1/2027"]);
    expect(await numbers({ ownerId: world.olga.id, archived: "true" })).toEqual(
      ["Q/4/2027"],
    );
    expect(await numbers({ companyId: world.own.contoso })).toEqual([
      "Q/2/2027",
    ]);
    expect(await numbers({ companyId: world.foreign.northwind })).toEqual([]);
  });

  it("is given in pages with the whole count", async () => {
    for (let made = 10; made < 33; made += 1) {
      await seedQuote(world.orgA, world.own, `Q/${made}/2027`);
    }

    expect(await listQuotesQuery({ pageSize: "25", page: "2" })).toMatchObject({
      totalItems: 26,
      totalPages: 2,
      currentPage: 2,
      items: [expect.anything()],
    });
  });

  it("shows B only its own quotes", async () => {
    await signInAs(world.celina, world.orgB);

    expect(await numbers()).toEqual(["Q/5/2027"]);
    expect(await numbers({ companyId: world.own.contoso })).toEqual([]);
  });

  it("shows and filters by the current version, not by an older one", async () => {
    const { id } = await seedQuote(world.orgA, world.own, "Q/9/2027", {
      version: { status: "expired", gross: "1" },
    });
    await seedVersion(world.orgA, id, world.own.exempt, {
      versionNumber: 2,
      gross: "2",
      validUntil: "2027-08-31",
    });

    expect(await numbers({ status: "expired" })).toEqual([]);
    expect(
      await listQuotesQuery({ status: "draft", search: "Q/9" }),
    ).toMatchObject({
      items: [{ status: "draft", gross: "2", validUntil: "2027-08-31" }],
    });
  });
});

describe("quotes with the same day", () => {
  it.each([
    {},
    { sortBy: "createdAt", sortDir: "asc" },
    { sortBy: "validUntil", sortDir: "asc" },
    { sortBy: "validUntil", sortDir: "desc" },
  ])("stand in one order for %j", async (input) => {
    for (const place of [2, 3, 1]) {
      await seedQuote(world.orgA, world.own, `Q/${place}/2027`, {
        quote: { id: `0190a000-0000-7000-8000-00000000000${place}` },
      });
    }

    expect(await numbers(input)).toEqual(["Q/3/2027", "Q/2/2027", "Q/1/2027"]);
  });
});

describe("the quotes that end within 7 days", () => {
  async function seedDay(day: string, status = "sent"): Promise<void> {
    await seedQuote(world.orgA, world.own, `${status} ${day}`, {
      version: { status, validUntil: day },
    });
  }

  it("end from today to the seventh day, in the timezone of the organization", async () => {
    await seedDay("2027-02-28");
    await seedDay("2027-03-01");
    await seedDay("2027-03-02");
    await seedDay("2027-03-08");
    await seedDay("2027-03-09");
    await seedDay("2027-03-10");
    const ending = { endsSoon: "true", sortBy: "validUntil" };

    expect(await numbers(ending)).toEqual([
      "sent 2027-03-01",
      "sent 2027-03-02",
      "sent 2027-03-08",
    ]);

    vi.setSystemTime(new Date("2027-03-01T23:30:00.000Z"));

    expect(await numbers(ending)).toEqual([
      "sent 2027-03-02",
      "sent 2027-03-08",
      "sent 2027-03-09",
    ]);
  });

  it("are only those that can still change or be accepted", async () => {
    for (const status of [
      "draft",
      "pending_approval",
      "approved",
      "sent",
      "accepted",
      "rejected",
      "expired",
      "superseded",
    ]) {
      await seedDay("2027-03-05", status);
    }

    expect((await numbers({ endsSoon: "true" })).toSorted()).toEqual([
      "approved 2027-03-05",
      "draft 2027-03-05",
      "pending_approval 2027-03-05",
      "sent 2027-03-05",
    ]);
    expect(await numbers({ endsSoon: "true", status: "accepted" })).toEqual([]);
    expect(await numbers({ endsSoon: "true", status: "draft" })).toEqual([
      "draft 2027-03-05",
    ]);
  });
});
