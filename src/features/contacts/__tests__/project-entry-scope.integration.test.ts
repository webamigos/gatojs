import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { addEntryCommand } from "../services/commands/add-entry-command";
import { deleteEntryCommand } from "../services/commands/delete-entry-command";
import { updateEntryCommand } from "../services/commands/update-entry-command";
import { listEntriesQuery } from "../services/queries/list-entries-query";
import {
  COMPANY_NOT_FOUND,
  createWorld,
  NOT_FOUND,
  PERSON_NOT_FOUND,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedEntry } from "./entries-fixture";
import { contactsTables, linkPerson, seedPerson } from "./people-fixture";

const NOTHING = { entries: [], nextCursor: null };
const FIELDS = { kind: "note", text: "Changed" };

let world: World;
let ownCompany: string;
let companyOfOlga: string;
let own: string;
let ofOlga: string;
let ownEntry: string;
let hiddenByCompany: string;
let hiddenByPerson: string;

async function expectNoChange(
  call: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await contactsTables();

  expect(await call()).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
}

beforeEach(async () => {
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
  const authorId = world.marek.id;
  ownEntry = await seedEntry(world.orgA, {
    companyId: ownCompany,
    personId: own,
    authorId,
  });
  hiddenByCompany = await seedEntry(world.orgA, {
    companyId: companyOfOlga,
    authorId,
  });
  hiddenByPerson = await seedEntry(world.orgA, { personId: ofOlga, authorId });
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that shows a member only own companies and their people", () => {
  it("gives the history of own records and nothing of the others", async () => {
    for (const about of [{ companyId: ownCompany }, { personId: own }]) {
      expect(await listEntriesQuery(about)).toMatchObject({
        entries: [{ id: ownEntry }],
      });
    }
    for (const about of [{ companyId: companyOfOlga }, { personId: ofOlga }]) {
      expect(await listEntriesQuery(about)).toEqual(NOTHING);
    }
  });

  it("adds no entry about a hidden company or person", async () => {
    await expectNoChange(
      () =>
        addEntryCommand({
          ...FIELDS,
          companyId: companyOfOlga,
          personId: null,
        }),
      COMPANY_NOT_FOUND,
    );
    await expectNoChange(
      () => addEntryCommand({ ...FIELDS, companyId: null, personId: ofOlga }),
      PERSON_NOT_FOUND,
    );
  });

  it("neither changes nor deletes an own entry about a hidden record", async () => {
    for (const [id, companyId, personId] of [
      [hiddenByCompany, companyOfOlga, null],
      [hiddenByPerson, null, ofOlga],
    ] as const) {
      await expectNoChange(
        () =>
          updateEntryCommand({
            ...FIELDS,
            id,
            version: SAVED_VERSION,
            companyId,
            personId,
          }),
        NOT_FOUND,
      );
      await expectNoChange(
        () => deleteEntryCommand({ id, version: SAVED_VERSION }),
        NOT_FOUND,
      );
    }
  });

  it("does not move an own entry to a hidden company or person", async () => {
    const move = (companyId: string, personId: string) => () =>
      updateEntryCommand({
        ...FIELDS,
        id: ownEntry,
        version: SAVED_VERSION,
        companyId,
        personId,
      });

    await expectNoChange(move(companyOfOlga, own), COMPANY_NOT_FOUND);
    await expectNoChange(move(ownCompany, ofOlga), PERSON_NOT_FOUND);
  });

  it("gives an owner of the organization every history", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await listEntriesQuery({ companyId: companyOfOlga })).toMatchObject({
      entries: [{ id: hiddenByCompany }],
    });
    expect(await listEntriesQuery({ personId: ofOlga })).toMatchObject({
      entries: [{ id: hiddenByPerson }],
    });
    expect(
      await deleteEntryCommand({
        id: hiddenByCompany,
        version: SAVED_VERSION,
      }),
    ).toEqual({ success: true });
  });
});

