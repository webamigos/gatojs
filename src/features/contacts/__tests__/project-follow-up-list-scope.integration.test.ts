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

// WHY: a project that shows a person only own companies and their people changes these two definitions.
vi.mock("../services/company-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    companyScope: defineDataScope({
      model: "Company",
      everyRecord: "contacts.archive",
      own: ({ userId }) => ({ ownerId: userId }),
    }),
  };
});
vi.mock("../services/person-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    personScope: defineDataScope({
      model: "Person",
      everyRecord: "contacts.archive",
      own: ({ userId }) => ({
        companies: { some: { company: { ownerId: userId } } },
      }),
    }),
  };
});

import { prisma } from "@/shared/lib/prisma";
import { countFollowUpsQuery } from "../services/queries/count-follow-ups-query";
import { listFollowUpsQuery } from "../services/queries/list-follow-ups-query";
import {
  createWorld,
  NOW,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedFollowUp, seedReason } from "./follow-ups-fixture";
import { linkPerson, seedPerson } from "./people-fixture";

let world: World;
let noAnswer: string;
let quoteSent: string;

const daysOf = async (input: unknown) =>
  (await listFollowUpsQuery(input)).items.map(({ dueOn }) => dueOn);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  const { orgA, marek, olga } = world;
  const ownCompany = await seedCompany(orgA, "Own", { ownerId: marek.id });
  const companyOfOlga = await seedCompany(orgA, "Of Olga", {
    ownerId: olga.id,
    phone: "999000",
  });
  const own = await seedPerson(orgA, { lastName: "Own" });
  const ofOlga = await seedPerson(orgA, {
    lastName: "Of Olga",
    phone: "999001",
  });
  await linkPerson(orgA, ownCompany, own);
  await linkPerson(orgA, companyOfOlga, ofOlga);
  noAnswer = await seedReason(orgA, "No answer");
  quoteSent = await seedReason(orgA, "Quote sent");
  const seed = (
    dueOn: string,
    reasonId: string | null,
    companyId: string | null,
    personId: string | null,
  ) =>
    seedFollowUp(orgA, dueOn, {
      companyId,
      personId,
      reasonId,
      assigneeId: marek.id,
      createdById: marek.id,
    });
  await seed("2027-02-20", noAnswer, ownCompany, null);
  await seed("2027-02-21", noAnswer, companyOfOlga, null);
  await seed("2027-02-22", null, null, ofOlga);
  await seed("2027-03-01", null, null, own);
  await seed("2027-03-10", noAnswer, ownCompany, own);
  await seed("2027-03-11", quoteSent, companyOfOlga, own);
  await seed("2027-03-12", null, ownCompany, ofOlga);
  await signInAs(marek, orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that shows a member only own companies and their people", () => {
  it("lists only the follow-ups without a hidden party, also among own ones", async () => {
    for (const assignee of ["mine", "everyone", world.marek.id]) {
      const page = await listFollowUpsQuery({ assignee });

      expect(page.items.map(({ dueOn }) => dueOn)).toEqual([
        "2027-02-20",
        "2027-03-01",
        "2027-03-10",
      ]);
      expect(page).toMatchObject({ totalItems: 3, totalPages: 1 });
      expect(JSON.stringify(page)).not.toMatch(/Of Olga|99900/);
    }
    expect(await daysOf({ reason: quoteSent })).toEqual([]);
    expect(await daysOf({ reason: "none" })).toEqual(["2027-03-01"]);
    expect(await daysOf({ state: "overdue" })).toEqual(["2027-02-20"]);
  });

  it("counts only those, and still names every reason", async () => {
    for (const assignee of ["mine", "everyone"]) {
      expect(await countFollowUpsQuery({ assignee })).toStrictEqual({
        states: { overdue: 1, today: 1, later: 1 },
        reasons: [
          { id: noAnswer, name: "No answer", count: 2 },
          { id: quoteSent, name: "Quote sent", count: 0 },
        ],
        withoutReason: 1,
      });
    }
  });

  it("lists and counts all of them for an owner of the organization", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await daysOf({ assignee: "everyone" })).toEqual([
      "2027-02-20",
      "2027-02-21",
      "2027-02-22",
      "2027-03-01",
      "2027-03-10",
      "2027-03-11",
      "2027-03-12",
    ]);
    expect(await countFollowUpsQuery({ assignee: "everyone" })).toStrictEqual({
      states: { overdue: 3, today: 1, later: 3 },
      reasons: [
        { id: noAnswer, name: "No answer", count: 3 },
        { id: quoteSent, name: "Quote sent", count: 1 },
      ],
      withoutReason: 3,
    });
  });
});
