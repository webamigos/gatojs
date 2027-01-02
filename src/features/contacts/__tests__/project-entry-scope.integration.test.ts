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
