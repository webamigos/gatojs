import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import {
  KEY,
  ORG_A,
  ORG_B,
  OTHER_KEY,
  UNKNOWN_KEY,
} from "../../../__tests__/inquiries-data";
import {
  createWorld,
  SAVED_AT,
  seedForm,
  signInAs,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  joinOrganization,
  leaveOrganization,
} from "../../../__tests__/inquiry-work-fixture";
import { listFormOptionsQuery } from "../list-form-options-query";
import { listMembersQuery } from "../list-members-query";

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, ORG_A);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the people to choose from", () => {
  it("are the members of this organization by name", async () => {
    expect(await listMembersQuery()).toEqual([
      { value: world.marek.id, label: "marek" },
      { value: world.olga.id, label: "olga" },
      { value: world.paula.id, label: "paula" },
    ]);

    await leaveOrganization(world.olga, ORG_A);

    expect(await listMembersQuery()).toEqual([
      { value: world.marek.id, label: "marek" },
      { value: world.paula.id, label: "paula" },
    ]);
  });

  it("stand by the name, and two with one name by the id", async () => {
    const ZOE = "0190a000-0000-7000-8000-000000000001";
    const FIRST_ADAM = "0190a000-0000-7000-8000-000000000002";
    const SECOND_ADAM = "0190a000-0000-7000-8000-000000000003";
    for (const [id, name] of [
      [SECOND_ADAM, "adam"],
      [ZOE, "zoe"],
      [FIRST_ADAM, "adam"],
    ] as const) {
      await prisma.user.create({
        data: { id, name, email: `${id}@example.com` },
      });
      await joinOrganization({ id, role: "user" }, ORG_A);
    }

    expect(await listMembersQuery()).toEqual([
      { value: FIRST_ADAM, label: "adam" },
      { value: SECOND_ADAM, label: "adam" },
      { value: world.marek.id, label: "marek" },
      { value: world.olga.id, label: "olga" },
      { value: world.paula.id, label: "paula" },
      { value: ZOE, label: "zoe" },
    ]);
  });

  it("are others in another organization", async () => {
    await signInAs(world.celina, ORG_B);

    expect(await listMembersQuery()).toEqual([
      { value: world.celina.id, label: "celina" },
    ]);
  });
});

describe("the forms to choose from", () => {
  it("are the open and the closed ones of this organization", async () => {
    const open = await seedForm(ORG_A);
    const closed = await seedForm(ORG_A, {
      key: OTHER_KEY,
      title: "Courses",
      closedAt: SAVED_AT,
    });
    const foreign = await seedForm(ORG_B, {
      key: UNKNOWN_KEY,
      title: "Of Beta",
    });

    const options = await listFormOptionsQuery();

    expect(options).toHaveLength(2);
    expect(options).toEqual(
      expect.arrayContaining([
        { value: open, label: "Ask us" },
        { value: closed, label: "Courses" },
      ]),
    );

    await signInAs(world.celina, ORG_B);
    expect(await listFormOptionsQuery()).toEqual([
      { value: foreign, label: "Of Beta" },
    ]);
  });

  it("stand by the title, and two with one title by the id", async () => {
    const FIRST = "0190a000-0000-7000-8000-000000000001";
    const SECOND = "0190a000-0000-7000-8000-000000000002";
    const THIRD = "0190a000-0000-7000-8000-000000000003";
    const FOURTH = "0190a000-0000-7000-8000-000000000004";
    for (const [id, key, title] of [
      [FIRST, KEY, "Workshops"],
      [THIRD, OTHER_KEY, "Courses"],
      [SECOND, UNKNOWN_KEY, "Courses"],
      [FOURTH, "k7Rz-Qw_AAAAAAAAAAAAAw", "Ask us"],
    ] as const) {
      await seedForm(ORG_A, { id, key, title });
    }

    expect(await listFormOptionsQuery()).toEqual([
      { value: FOURTH, label: "Ask us" },
      { value: SECOND, label: "Courses" },
      { value: THIRD, label: "Courses" },
      { value: FIRST, label: "Workshops" },
    ]);
  });
});
