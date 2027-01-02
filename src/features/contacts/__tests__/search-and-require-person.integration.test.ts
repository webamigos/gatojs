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

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { requirePerson } from "../api";
import { searchPeopleQuery } from "../services/queries/search-people-query";
import {
  createWorld,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import { ANNA, ERASED, seedPerson } from "./people-fixture";

let world: World;

async function labels(search: string | undefined): Promise<string[]> {
  const { options } = await searchPeopleQuery(search);
  return options.map(({ label }) => label);
}

async function required(id: string) {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => requirePerson(tx, context, id)),
  );
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the search of people for a select field", () => {
  it("finds an active person of the organization by names and email", async () => {
    const anna = await seedPerson(world.orgA, ANNA);
    await seedPerson(world.orgA, { firstName: "Ewa", lastName: "Nowak" });
    await seedPerson(world.orgA, { ...ANNA, archivedAt: SAVED_AT });
    await seedPerson(world.orgB, ANNA);

    for (const text of ["nowak anna", "ANNA", "anna@north"]) {
      expect(await searchPeopleQuery(text)).toStrictEqual({
        options: [{ value: anna, label: "Anna Nowak" }],
        hasMore: false,
      });
    }
    expect(await labels("555100")).toEqual([]);
    expect(await labels("%")).toEqual([]);
  });

  it("without a text gives the active people in the order of the list", async () => {
    await seedPerson(world.orgA, { firstName: "Beata" });
    await seedPerson(world.orgA, { firstName: "Zofia", lastName: "Nowak" });
    await seedPerson(world.orgA, ANNA);
    await seedPerson(world.orgA, { lastName: "Adamska" });
    await seedPerson(world.orgA, ERASED);
    await seedPerson(world.orgB, { firstName: "Brave" });

    expect(await labels(undefined)).toEqual([
      "Adamska",
      "Anna Nowak",
      "Zofia Nowak",
      "Beata",
    ]);
  });

  it("gives an empty label to a person without names", async () => {
    const id = await seedPerson(world.orgA, { email: "office@north.example" });

    expect(await searchPeopleQuery("office")).toStrictEqual({
      options: [{ value: id, label: "" }],
      hasMore: false,
    });
  });

  it.each([
    [20, false],
    [21, true],
  ])("gives 20 of %i and says if there are more", async (count, more) => {
    for (let made = 0; made < count; made += 1) {
      await seedPerson(world.orgA, { lastName: "Many" });
    }

    const { options, hasMore } = await searchPeopleQuery("many");

    expect(options).toHaveLength(20);
    expect(hasMore).toBe(more);
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expect(searchPeopleQuery(undefined)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});

describe("a person that another module points at", () => {
  it("is given with the fields and the name, and nothing more", async () => {
    const id = await seedPerson(world.orgA, ANNA);
    const onlyLast = await seedPerson(world.orgA, { lastName: "Nowak" });

    expect(await required(id)).toStrictEqual({
      id,
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@northwind.example",
      phone: "555100",
      street: null,
      postalCode: null,
      city: null,
      country: null,
      name: "Anna Nowak",
    });
    expect(await required(onlyLast)).toMatchObject({
      firstName: null,
      name: "Nowak",
    });
  });

  it("has an empty name when the record has no names", async () => {
    const id = await seedPerson(world.orgA, { email: "office@north.example" });

    expect(await required(id)).toStrictEqual({
      id,
      firstName: null,
      lastName: null,
      email: "office@north.example",
      phone: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      name: "",
    });
  });

  it("must be active and of this organization", async () => {
    const archived = await seedPerson(world.orgA, {
      ...ANNA,
      archivedAt: SAVED_AT,
    });
    const foreign = await seedPerson(world.orgB, ANNA);
    const foreignErased = await seedPerson(world.orgB, ERASED);

    for (const id of [archived, foreign, foreignErased]) {
      await expect(required(id)).rejects.toMatchObject({
        name: "DomainError",
        code: "contacts.person-not-found",
      });
    }
  });

  it("is refused with its own code when the data was removed", async () => {
    const id = await seedPerson(world.orgA, ERASED);

    await expect(required(id)).rejects.toMatchObject({
      name: "DomainError",
      code: "contacts.person-erased",
    });
  });

  it.each([
    UNKNOWN_ID,
    "anna",
    "",
    undefined as unknown as string,
    { not: null } as unknown as string,
  ])("must have a known id, and %j is none", async (id) => {
    await seedPerson(world.orgA, ANNA);

    await expect(required(id)).rejects.toMatchObject({
      code: "contacts.person-not-found",
    });
  });
});
