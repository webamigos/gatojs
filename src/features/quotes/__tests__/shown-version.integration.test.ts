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

import { prisma } from "@/shared/lib/prisma";
import { getAnswerQuery } from "../services/queries/get-answer-query";
import { getMarginsQuery } from "../services/queries/get-margins-query";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import { accept, reject, seedShared } from "./answer-fixture";
import {
  createApprovalWorld,
  seedDraft,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  SAVED_AT,
  signInAs,
  storedItems,
} from "./quotes-fixture";
import {
  changePerson,
  changeQuote,
  NORTHWIND_BUYER,
  seedSent,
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
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function seedThree() {
  const first = await seedSent(world, { status: "superseded" });
  const second = await seedNext(world, first, 2, "rejected", {
    gross: "220.5",
    validUntil: "2027-04-02",
  });
  const third = await seedNext(world, first, 3, "draft", {
    gross: "330.5",
    validUntil: "2027-04-03",
  });
  return { id: first.id, first, second, third };
}

const VERSIONS = [
  {
    versionNumber: 3,
    status: "draft",
    gross: "330.5",
    validUntil: "2027-04-03",
  },
  {
    versionNumber: 2,
    status: "rejected",
    gross: "220.5",
    validUntil: "2027-04-02",
  },
  {
    versionNumber: 1,
    status: "superseded",
    gross: "110.7",
    validUntil: "2027-03-20",
  },
];

describe("a quote with three versions", () => {
  it("shows the current one without a number, and lists the newest first", async () => {
    const { id, third } = await seedThree();

    expect(await getQuoteQuery(id)).toMatchObject({
      id,
      wasSent: true,
      canHaveNewVersion: false,
      currentVersionNumber: 3,
      versions: VERSIONS,
      current: {
        id: third.versionId,
        versionNumber: 3,
        isSent: false,
        sentTo: null,
      },
    });
  });

  it("shows the asked one with its items and its copy of the buyer", async () => {
    const { id, second } = await seedThree();
    await changePerson(world.own.anna, { lastName: "Kowalska" });
    const [item] = await storedItems(second.versionId);

    expect(await getQuoteQuery(id, 2)).toMatchObject({
      currentVersionNumber: 3,
      versions: VERSIONS,
      person: { name: "Anna Kowalska" },
      current: {
        id: second.versionId,
        versionNumber: 2,
        status: "rejected",
        gross: "220.5",
        isSent: true,
        sentTo: "Anna Nowak",
        items: [{ id: item?.id }],
      },
    });
  });

  it("shows the asked one also when the database reads the one before it first", async () => {
    const first = await seedSent(world, {
      id: "01a27925-0900-7000-9000-000000000001",
      status: "rejected",
    });
    await seedNext(world, first, 2, "sent", {
      id: "01a27925-0900-7000-9000-000000000002",
      gross: "220.5",
      validUntil: "2027-04-02",
      terms: "Paid in 7 days",
    });

    for (const number of [undefined, 2]) {
      expect(await getQuoteQuery(first.id, number)).toMatchObject({
        current: {
          id: "01a27925-0900-7000-9000-000000000002",
          versionNumber: 2,
          status: "sent",
          gross: "220.5",
          validUntil: "2027-04-02",
          terms: "Paid in 7 days",
        },
      });
    }
  });

  it("has nothing for a number that does not exist", async () => {
    const { id } = await seedThree();
    await signInAs(world.hanna, world.orgA);

    for (const number of [0, 4, 99]) {
      expect(await getQuoteQuery(id, number)).toBeNull();
      expect(await getAnswerQuery(id, number)).toBeNull();
      expect(await getStatusChangesQuery(id, number)).toEqual([]);
      expect((await getMarginsQuery(id, number)).size).toBe(0);
    }
  });

  it("is not there for a member of another organization, also with a number", async () => {
    const { id } = await seedThree();
    await signInAs(world.celina, world.orgB);

    for (const number of [undefined, 1, 2, 3]) {
      expect(await getQuoteQuery(id, number)).toBeNull();
      expect(await getAnswerQuery(id, number)).toBeNull();
      expect(await getStatusChangesQuery(id, number)).toEqual([]);
      expect((await getMarginsQuery(id, number)).size).toBe(0);
    }
  });

  it("offers changes only for the version that is shown", async () => {
    const { id } = await seedThree();

    const namesOf = async (number?: number) =>
      (await getStatusChangesQuery(id, number)).map(({ name }) => name);

    expect(await namesOf()).toEqual(["confirm"]);
    expect(await namesOf(3)).toEqual(["confirm"]);
    expect(await namesOf(2)).toEqual([]);
    expect(await namesOf(1)).toEqual([]);
  });

  it("has the margins of the items of the version that is shown", async () => {
    const { id, first, third } = await seedThree();
    await signInAs(world.hanna, world.orgA);
    const idsOf = async (versionId: string) =>
      (await storedItems(versionId)).map((item) => item.id);

    expect([...(await getMarginsQuery(id)).keys()]).toEqual(
      await idsOf(third.versionId),
    );
    expect([...(await getMarginsQuery(id, 1)).entries()]).toEqual([
      [
        (await idsOf(first.versionId))[0],
        { cost: "50", marginPercent: "44.44", minMarginPercent: "20" },
      ],
    ]);
  });
});

describe("the answer to an older version", () => {
  it("is shown only with that version", async () => {
    const quote = await seedShared(world);
    await reject(quote);
    await seedNext(world, quote, 8, "draft");

    expect(await getAnswerQuery(quote.id)).toBeNull();
    expect(await getAnswerQuery(quote.id, 8)).toBeNull();
    expect(await getAnswerQuery(quote.id, 7)).toMatchObject({
      answer: "rejected",
      comment: "Too expensive",
    });
  });

  it("is the one shown first when it is an acceptance, although a newer version exists", async () => {
    const quote = await seedShared(world);
    await seedNext(world, quote, 8, "approved");
    await accept(quote);

    expect(await getAnswerQuery(quote.id)).toMatchObject({
      answer: "accepted",
    });
    expect(await getQuoteQuery(quote.id)).toMatchObject({
      canHaveNewVersion: false,
      currentVersionNumber: 7,
      versions: [{ versionNumber: 8 }, { versionNumber: 7 }],
      current: { versionNumber: 7, status: "accepted" },
    });
  });
});

describe("a quote with one version", () => {
  it.each([
    ["draft", false],
    ["pending_approval", false],
    ["approved", false],
    ["sent", true],
    ["accepted", false],
    ["rejected", true],
    ["expired", true],
  ])("that is %s can have a new one: %s", async (status, canHave) => {
    const { id } = await seedDraft(world, withinTheLimit(world), { status });

    expect(await getQuoteQuery(id)).toMatchObject({
      canHaveNewVersion: canHave,
    });
  });

  it("sent without a person names nobody", async () => {
    const quote = await seedSent(world, {
      buyer: { ...NORTHWIND_BUYER, person: null },
    });

    expect(await getQuoteQuery(quote.id)).toMatchObject({
      current: { isSent: true, sentTo: null },
    });
  });

  it("is shown by its number also from the archive", async () => {
    const quote = await seedSent(world, { status: "rejected" });
    await changeQuote(quote.id, { archivedAt: SAVED_AT });

    expect(await getQuoteQuery(quote.id, 1)).toMatchObject({
      archivedAt: SAVED_AT,
      current: { versionNumber: 1 },
    });
  });
});
