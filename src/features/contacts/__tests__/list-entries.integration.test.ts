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

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { listEntriesQuery } from "../services/queries/list-entries-query";
import {
  createWorld,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import { seedEntry } from "./entries-fixture";
import { ANNA, seedPerson } from "./people-fixture";

const NOTHING = { entries: [], nextCursor: null };

const TWENTY_ONE = [
  ["01", "2027-02-28T21:00:00.000Z"],
  ["02", "2027-02-28T20:00:00.000Z"],
  ["03", "2027-02-28T19:00:00.000Z"],
  ["04", "2027-02-28T18:00:00.000Z"],
  ["05", "2027-02-28T17:00:00.000Z"],
  ["06", "2027-02-28T16:00:00.000Z"],
  ["07", "2027-02-28T15:00:00.000Z"],
  ["08", "2027-02-28T14:00:00.000Z"],
  ["09", "2027-02-28T13:00:00.000Z"],
  ["10", "2027-02-28T12:00:00.000Z"],
  ["11", "2027-02-28T11:00:00.000Z"],
  ["12", "2027-02-28T10:00:00.000Z"],
  ["13", "2027-02-28T09:00:00.000Z"],
  ["14", "2027-02-28T08:00:00.000Z"],
  ["15", "2027-02-28T07:00:00.000Z"],
  ["16", "2027-02-28T06:00:00.000Z"],
  ["17", "2027-02-28T05:00:00.000Z"],
  ["18", "2027-02-28T04:00:00.000Z"],
  ["19", "2027-02-28T03:00:00.000Z", "0190a000-0000-7000-8000-000000000a03"],
  ["20", "2027-02-28T03:00:00.000Z", "0190a000-0000-7000-8000-000000000a02"],
  ["21", "2027-02-28T03:00:00.000Z", "0190a000-0000-7000-8000-000000000a01"],
] as const;

const FIRST_TWENTY = [
  ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"],
  ...["11", "12", "13", "14", "15", "16", "17", "18", "19", "20"],
];

let world: World;
let northwind: string;
let anna: string;

async function seedMany(
  rows: readonly (readonly [string, string, string?])[],
  about: { companyId?: string; personId?: string },
): Promise<void> {
  for (const [text, occurredAt, id] of rows.toReversed()) {
    await seedEntry(world.orgA, {
      ...about,
      text,
      occurredAt: new Date(occurredAt),
      id,
    });
  }
}

async function textsOf(input: object) {
  const { entries, nextCursor } = await listEntriesQuery(input);
  return { texts: entries.map(({ text }) => text), nextCursor };
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  anna = await seedPerson(world.orgA, ANNA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the history of a company and of a person", () => {
  it("has an entry about both on both, with the names and without the id of the author", async () => {
    const id = await seedEntry(world.orgA, {
      kind: "call",
      text: "First\n\nSecond",
      occurredAt: new Date("2027-02-20T14:30:15.250Z"),
      companyId: northwind,
      personId: anna,
      authorId: world.olga.id,
      authorName: "Olga",
    });
    const page = {
      entries: [
        {
          id,
          version: "2027-03-01T09:00:00.000Z",
          kind: "call",
          text: "First\n\nSecond",
          occurredAt: "2027-02-20T14:30:15.250Z",
          authorName: "Olga",
          canChange: false,
          company: { id: northwind, name: "Northwind" },
          person: { id: anna, name: "Anna Nowak" },
        },
      ],
      nextCursor: null,
    };

    expect(await listEntriesQuery({ companyId: northwind })).toStrictEqual(
      page,
    );
    expect(await listEntriesQuery({ personId: anna })).toStrictEqual(page);
  });

  it("has nothing about other companies and people", async () => {
    const contoso = await seedCompany(world.orgA, "Contoso");
    const ewa = await seedPerson(world.orgA, { firstName: "Ewa" });
    await seedEntry(world.orgA, { text: "company", companyId: northwind });
    await seedEntry(world.orgA, { text: "person", personId: anna });
    await seedEntry(world.orgA, { companyId: contoso, personId: ewa });

    expect(await listEntriesQuery({ companyId: northwind })).toMatchObject({
      entries: [{ text: "company", person: null }],
    });
    expect((await textsOf({ companyId: northwind })).texts).toEqual([
      "company",
    ]);
    expect(await listEntriesQuery({ personId: anna })).toMatchObject({
      entries: [{ text: "person", company: null }],
    });
    expect((await textsOf({ personId: anna })).texts).toEqual(["person"]);
  });

  it("orders entries of the same moment by the id, from the last one", async () => {
    const moment = "2027-02-28T03:00:00.000Z";
    await seedMany(
      [
        ["b2", moment, "0190a000-0000-7000-8000-000000000b02"],
        ["b5", moment, "0190a000-0000-7000-8000-000000000b05"],
        ["b1", moment, "0190a000-0000-7000-8000-000000000b01"],
        ["b4", moment, "0190a000-0000-7000-8000-000000000b04"],
        ["b3", moment, "0190a000-0000-7000-8000-000000000b03"],
      ],
      { companyId: northwind, personId: anna },
    );
    // WHY: without statistics the planner reads the index, which has this order by accident.
    await withoutTenantScope(
      "test statistics",
      () => prisma.$executeRaw`ANALYZE contact_entries`,
    );
    const texts = ["b5", "b4", "b3", "b2", "b1"];

    expect((await textsOf({ companyId: northwind })).texts).toEqual(texts);
    expect((await textsOf({ personId: anna })).texts).toEqual(texts);
  });

  it("says for each entry whether the viewer may change it", async () => {
    await seedEntry(world.orgA, {
      text: "3 of Marek",
      companyId: northwind,
      authorId: world.marek.id,
      occurredAt: new Date("2027-02-03T00:00:00.000Z"),
    });
    await seedEntry(world.orgA, {
      text: "2 of Olga",
      companyId: northwind,
      authorId: world.olga.id,
      occurredAt: new Date("2027-02-02T00:00:00.000Z"),
    });
    await seedEntry(world.orgA, {
      text: "1 of nobody",
      companyId: northwind,
      authorId: null,
      occurredAt: new Date("2027-02-01T00:00:00.000Z"),
    });

    expect(await listEntriesQuery({ companyId: northwind })).toMatchObject({
      entries: [
        { canChange: true },
        { canChange: false },
        { canChange: false },
      ],
    });

    await signInAs(world.olga, world.orgA);

    expect(await listEntriesQuery({ companyId: northwind })).toMatchObject({
      entries: [{ canChange: true }, { canChange: true }, { canChange: true }],
    });
  });

  it("is shown for an archived company and an archived person", async () => {
    const old = { archivedAt: SAVED_AT };
    const companyId = await seedCompany(world.orgA, "Old", old);
    const personId = await seedPerson(world.orgA, { ...ANNA, ...old });
    await seedEntry(world.orgA, { companyId, personId });
    const entries = [
      {
        company: { id: companyId, name: "Old" },
        person: { id: personId, name: "Anna Nowak" },
      },
    ];

    expect(await listEntriesQuery({ companyId })).toMatchObject({ entries });
    expect(await listEntriesQuery({ personId })).toMatchObject({ entries });
  });

  it("names an archived party beside an active one, and its author may change the entry", async () => {
    const old = { archivedAt: SAVED_AT };
    const oldCompany = await seedCompany(world.orgA, "Old", old);
    const oldPerson = await seedPerson(world.orgA, {
      lastName: "Gone",
      ...old,
    });
    const authorId = world.marek.id;
    await seedEntry(world.orgA, {
      companyId: oldCompany,
      personId: anna,
      authorId,
    });
    await seedEntry(world.orgA, {
      companyId: northwind,
      personId: oldPerson,
      authorId,
    });

    expect(await listEntriesQuery({ personId: anna })).toMatchObject({
      entries: [
        {
          canChange: true,
          company: { id: oldCompany, name: "Old" },
          person: { id: anna, name: "Anna Nowak" },
        },
      ],
    });
    expect(await listEntriesQuery({ companyId: northwind })).toMatchObject({
      entries: [
        {
          canChange: true,
          company: { id: northwind, name: "Northwind" },
          person: { id: oldPerson, name: "Gone" },
        },
      ],
    });
  });
});

describe("the pages of a history", () => {
  it.each(["companyId", "personId"] as const)(
    "of 21 entries by %s have 20 and then 1, none twice, also with the same time",
    async (key) => {
      const about = { [key]: key === "companyId" ? northwind : anna };
      await seedMany(TWENTY_ONE, about);

      const first = await textsOf(about);
      expect(first.texts).toEqual(FIRST_TWENTY);
      expect(first.nextCursor).toEqual(expect.any(String));

      expect(await textsOf({ ...about, cursor: first.nextCursor })).toEqual({
        texts: ["21"],
        nextCursor: null,
      });
    },
  );

  it("go on to an older entry although its id is higher", async () => {
    await seedMany(
      [
        ...TWENTY_ONE,
        [
          "22",
          "2027-02-28T02:00:00.000Z",
          "0190a000-0000-7000-8000-000000000b00",
        ],
      ],
      { companyId: northwind },
    );
    const { nextCursor } = await textsOf({ companyId: northwind });

    expect(await textsOf({ companyId: northwind, cursor: nextCursor })).toEqual(
      { texts: ["21", "22"], nextCursor: null },
    );
  });

  it("end at exactly 20 entries", async () => {
    await seedMany(TWENTY_ONE.slice(0, 20), { companyId: northwind });

    expect(await textsOf({ companyId: northwind })).toEqual({
      texts: FIRST_TWENTY,
      nextCursor: null,
    });
  });

  it("do not lose an entry when a newer one is added in between", async () => {
    await seedMany(TWENTY_ONE, { companyId: northwind });
    const { nextCursor } = await textsOf({ companyId: northwind });
    await seedEntry(world.orgA, {
      text: "new",
      companyId: northwind,
      occurredAt: new Date("2027-03-01T09:30:00.000Z"),
    });

    expect(
      (await textsOf({ companyId: northwind, cursor: nextCursor })).texts,
    ).toEqual(["21"]);
  });

  it.each([
    "",
    "x",
    "_",
    "2027-03-01T10:00:00.000Z",
    "2027-03-01T10:00:00.000Z_",
    "2027-03-01T10:00:00.000Z_x",
    "yesterday_0190a000-0000-7000-8000-000000000a01",
    "2027-03-01T10:00:00.000Z_0190a000-0000-7000-8000-000000000a01_x",
    null,
    5,
  ])("are empty for the broken cursor %j", async (cursor) => {
    await seedEntry(world.orgA, { companyId: northwind });

    expect(await listEntriesQuery({ companyId: northwind, cursor })).toEqual(
      NOTHING,
    );
  });
});

describe("a history that is not there", () => {
  it("is of a foreign company or person, also with an entry", async () => {
    const companyId = await seedCompany(world.orgB, "Foreign");
    const personId = await seedPerson(world.orgB, ANNA);
    await seedEntry(world.orgB, { companyId, personId });

    for (const about of [{ companyId }, { personId }]) {
      expect(await listEntriesQuery(about)).toEqual(NOTHING);
    }

    await signInAs(world.celina, world.orgB);

    for (const about of [{ companyId }, { personId }]) {
      expect((await listEntriesQuery(about)).entries).toHaveLength(1);
    }
  });

  it("is asked for with a wrong input", async () => {
    await seedEntry(world.orgA, { companyId: northwind, personId: anna });

    for (const input of [
      undefined,
      null,
      {},
      "x",
      { companyId: "northwind" },
      { personId: "" },
      { companyId: null },
      { companyId: UNKNOWN_ID },
      { companyId: northwind, personId: anna },
      { companyId: northwind, organizationId: world.orgB },
    ]) {
      expect(await listEntriesQuery(input)).toEqual(NOTHING);
    }
  });

  it("leads a visitor without a session to the sign-in page", async () => {
    signOut();

    await expect(
      listEntriesQuery({ companyId: northwind }),
    ).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  });
});
