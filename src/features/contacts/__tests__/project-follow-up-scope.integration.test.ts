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
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import { listOpenFollowUpsQuery } from "../services/queries/list-open-follow-ups-query";
import {
  COMPANY_NOT_FOUND,
  createWorld,
  NOT_FOUND,
  NOW,
  PERSON_NOT_FOUND,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { CLOSED, seedFollowUp } from "./follow-ups-fixture";
import { contactsTables, linkPerson, seedPerson } from "./people-fixture";

const DAY = "2027-03-10";

let world: World;
let ownCompany: string;
let companyOfOlga: string;
let own: string;
let ofOlga: string;
let both: string;
let hidden: Record<
  "company" | "person" | "companyOfOwn" | "personOfOwn",
  string
>;

const add = (companyId: string | null, personId: string | null) =>
  addFollowUpCommand({
    dueOn: DAY,
    reasonId: null,
    note: null,
    companyId,
    personId,
  });
const change = (id: string) =>
  updateFollowUpCommand({
    id,
    version: SAVED_VERSION,
    dueOn: DAY,
    reasonId: null,
    note: "Changed",
    assigneeId: null,
  });
const close = (id: string) =>
  closeFollowUpCommand({ id, version: SAVED_VERSION, outcome: "done" });

async function expectNoChange(
  call: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await contactsTables();

  expect(await call()).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  ownCompany = await seedCompany(world.orgA, "Own", {
    ownerId: world.marek.id,
  });
  companyOfOlga = await seedCompany(world.orgA, "Of Olga", {
    ownerId: world.olga.id,
  });
  own = await seedPerson(world.orgA, { lastName: "Own" });
  ofOlga = await seedPerson(world.orgA, { lastName: "Of Olga" });
  await linkPerson(world.orgA, ownCompany, own);
  await linkPerson(world.orgA, companyOfOlga, ofOlga);
  const seed = (companyId: string | null, personId: string | null) =>
    seedFollowUp(world.orgA, DAY, {
      companyId,
      personId,
      assigneeId: world.marek.id,
      createdById: world.marek.id,
    });
  both = await seed(ownCompany, own);
  hidden = {
    company: await seed(companyOfOlga, null),
    person: await seed(null, ofOlga),
    companyOfOwn: await seed(companyOfOlga, own),
    personOfOwn: await seed(ownCompany, ofOlga),
  };
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that shows a member only own companies and their people", () => {
  it("gives the follow-ups of own records, without those with a hidden party", async () => {
    for (const about of [{ companyId: ownCompany }, { personId: own }]) {
      const rows = await listOpenFollowUpsQuery(about);

      expect(rows).toMatchObject([{ id: both }]);
      expect(JSON.stringify(rows)).not.toContain("Of Olga");
    }
  });

  it("gives nothing about a hidden company or person", async () => {
    for (const about of [{ companyId: companyOfOlga }, { personId: ofOlga }]) {
      expect(await listOpenFollowUpsQuery(about)).toEqual([]);
    }
  });

  it("adds none about a hidden company or person", async () => {
    for (const personId of [null, own]) {
      await expectNoChange(
        () => add(companyOfOlga, personId),
        COMPANY_NOT_FOUND,
      );
    }
    for (const companyId of [null, ownCompany]) {
      await expectNoChange(() => add(companyId, ofOlga), PERSON_NOT_FOUND);
    }
  });

  it("neither changes nor closes one with a hidden party, also an own one", async () => {
    for (const id of Object.values(hidden)) {
      await expectNoChange(() => change(id), NOT_FOUND);
      await expectNoChange(() => close(id), NOT_FOUND);
    }
  });

  it("does not say that a hidden one is closed or changed", async () => {
    const closed = await seedFollowUp(world.orgA, DAY, {
      companyId: companyOfOlga,
      ...CLOSED,
    });

    await expectNoChange(() => close(closed), NOT_FOUND);
    await expectNoChange(
      () =>
        closeFollowUpCommand({
          id: hidden.company,
          version: "2027-03-01T08:00:00.000Z",
          outcome: "done",
        }),
      NOT_FOUND,
    );
  });

  it("lets a member work with the own ones", async () => {
    expect(await add(ownCompany, own)).toMatchObject({ success: true });
    expect(await close(both)).toEqual({ success: true });
  });

  it("gives an owner of the organization all of them", async () => {
    await signInAs(world.olga, world.orgA);

    const ofCompany = await listOpenFollowUpsQuery({
      companyId: companyOfOlga,
    });
    const ofPerson = await listOpenFollowUpsQuery({ personId: own });

    expect(ofCompany.map(({ id }) => id).toSorted()).toEqual(
      [hidden.company, hidden.companyOfOwn].toSorted(),
    );
    expect(ofPerson.map(({ id }) => id).toSorted()).toEqual(
      [both, hidden.companyOfOwn].toSorted(),
    );
    expect(await change(hidden.personOfOwn)).toEqual({ success: true });
    expect(await close(hidden.companyOfOwn)).toEqual({ success: true });
  });
});
