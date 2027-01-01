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

import { prisma } from "@/shared/lib/prisma";
import { deleteGroupCommand } from "../services/commands/delete-group-command";
import { saveGroupCommand } from "../services/commands/save-group-command";
import { listGroupOptionsQuery } from "../services/queries/list-group-options-query";
import { listGroupsQuery } from "../services/queries/list-groups-query";
import {
  allowWrites,
  audits,
  createWorld,
  DENIED,
  forgetTraces,
  giveRole,
  GROUP_NOT_FOUND,
  INVALID_INPUT,
  NOW,
  received,
  recordTraces,
  REDIRECT_TO_SIGN_IN,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedCompany,
  signInAs,
  signOut,
  storedCompany,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  contactsTables,
  runWhileUncommitted,
  seedGroup,
  storedGroups,
} from "./people-fixture";

const NAME_TAKEN = {
  success: false,
  code: "contacts.group-name-taken",
  error: expect.any(String),
};
const IN_USE = {
  success: false,
  code: "contacts.group-in-use",
  error: expect.any(String),
};

let world: World;
let wholesale: string;
let foreign: string;

async function expectRefused(
  call: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await contactsTables();

  expect(await call()).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  wholesale = await seedGroup(world.orgA, "Wholesale");
  foreign = await seedGroup(world.orgB, "Foreign");
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saving a group", () => {
  it("adds one with a cleaned name in the active organization", async () => {
    expect(
      await saveGroupCommand({
        name: " Retail Łódź ",
        organizationId: world.orgB,
      }),
    ).toEqual({ success: true, data: { id: expect.any(String) } });

    expect(await storedGroups(world.orgA)).toEqual([
      "Retail Łódź",
      "Wholesale",
    ]);
    expect(await storedGroups(world.orgB)).toEqual(["Foreign"]);
  });

  it("renames one and keeps the others", async () => {
    await seedGroup(world.orgA, "Partners");

    expect(await saveGroupCommand({ id: wholesale, name: "Retail" })).toEqual({
      success: true,
      data: { id: wholesale },
    });

    expect(await storedGroups(world.orgA)).toEqual(["Partners", "Retail"]);
    expect(await saveGroupCommand({ name: "wholesale" })).toMatchObject({
      success: true,
    });
    expect(await saveGroupCommand({ name: "RETAIL" })).toEqual(NAME_TAKEN);
  });

  it("sends an event with only the id and writes one entry of the log", async () => {
    const { data } = await saveGroupCommand({ name: "Retail" });
    await saveGroupCommand({ id: wholesale, name: "Partners" });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.group-saved",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { groupId: data?.id },
      }),
      expect.objectContaining({
        name: "contacts.group-saved",
        payload: { groupId: wholesale },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.group-saved",
        entityType: "contacts.group",
        entityId: data?.id,
      }),
      expect.objectContaining({ entityId: wholesale }),
    ]);
    expect(JSON.stringify([received, audits])).not.toMatch(/retail|partners/i);
  });

  it.each(["Wholesale", "wholesale", " WHOLESALE "])(
    "is refused for the taken name %j",
    async (name) => {
      const other = await seedGroup(world.orgA, "Retail");

      await expectRefused(() => saveGroupCommand({ name }), NAME_TAKEN);
      await expectRefused(
        () => saveGroupCommand({ id: other, name }),
        NAME_TAKEN,
      );
    },
  );

  it("compares also letters outside of English", async () => {
    await saveGroupCommand({ name: "Łódź" });

    expect(await saveGroupCommand({ name: "łÓDŹ" })).toEqual(NAME_TAKEN);
  });

  it("lets a group change the size of its own letters", async () => {
    expect(
      await saveGroupCommand({ id: wholesale, name: "WHOLESALE" }),
    ).toEqual({ success: true, data: { id: wholesale } });
    expect(await storedGroups(world.orgA)).toEqual(["WHOLESALE"]);
  });

  it("does not see the names of another organization", async () => {
    expect(await saveGroupCommand({ name: "Foreign" })).toMatchObject({
      success: true,
    });
  });

  it("twice at the same moment saves one", async () => {
    const results = await Promise.all([
      saveGroupCommand({ name: "Retail" }),
      saveGroupCommand({ name: "retail" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([NAME_TAKEN]);
    expect(await storedGroups(world.orgA)).toHaveLength(2);
    expect(received).toHaveLength(1);
  });

  it("does not find a foreign or an unknown group", async () => {
    for (const id of [foreign, UNKNOWN_ID]) {
      await expectRefused(
        () => saveGroupCommand({ id, name: "Retail" }),
        GROUP_NOT_FOUND,
      );
    }
  });

  it.each([
    [undefined],
    [{}],
    [{ name: "  " }],
    [{ name: "x".repeat(81) }],
    [{ name: "a\u0000b" }],
    [{ id: "wholesale", name: "Retail" }],
  ])("is refused with the input %j", async (input) => {
    await expectRefused(() => saveGroupCommand(input), INVALID_INPUT);
  });

  it("is refused by the database", async () => {
    await refuseWrites("contact_company_groups");

    await expectRefused(
      () => saveGroupCommand({ name: "Retail" }),
      SAVE_FAILED,
    );
    await expectRefused(
      () => saveGroupCommand({ id: wholesale, name: "Retail" }),
      SAVE_FAILED,
    );
  });
});

describe("deleting a group", () => {
  it("removes only this group and sends its id", async () => {
    await seedGroup(world.orgA, "Retail");

    expect(await deleteGroupCommand({ id: wholesale })).toEqual({
      success: true,
    });

    expect(await storedGroups(world.orgA)).toEqual(["Retail"]);
    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.group-deleted",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { groupId: wholesale },
      }),
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        action: "contacts.group-deleted",
        entityType: "contacts.group",
        entityId: wholesale,
      }),
    ]);
  });

  it.each([null, SAVED_AT])(
    "is refused while a company archived at %j has it",
    async (archivedAt) => {
      await seedCompany(world.orgA, "Northwind", {
        groupId: wholesale,
        archivedAt,
      });

      await expectRefused(() => deleteGroupCommand({ id: wholesale }), IN_USE);
    },
  );

  it("is refused while a company is getting it", async () => {
    const company = await seedCompany(world.orgA, "Northwind");

    expect(
      await runWhileUncommitted(
        async (tx) => {
          await tx.company.updateMany({
            where: { id: company },
            data: { groupId: wholesale },
          });
        },
        () => deleteGroupCommand({ id: wholesale }),
      ),
    ).toEqual(IN_USE);
    expect(await storedCompany(company)).toMatchObject({ groupId: wholesale });
    expect(received).toEqual([]);
  });

  it("twice at the same moment works once", async () => {
    const results = await Promise.all([
      deleteGroupCommand({ id: wholesale }),
      deleteGroupCommand({ id: wholesale }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      GROUP_NOT_FOUND,
    ]);
    expect(received).toHaveLength(1);
  });

  it("does not find a foreign or an unknown group", async () => {
    for (const id of [foreign, UNKNOWN_ID]) {
      await expectRefused(() => deleteGroupCommand({ id }), GROUP_NOT_FOUND);
    }
  });

  it.each([[undefined], [{}], [{ id: "wholesale" }]])(
    "is refused with the input %j",
    async (input) => {
      await expectRefused(() => deleteGroupCommand(input), INVALID_INPUT);
    },
  );
});

