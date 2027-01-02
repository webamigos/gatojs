import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
      keeper: {
        base: "member",
        label: { en: "Keeper", pl: "Opiekun" },
        permissions: ["contacts.manage"],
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
import { countFollowUpsQuery } from "../services/queries/count-follow-ups-query";
import { listFollowUpsQuery } from "../services/queries/list-follow-ups-query";
import {
  createWorld,
  giveRole,
  NOW,
  PAGE_NOT_FOUND,
  seedCompany,
  signInAs,
  type World,
} from "./contacts-fixture";
import { seedFollowUp } from "./follow-ups-fixture";

let world: World;
let id: string;

const INPUTS = [
  {},
  undefined,
  { assignee: "everyone" },
  { assignee: "somebody", page: "-1" },
];

async function expectNoPage(): Promise<void> {
  for (const input of INPUTS) {
    await expect(listFollowUpsQuery(input)).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
    await expect(countFollowUpsQuery(input)).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  id = await seedFollowUp(world.orgA, "2027-03-10", {
    companyId: await seedCompany(world.orgA, "Own", {
      ownerId: world.marek.id,
    }),
    assigneeId: world.marek.id,
  });
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of follow-ups and its numbers", () => {
  it("are not for a member without any right to contacts, also the own ones", async () => {
    await expectNoPage();
  });

  it("are not for a role that may only manage the reasons", async () => {
    await giveRole(world.marek, world.orgA, "keeper");

    await expectNoPage();
  });

  it("are for a role that may only see contacts", async () => {
    await giveRole(world.marek, world.orgA, "reader");

    expect(await listFollowUpsQuery({})).toMatchObject({
      items: [{ id }],
      totalItems: 1,
    });
    expect(await countFollowUpsQuery({})).toStrictEqual({
      states: { overdue: 0, today: 0, later: 1 },
      reasons: [],
      withoutReason: 1,
    });
  });

  it("are for support in service mode, with mine as the ones of support", async () => {
    await signInAs(world.support, world.orgA);

    expect(await listFollowUpsQuery({})).toMatchObject({ totalItems: 0 });
    expect(await listFollowUpsQuery({ assignee: "everyone" })).toMatchObject({
      items: [{ id }],
    });
    expect(await countFollowUpsQuery({ assignee: "everyone" })).toMatchObject({
      states: { overdue: 0, today: 0, later: 1 },
    });
  });
});
