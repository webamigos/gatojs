import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: {
        permissions: {
          "contacts.view": ["owner", "admin"],
          "contacts.edit": ["owner", "admin"],
        },
      },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["contacts.view"],
      },
      seller: {
        base: "member",
        label: { en: "Seller", pl: "Handlowiec" },
        permissions: ["contacts.edit", "contacts.erase"],
      },
    },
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
import { addEntryCommand } from "../services/commands/add-entry-command";
import { deleteEntryCommand } from "../services/commands/delete-entry-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { updateEntryCommand } from "../services/commands/update-entry-command";
import { listEntriesQuery } from "../services/queries/list-entries-query";
import {
  createWorld,
  DENIED,
  giveRole,
  NOT_FOUND,
  PAGE_NOT_FOUND,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedEntry, textsAbout } from "./entries-fixture";
import { ANNA, contactsTables, linkPerson, seedPerson } from "./people-fixture";

let world: World;
let ownCompany: string;
let companyOfOlga: string;
let anna: string;
let entry: string;
let entryOfOlga: string;

const add = () =>
  addEntryCommand({
    kind: "note",
    text: "New",
    companyId: ownCompany,
    personId: null,
  });
const change = (id: string, companyId: string) =>
  updateEntryCommand({
    id,
    version: SAVED_VERSION,
    kind: "note",
    text: "Changed",
    companyId,
    personId: null,
  });
const remove = (id: string) =>
  deleteEntryCommand({ id, version: SAVED_VERSION });

async function expectNoChange(
  calls: (() => Promise<unknown>)[],
  answer: object,
): Promise<void> {
  const before = await contactsTables();
  for (const call of calls) {
    expect(await call()).toEqual(answer);
  }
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
  anna = await seedPerson(world.orgA, ANNA);
  await linkPerson(world.orgA, ownCompany, anna);
  const authorId = world.marek.id;
  entry = await seedEntry(world.orgA, { companyId: ownCompany, authorId });
  entryOfOlga = await seedEntry(world.orgA, {
    companyId: companyOfOlga,
    authorId,
  });
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a member without the right to see and edit contacts", () => {
  it("does not read a history, also of an own company", async () => {
    await expect(
      listEntriesQuery({ companyId: ownCompany }),
    ).rejects.toMatchObject(PAGE_NOT_FOUND);
  });

  it("adds, changes and deletes nothing, also an own entry", async () => {
    await expectNoChange(
      [add, () => change(entry, ownCompany), () => remove(entry)],
      DENIED,
    );
  });
});

describe("a role that may only see contacts", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "reader"));

  it("reads a history and may not change an own entry in it", async () => {
    expect(await listEntriesQuery({ companyId: ownCompany })).toMatchObject({
      entries: [{ id: entry, canChange: false }],
    });
    await expectNoChange(
      [add, () => change(entry, ownCompany), () => remove(entry)],
      DENIED,
    );
  });
});

describe("a role that may change contacts and not see all of them", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "seller"));

  it("works on the history of an own company only", async () => {
    await expectNoChange(
      [() => change(entryOfOlga, companyOfOlga), () => remove(entryOfOlga)],
      NOT_FOUND,
    );

    expect(await add()).toMatchObject({ success: true });
    expect(await remove(entry)).toEqual({ success: true });
  });

  it("removes with an own person also the entries of a hidden company", async () => {
    await seedEntry(world.orgA, { companyId: companyOfOlga, personId: anna });

    expect(await erasePersonCommand({ id: anna, typedName: "Nowak" })).toEqual({
      success: true,
    });

    expect(await textsAbout(anna)).toEqual([]);
  });
});
