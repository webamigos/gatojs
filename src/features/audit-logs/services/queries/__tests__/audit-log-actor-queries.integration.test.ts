import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { seenQueries } from "@/test/integration/query-scopes";
import {
  findAuditLogActorQuery,
  searchAuditLogActorsQuery,
} from "../audit-log-actor-queries";

const UNKNOWN_ID = "01a27925-0900-7000-8000-0000000000ff";

interface World {
  olga: { id: string };
  piotr: { id: string };
  mia: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

async function signInAs(
  user: { id: string },
  organization: { id: string },
): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role: "user" },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

async function createActor(
  name: string,
  organizations: { id: string }[],
  id?: string,
): Promise<{ id: string }> {
  const { id: userId } = await prisma.user.create({
    data: {
      ...(id ? { id } : {}),
      name,
      email: `${crypto.randomUUID()}@actors.example`,
      emailVerified: true,
    },
    select: { id: true },
  });
  for (const organization of organizations) {
    await seedEntry(organization, userId);
  }
  return { id: userId };
}

async function seedEntry(
  organization: { id: string },
  userId: string | null,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      organizationId: organization.id,
      userId,
      action: "member.invited",
      entityType: "member",
    },
  });
}

async function namesFor(search: string | undefined): Promise<string[]> {
  const { options } = await searchAuditLogActorsQuery(search);
  return options.map((option) => option.label);
}

function readsOfUsers(): string[] {
  return seenQueries
    .map(({ query }) => query)
    .filter((query) => query.startsWith("User."));
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  const olga = await createUser({ email: "olga@a.example" });
  const piotr = await createUser({ email: "piotr@b.example" });
  const mia = await createUser({ email: "mia@a.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: olga.id, role: "owner" },
      { userId: mia.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: piotr.id, role: "owner" }],
  });
  world = { olga, piotr, mia, orgA, orgB };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("searchAuditLogActorsQuery", () => {
  it("finds only the Ann of the active organization", async () => {
    const annOfA = await createActor("Ann", [world.orgA]);
    const annOfB = await createActor("Ann", [world.orgB]);

    await signInAs(world.olga, world.orgA);
    expect(await searchAuditLogActorsQuery("ann")).toEqual({
      options: [{ value: annOfA.id, label: "Ann" }],
      hasMore: false,
    });

    await signInAs(world.piotr, world.orgB);
    expect(await searchAuditLogActorsQuery("ann")).toEqual({
      options: [{ value: annOfB.id, label: "Ann" }],
      hasMore: false,
    });
  });

  it("lists a person with several entries once, in both organizations, and skips entries without a user", async () => {
    const ann = await createActor("Ann", [
      world.orgA,
      world.orgA,
      world.orgA,
      world.orgB,
    ]);
    await seedEntry(world.orgA, null);

    await signInAs(world.olga, world.orgA);
    expect(await searchAuditLogActorsQuery(undefined)).toEqual({
      options: [{ value: ann.id, label: "Ann" }],
      hasMore: false,
    });

    await signInAs(world.piotr, world.orgB);
    expect(await searchAuditLogActorsQuery(undefined)).toEqual({
      options: [{ value: ann.id, label: "Ann" }],
      hasMore: false,
    });
  });

  it("is an empty list when nobody has an entry", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await searchAuditLogActorsQuery(undefined)).toEqual({
      options: [],
      hasMore: false,
    });
  });

  it.each([
    ["%", ["100% Ann"]],
    ["_", ["a_b"]],
    ["ANN", ["100 Ann", "100% Ann", "Ann"]],
  ])(
    "takes %s as the text itself and ignores the size of letters",
    async (search, expected) => {
      for (const name of ["100% Ann", "100 Ann", "a_b", "axb", "Ann"]) {
        await createActor(name, [world.orgA]);
      }
      await signInAs(world.olga, world.orgA);

      expect((await namesFor(search)).toSorted()).toEqual(expected);
    },
  );

  it("shows the first 20 of 21 people by name and says that there are more", async () => {
    for (let number = 21; number >= 1; number -= 1) {
      await createActor(`Person ${String(number).padStart(2, "0")}`, [
        world.orgA,
      ]);
    }
    await signInAs(world.olga, world.orgA);

    const page = await searchAuditLogActorsQuery(undefined);

    expect(page.options.map((option) => option.label)).toEqual([
      "Person 01",
      "Person 02",
      "Person 03",
      "Person 04",
      "Person 05",
      "Person 06",
      "Person 07",
      "Person 08",
      "Person 09",
      "Person 10",
      "Person 11",
      "Person 12",
      "Person 13",
      "Person 14",
      "Person 15",
      "Person 16",
      "Person 17",
      "Person 18",
      "Person 19",
      "Person 20",
    ]);
    expect(page.hasMore).toBe(true);
  });

  it("shows all of 20 people and says that there are no more", async () => {
    for (let number = 20; number >= 1; number -= 1) {
      await createActor(`Person ${String(number).padStart(2, "0")}`, [
        world.orgA,
      ]);
    }
    await signInAs(world.olga, world.orgA);

    const page = await searchAuditLogActorsQuery(undefined);

    expect(page.options).toHaveLength(20);
    expect(page.options[19]?.label).toBe("Person 20");
    expect(page.hasMore).toBe(false);
  });

  it("shows people with one name in the order of their ids", async () => {
    await createActor(
      "Ann",
      [world.orgA],
      "01a27925-0900-7000-8000-000000000003",
    );
    await createActor(
      "Ann",
      [world.orgA],
      "01a27925-0900-7000-8000-000000000001",
    );
    await createActor(
      "Ann",
      [world.orgA],
      "01a27925-0900-7000-8000-000000000002",
    );
    await signInAs(world.olga, world.orgA);

    const { options } = await searchAuditLogActorsQuery("ann");

    expect(options.map((option) => option.value)).toEqual([
      "01a27925-0900-7000-8000-000000000001",
      "01a27925-0900-7000-8000-000000000002",
      "01a27925-0900-7000-8000-000000000003",
    ]);
  });
});

