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
        permissions: ["contacts.edit", "contacts.archive", "contacts.erase"],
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

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { requirePerson } from "../api";
import { archivePersonCommand } from "../services/commands/archive-person-command";
import { createPersonCommand } from "../services/commands/create-person-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { linkPersonCommand } from "../services/commands/link-person-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";
import { setPrimaryPersonCommand } from "../services/commands/set-primary-person-command";
import { unlinkPersonCommand } from "../services/commands/unlink-person-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import { getPersonQuery } from "../services/queries/get-person-query";
import { listCompanyPeopleQuery } from "../services/queries/list-company-people-query";
import { listGroupOptionsQuery } from "../services/queries/list-group-options-query";
import { listGroupsQuery } from "../services/queries/list-groups-query";
import { listPeopleQuery } from "../services/queries/list-people-query";
import { searchPeopleQuery } from "../services/queries/search-people-query";
import {
  COMPANY_NOT_FOUND,
  createWorld,
  DENIED,
  giveRole,
  PAGE_NOT_FOUND,
  PERSON_NOT_FOUND,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  storedCompany,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  contactsTables,
  linkPerson,
  seedPerson,
  storedLinks,
  storedPerson,
} from "./people-fixture";

const NOT_THERE = expect.objectContaining({
  success: false,
  code: expect.stringMatching(
    /^(core\.record-not-found|contacts\.(company|person)-not-(found|linked))$/,
  ),
});

let world: World;
let ownCompany: string;
let companyOfOlga: string;
let own: string;
let ofOlga: string;
let archivedOfOlga: string;
let ofNobody: string;

const change = (id: string) =>
  updatePersonCommand({ id, version: SAVED_VERSION, ...ANNA, phone: "200" });
const erase = (id: string) => erasePersonCommand({ id, typedName: "Nowak" });
const link = (companyId: string, personId: string) =>
  linkPersonCommand({ companyId, personId, jobTitle: "Director" });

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
  own = await seedPerson(world.orgA, ANNA);
  ofOlga = await seedPerson(world.orgA, ANNA);
  archivedOfOlga = await seedPerson(world.orgA, {
    ...ANNA,
    archivedAt: SAVED_AT,
  });
  ofNobody = await seedPerson(world.orgA, ANNA);
  await linkPerson(world.orgA, ownCompany, own);
  await linkPerson(world.orgA, companyOfOlga, ofOlga);
  await linkPerson(world.orgA, companyOfOlga, archivedOfOlga);
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a member without the right to see people", () => {
  it("gets no answer from any query, also about an own person", async () => {
    for (const read of [
      () => listPeopleQuery({}),
      () => getPersonQuery(own),
      () => searchPeopleQuery("Anna"),
      () => listCompanyPeopleQuery(ownCompany),
      () => listGroupsQuery(),
      () => listGroupOptionsQuery(),
    ]) {
      await expect(read()).rejects.toMatchObject(PAGE_NOT_FOUND);
    }
  });

  it("cannot add, change or link a person", async () => {
    await expectNoChange(
      [
        () => createPersonCommand(ANNA),
        () => change(own),
        () => link(ownCompany, own),
        () => unlinkPersonCommand({ companyId: ownCompany, personId: own }),
        () => setPrimaryPersonCommand({ companyId: ownCompany, personId: own }),
      ],
      DENIED,
    );
  });
});

describe("a role that may only see people", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "reader"));

  it("sees all of them and changes none", async () => {
    expect(await listPeopleQuery({})).toMatchObject({ totalItems: 3 });
    expect(await getPersonQuery(ofOlga)).toMatchObject({ id: ofOlga });
    expect(await listCompanyPeopleQuery(companyOfOlga)).toHaveLength(1);

    await expectNoChange(
      [
        () => createPersonCommand(ANNA),
        () => change(own),
        () => link(ownCompany, own),
        () => archivePersonCommand({ recordId: own }),
        () => erase(own),
      ],
      DENIED,
    );
  });
});

describe("a role that may change people and not see all of them", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "seller"));

  it("does not find a person of somebody else's company, or of none", async () => {
    await expectNoChange(
      [
        () => change(ofOlga),
        () => change(ofNobody),
        () => archivePersonCommand({ recordId: ofOlga }),
        () => restorePersonCommand({ recordId: archivedOfOlga }),
        () => erase(ofOlga),
        () => erase(ofNobody),
      ],
      NOT_THERE,
    );
  });

  it("does not link such a person, or anybody to such a company", async () => {
    await expectNoChange(
      [() => link(ownCompany, ofOlga), () => link(ownCompany, ofNobody)],
      PERSON_NOT_FOUND,
    );
    await expectNoChange(
      [
        () => link(companyOfOlga, own),
        () =>
          createPersonCommand({
            ...ANNA,
            company: { id: companyOfOlga, jobTitle: null },
          }),
      ],
      COMPANY_NOT_FOUND,
    );
  });

  it("does not change the people of somebody else's company", async () => {
    await linkPerson(world.orgA, companyOfOlga, own);

    await expectNoChange(
      [
        () => unlinkPersonCommand({ companyId: companyOfOlga, personId: own }),
        () =>
          setPrimaryPersonCommand({ companyId: companyOfOlga, personId: own }),
        () =>
          setPrimaryPersonCommand({ companyId: companyOfOlga, personId: null }),
      ],
      NOT_THERE,
    );
  });

  it("removes an own person also from a company of somebody else", async () => {
    const shared = await seedPerson(world.orgA, ANNA);
    const main = await seedCompany(world.orgA, "Shared", {
      ownerId: world.olga.id,
      primaryPersonId: shared,
    });
    await linkPerson(world.orgA, ownCompany, shared);
    await linkPerson(world.orgA, main, shared, "Director");

    expect(await erase(shared)).toEqual({ success: true });

    expect(await storedLinks({ personId: shared })).toEqual([]);
    expect(await storedCompany(main)).toMatchObject({
      name: "Shared",
      primaryPersonId: null,
    });
  });

  it("points another record only at an own person", async () => {
    const context = await getOrgContext();
    const required = (id: string) =>
      runInRequestOrganization(context, () =>
        prisma.$transaction((tx) => requirePerson(tx, context, id)),
      );

    await expect(required(ofOlga)).rejects.toMatchObject({
      code: "contacts.person-not-found",
    });
    expect(await required(own)).toMatchObject({ id: own });
  });

  it("changes, links, archives and removes an own person", async () => {
    const second = await seedCompany(world.orgA, "Second", {
      ownerId: world.marek.id,
    });

    expect(await change(own)).toEqual({ success: true });
    expect(await link(second, own)).toEqual({ success: true });
    expect(
      await setPrimaryPersonCommand({ companyId: second, personId: own }),
    ).toEqual({ success: true });
    expect(await storedCompany(second)).toMatchObject({ primaryPersonId: own });
    expect(await archivePersonCommand({ recordId: own })).toMatchObject({
      success: true,
    });
    expect(await restorePersonCommand({ recordId: own })).toMatchObject({
      success: true,
    });
    expect(await erase(own)).toEqual({ success: true });
    expect(await storedPerson(own)).toMatchObject({ lastName: null });
    expect(await storedLinks({ personId: own })).toEqual([]);
  });
});