describe("an entry with one party that its reader may not see", () => {
  let aboutHiddenCompany: string;
  let aboutHiddenPerson: string;

  beforeEach(async () => {
    const authorId = world.marek.id;
    aboutHiddenCompany = await seedEntry(world.orgA, {
      companyId: companyOfOlga,
      personId: own,
      authorId,
      occurredAt: new Date("2027-02-01T00:00:00.000Z"),
    });
    aboutHiddenPerson = await seedEntry(world.orgA, {
      companyId: ownCompany,
      personId: ofOlga,
      authorId,
      occurredAt: new Date("2027-02-01T00:00:00.000Z"),
    });
  });

  it("has no name of the company, and its author may not change it", async () => {
    const page = await listEntriesQuery({ personId: own });

    expect(page).toMatchObject({
      entries: [
        {
          id: ownEntry,
          canChange: true,
          company: { id: ownCompany, name: "Own" },
          person: { id: own, name: "Own" },
        },
        {
          id: aboutHiddenCompany,
          canChange: false,
          company: null,
          person: { id: own, name: "Own" },
        },
      ],
    });
    expect(JSON.stringify(page)).not.toContain("Of Olga");
    expect(JSON.stringify(page)).not.toContain(companyOfOlga);
  });

  it("has no name of the person, and its author may not change it", async () => {
    const page = await listEntriesQuery({ companyId: ownCompany });

    expect(page).toMatchObject({
      entries: [
        { id: ownEntry, canChange: true },
        {
          id: aboutHiddenPerson,
          canChange: false,
          company: { id: ownCompany, name: "Own" },
          person: null,
        },
      ],
    });
    expect(JSON.stringify(page)).not.toContain("Of Olga");
    expect(JSON.stringify(page)).not.toContain(ofOlga);
  });

  it("is not found by its author who changes or deletes it", async () => {
    for (const [id, about] of [
      [aboutHiddenCompany, { companyId: companyOfOlga, personId: own }],
      [aboutHiddenCompany, { companyId: null, personId: own }],
      [aboutHiddenPerson, { companyId: ownCompany, personId: ofOlga }],
      [aboutHiddenPerson, { companyId: ownCompany, personId: null }],
    ] as const) {
      await expectNoChange(
        () =>
          updateEntryCommand({
            ...FIELDS,
            ...about,
            id,
            version: SAVED_VERSION,
          }),
        NOT_FOUND,
      );
      await expectNoChange(
        () => deleteEntryCommand({ id, version: SAVED_VERSION }),
        NOT_FOUND,
      );
    }
  });

  it("is shown with both names to an owner of the organization, who changes it", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await listEntriesQuery({ companyId: companyOfOlga })).toMatchObject({
      entries: [
        { id: hiddenByCompany },
        {
          id: aboutHiddenCompany,
          canChange: true,
          company: { id: companyOfOlga, name: "Of Olga" },
          person: { id: own, name: "Own" },
        },
      ],
    });
    expect(await listEntriesQuery({ personId: ofOlga })).toMatchObject({
      entries: [
        { id: hiddenByPerson },
        {
          id: aboutHiddenPerson,
          canChange: true,
          company: { id: ownCompany, name: "Own" },
          person: { id: ofOlga, name: "Of Olga" },
        },
      ],
    });
    expect(
      await updateEntryCommand({
        ...FIELDS,
        id: aboutHiddenCompany,
        version: SAVED_VERSION,
        companyId: companyOfOlga,
        personId: own,
      }),
    ).toEqual({ success: true });
    expect(
      await deleteEntryCommand({
        id: aboutHiddenPerson,
        version: SAVED_VERSION,
      }),
    ).toEqual({ success: true });
  });
});

it("an entry with only a visible company or person is changed by its author", async () => {
  const authorId = world.marek.id;
  const occurredAt = new Date("2027-03-01T09:30:00.000Z");
  for (const about of [
    { companyId: ownCompany, personId: null },
    { companyId: null, personId: own },
  ]) {
    const id = await seedEntry(world.orgA, { ...about, authorId, occurredAt });
    const asked =
      about.companyId === null
        ? { personId: own }
        : { companyId: about.companyId };

    expect((await listEntriesQuery(asked)).entries[0]).toMatchObject({
      id,
      canChange: true,
    });
    expect(
      await updateEntryCommand({
        ...FIELDS,
        ...about,
        id,
        version: SAVED_VERSION,
      }),
    ).toEqual({ success: true });
  }
});
