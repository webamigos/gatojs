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

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { prisma } from "@/shared/lib/prisma";
import { createPersonCommand } from "../services/commands/create-person-command";
import { erasePersonCommand } from "../services/commands/erase-person-command";
import { linkPersonCommand } from "../services/commands/link-person-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";
import { setPrimaryPersonCommand } from "../services/commands/set-primary-person-command";
import { unlinkPersonCommand } from "../services/commands/unlink-person-command";
import { updatePersonCommand } from "../services/commands/update-person-command";
import { lockPeopleOfCompany, lockPerson } from "../services/person-lock";
import {
  createWorld,
  forgetTraces,
  NOW,
  PERSON_ERASED,
  PERSON_NOT_LINKED,
  RECORD_CHANGED,
  received,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  storedCompany,
  type World,
} from "./contacts-fixture";
import {
  ANNA,
  linkPerson,
  NO_PERSONAL_DATA,
  runWhileUncommitted,
  seedPerson,
  storedLinks,
  storedPerson,
} from "./people-fixture";

let world: World;
let northwind: string;
let anna: string;

const link = () =>
  linkPersonCommand({ companyId: northwind, personId: anna, jobTitle: null });
const unlink = () =>
  unlinkPersonCommand({ companyId: northwind, personId: anna });
const makeMain = () =>
  setPrimaryPersonCommand({ companyId: northwind, personId: anna });
const erase = () => erasePersonCommand({ id: anna, typedName: "Nowak" });

const isOneOf =
  (...answers: { code: string }[]) =>
  (given: { code?: string }) =>
    answers.some(({ code }) => code === given.code);

async function eraseUncommitted(tx: DataScopeClient): Promise<void> {
  await lockPerson(tx, { organizationId: world.orgA }, anna);
  await tx.companyPerson.deleteMany({ where: { personId: anna } });
  await tx.person.updateMany({
    where: { id: anna, archivedAt: anyArchiveState },
    data: {
      ...NO_PERSONAL_DATA,
      erasedAt: NOW,
      archivedAt: NOW,
      updatedAt: NOW,
    },
  });
}

async function expectNobodyInTheCompany(): Promise<void> {
  expect(await storedLinks({ companyId: northwind })).toEqual([]);
  expect(await storedCompany(northwind)).toMatchObject({
    primaryPersonId: null,
  });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
  forgetTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a person whose data is being removed", () => {
  it("is not linked to a company", async () => {
    expect(await runWhileUncommitted(eraseUncommitted, link)).toEqual(
      PERSON_ERASED,
    );
    await expectNobodyInTheCompany();
    expect(received).toEqual([]);
  });

  it("does not become the main person", async () => {
    await linkPerson(world.orgA, northwind, anna);

    expect(await runWhileUncommitted(eraseUncommitted, makeMain)).toSatisfy(
      isOneOf(PERSON_ERASED, PERSON_NOT_LINKED),
    );
    await expectNobodyInTheCompany();
  });

  it("does not get the data back from an open form", async () => {
    expect(
      await runWhileUncommitted(eraseUncommitted, () =>
        updatePersonCommand({
          id: anna,
          version: SAVED_VERSION,
          ...ANNA,
          phone: "200",
        }),
      ),
    ).toSatisfy(isOneOf(PERSON_ERASED, RECORD_CHANGED));
    expect(await storedPerson(anna)).toMatchObject(NO_PERSONAL_DATA);
    expect(received).toEqual([]);
  });

  it("does not leave the archive", async () => {
    await prisma.person.updateMany({
      where: { id: anna, organizationId: world.orgA },
      data: { archivedAt: SAVED_AT },
    });

    expect(
      await runWhileUncommitted(eraseUncommitted, () =>
        restorePersonCommand({ recordId: anna }),
      ),
    ).toEqual(PERSON_ERASED);
    expect(await storedPerson(anna)).toMatchObject({
      erasedAt: NOW,
      archivedAt: NOW,
    });
    expect(received).toEqual([]);
  });
});

describe("the removal of the data of a person", () => {
  it("takes away a link that is being saved", async () => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPerson(tx, { organizationId: world.orgA }, anna);
        await tx.companyPerson.create({
          data: {
            organizationId: world.orgA,
            companyId: northwind,
            personId: anna,
            jobTitle: "Accountant",
          },
        });
      }, erase),
    ).toEqual({ success: true });
    await expectNobodyInTheCompany();
  });

  it("clears a main person who is being saved", async () => {
    await linkPerson(world.orgA, northwind, anna);

    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPerson(tx, { organizationId: world.orgA }, anna);
        await tx.company.updateMany({
          where: { id: northwind },
          data: { primaryPersonId: anna },
        });
      }, erase),
    ).toEqual({ success: true });
    await expectNobodyInTheCompany();
  });

  it("at the same moment as a link leaves no link, in any order", async () => {
    for (let round = 0; round < 8; round += 1) {
      anna = await seedPerson(world.orgA, ANNA);
      const calls = round % 2 === 0 ? [erase, link] : [link, erase];

      const results = await Promise.all(calls.map((call) => call()));

      const [erased, linked] = round % 2 === 0 ? results : results.toReversed();
      expect(erased).toEqual({ success: true });
      expect([{ success: true }, PERSON_ERASED]).toContainEqual(linked);
      await expectNobodyInTheCompany();
    }
  });
});

describe("unlinking a person and making them the main one", () => {
  beforeEach(() => linkPerson(world.orgA, northwind, anna));

  it("refuses the main person who is being unlinked", async () => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPeopleOfCompany(
          tx,
          { organizationId: world.orgA },
          northwind,
        );
        await tx.companyPerson.deleteMany({ where: { personId: anna } });
      }, makeMain),
    ).toEqual(PERSON_NOT_LINKED);
    await expectNobodyInTheCompany();
  });

  it("clears the main person who is being saved", async () => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await lockPeopleOfCompany(
          tx,
          { organizationId: world.orgA },
          northwind,
        );
        await tx.company.updateMany({
          where: { id: northwind },
          data: { primaryPersonId: anna },
        });
      }, unlink),
    ).toEqual({ success: true });
    await expectNobodyInTheCompany();
  });

  it("at the same moment leaves no main person, in any order", async () => {
    for (let round = 0; round < 8; round += 1) {
      const calls = round % 2 === 0 ? [unlink, makeMain] : [makeMain, unlink];

      await Promise.all(calls.map((call) => call()));

      await expectNobodyInTheCompany();
      await linkPerson(world.orgA, northwind, anna);
    }
  });
});

describe("a new person in a company and the removal of another one", () => {
  it("at the same moment both work", async () => {
    await linkPerson(world.orgA, northwind, anna);

    const [added, erased] = await Promise.all([
      createPersonCommand({
        ...ANNA,
        company: { id: northwind, jobTitle: null },
      }),
      erase(),
    ]);

    expect(erased).toEqual({ success: true });
    expect(await storedLinks({ companyId: northwind })).toEqual([
      { companyId: northwind, personId: added.data?.id, jobTitle: null },
    ]);
  });
});