describe("findAuditLogActorQuery", () => {
  it("gives the name of a person with an entry in the active organization", async () => {
    const ann = await createActor("Ann", [world.orgA, world.orgB]);

    await signInAs(world.olga, world.orgA);
    expect(await findAuditLogActorQuery(ann.id)).toEqual({
      value: ann.id,
      label: "Ann",
    });

    await signInAs(world.piotr, world.orgB);
    expect(await findAuditLogActorQuery(ann.id)).toEqual({
      value: ann.id,
      label: "Ann",
    });
  });

  it("gives the same nothing for a person of B, an unknown id and a member without an entry", async () => {
    await createActor("Ann", [world.orgA]);
    const annOfB = await createActor("Ann", [world.orgB]);
    await signInAs(world.olga, world.orgA);

    expect(await findAuditLogActorQuery(annOfB.id)).toBeNull();
    expect(await findAuditLogActorQuery(UNKNOWN_ID)).toBeNull();
    expect(await findAuditLogActorQuery(world.mia.id)).toBeNull();
  });

  it("does not read the users without an id", async () => {
    await createActor("Ann", [world.orgA]);
    await signInAs(world.olga, world.orgA);
    seenQueries.length = 0;

    expect(await findAuditLogActorQuery(undefined)).toBeNull();
    expect(readsOfUsers()).toEqual([]);
  });
});

describe("the queries of the actors: who may call them", () => {
  it("a member of the organization gets the not found page and no names are read", async () => {
    const ann = await createActor("Ann", [world.orgA]);
    await signInAs(world.mia, world.orgA);
    seenQueries.length = 0;

    await expect(searchAuditLogActorsQuery("ann")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    await expect(findAuditLogActorQuery(ann.id)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(readsOfUsers()).toEqual([]);
  });

  it("nobody gets names without a session", async () => {
    const ann = await createActor("Ann", [world.orgA]);
    seenQueries.length = 0;

    await expect(searchAuditLogActorsQuery("ann")).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    await expect(findAuditLogActorQuery(ann.id)).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(readsOfUsers()).toEqual([]);
  });
});