describe("the right to change groups", () => {
  it("is not given to a member, and an admin has it", async () => {
    await signInAs(world.marek, world.orgA);

    await expectRefused(() => saveGroupCommand({ name: "Retail" }), DENIED);
    await expectRefused(() => deleteGroupCommand({ id: wholesale }), DENIED);

    await giveRole(world.marek, world.orgA, "admin");

    expect(await saveGroupCommand({ name: "Retail" })).toMatchObject({
      success: true,
    });
    expect(await deleteGroupCommand({ id: wholesale })).toEqual({
      success: true,
    });
  });
});

describe("the list of groups", () => {
  it("has the groups of the organization by name with their companies", async () => {
    const retail = await seedGroup(world.orgA, "Retail");
    await seedCompany(world.orgA, "Northwind", { groupId: wholesale });
    await seedCompany(world.orgA, "Old", {
      groupId: wholesale,
      archivedAt: SAVED_AT,
    });
    await seedCompany(world.orgA, "Contoso");
    await seedCompany(world.orgB, "Brave", { groupId: foreign });

    expect(await listGroupsQuery()).toStrictEqual([
      { id: retail, name: "Retail", companyCount: 0 },
      { id: wholesale, name: "Wholesale", companyCount: 2 },
    ]);
    expect(await listGroupOptionsQuery()).toStrictEqual([
      { value: retail, label: "Retail" },
      { value: wholesale, label: "Wholesale" },
    ]);

    await signInAs(world.celina, world.orgB);

    expect(await listGroupsQuery()).toStrictEqual([
      { id: foreign, name: "Foreign", companyCount: 1 },
    ]);
    expect(await listGroupOptionsQuery()).toStrictEqual([
      { value: foreign, label: "Foreign" },
    ]);
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expect(listGroupsQuery()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
    await expect(listGroupOptionsQuery()).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});
