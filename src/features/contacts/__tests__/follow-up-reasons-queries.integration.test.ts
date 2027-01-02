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
import { getFollowUpChoicesQuery } from "../services/queries/get-follow-up-choices-query";
import { listFollowUpReasonsQuery } from "../services/queries/list-follow-up-reasons-query";
import {
  createWorld,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  type World,
} from "./contacts-fixture";
import { CLOSED, seedFollowUp, seedReason } from "./follow-ups-fixture";

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of reasons", () => {
  it("is by name without the size of letters, and only an open follow-up uses one", async () => {
    const zeta = await seedReason(world.orgA, "Zeta");
    const beta = await seedReason(world.orgA, "beta");
    const late = await seedReason(world.orgA, "Late");
    const alpine = await seedReason(world.orgA, "alpine");
    const companyId = await seedCompany(world.orgA, "Northwind");
    await seedFollowUp(world.orgA, "2027-03-10", { companyId, reasonId: beta });
    await seedFollowUp(world.orgA, "2027-03-11", { companyId, reasonId: beta });
    await seedFollowUp(world.orgA, "2027-03-10", {
      companyId,
      reasonId: late,
      ...CLOSED,
    });
    await seedFollowUp(world.orgA, "2027-03-10", {
      companyId: await seedCompany(world.orgA, "Old", { archivedAt: SAVED_AT }),
      reasonId: zeta,
    });

    expect(await listFollowUpReasonsQuery()).toStrictEqual([
      { id: alpine, name: "alpine", isUsed: false },
      { id: beta, name: "beta", isUsed: true },
      { id: late, name: "Late", isUsed: false },
      { id: zeta, name: "Zeta", isUsed: true },
    ]);
  });

  it("is by name also when there are many, added in another order", async () => {
    for (const name of [
      "Mike",
      "delta",
      "Zulu",
      "alpha",
      "Kilo",
      "bravo",
      "Yankee",
      "echo",
      "Charlie",
      "lima",
      "Oscar",
      "golf",
    ]) {
      await seedReason(world.orgA, name);
    }
    // WHY: with fresh statistics Postgres reads this small table without the unique index, which
    // would give the order of the names also to a query that does not ask for it.
    await withoutTenantScope(
      "test statistics",
      () => prisma.$executeRaw`ANALYZE contact_follow_up_reasons`,
    );

    expect((await listFollowUpReasonsQuery()).map(({ name }) => name)).toEqual([
      "alpha",
      "bravo",
      "Charlie",
      "delta",
      "echo",
      "golf",
      "Kilo",
      "lima",
      "Mike",
      "Oscar",
      "Yankee",
      "Zulu",
    ]);
  });

  it("is of one organization", async () => {
    const own = await seedReason(world.orgA, "No answer");
    const foreign = await seedReason(world.orgB, "No answer");
    await seedFollowUp(world.orgB, "2027-03-10", {
      companyId: await seedCompany(world.orgB, "Foreign"),
      reasonId: foreign,
    });

    expect(await listFollowUpReasonsQuery()).toStrictEqual([
      { id: own, name: "No answer", isUsed: false },
    ]);

    await signInAs(world.celina, world.orgB);

    expect(await listFollowUpReasonsQuery()).toStrictEqual([
      { id: foreign, name: "No answer", isUsed: true },
    ]);
  });
});

describe("the choices of the form of a follow-up", () => {
  it("are the person, the members and the reasons of the organization", async () => {
    const quoteSent = await seedReason(world.orgA, "Quote sent");
    const late = await seedReason(world.orgA, "late");
    await seedReason(world.orgB, "Foreign");

    expect(await getFollowUpChoicesQuery()).toStrictEqual({
      userId: world.marek.id,
      people: [
        { value: world.marek.id, label: "marek" },
        { value: world.olga.id, label: "olga" },
      ],
      reasons: [
        { value: late, label: "late" },
        { value: quoteSent, label: "Quote sent" },
      ],
    });
  });

  it("have no reasons in a new organization", async () => {
    expect(await listFollowUpReasonsQuery()).toEqual([]);
    expect(await getFollowUpChoicesQuery()).toMatchObject({ reasons: [] });
  });
});

it("a visitor without a session is sent to the sign-in page", async () => {
  signOut();

  for (const query of [listFollowUpReasonsQuery, getFollowUpChoicesQuery]) {
    await expect(query()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  }
});
