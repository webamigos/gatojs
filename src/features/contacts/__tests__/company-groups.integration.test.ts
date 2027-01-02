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

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { requireCompany, requireGroup } from "../api";
import { createCompanyCommand } from "../services/commands/create-company-command";
import { updateCompanyCommand } from "../services/commands/update-company-command";
import { getCompanyQuery } from "../services/queries/get-company-query";
import { listCompaniesQuery } from "../services/queries/list-companies-query";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  GROUP_NOT_FOUND,
  NOW,
  received,
  recordTraces,
  SAVED_AT,
  SAVED_VERSION,
  seedCompany,
  signInAs,
  storedCompany,
  storedNames,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  contactsTables,
  runWhileUncommitted,
  seedGroup,
} from "./people-fixture";

let world: World;
let wholesale: string;
let retail: string;
let foreign: string;
let northwind: string;

function update(groupId: string | null, id = northwind) {
  return updateCompanyCommand({ id, version: SAVED_VERSION, groupId });
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  wholesale = await seedGroup(world.orgA, "Wholesale");
  retail = await seedGroup(world.orgA, "Retail");
  foreign = await seedGroup(world.orgB, "Foreign");
  northwind = await seedCompany(world.orgA, "Northwind", {
    groupId: wholesale,
    city: "Gdynia",
  });
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the group of a company", () => {
  it("is saved with a new company", async () => {
    const { data } = await createCompanyCommand({
      name: "Contoso",
      groupId: retail,
    });

    expect(await storedCompany(data?.id ?? "")).toMatchObject({
      groupId: retail,
    });
  });

  it("is changed and cleared, and the event has only the name of the field", async () => {
    expect(await update(retail)).toEqual({ success: true });
    expect(await storedCompany(northwind)).toMatchObject({
      groupId: retail,
      city: "Gdynia",
    });
    expect(received.map(({ payload }) => payload)).toEqual([
      { companyId: northwind, changedFields: ["groupId"] },
    ]);

    expect(
      await updateCompanyCommand({
        id: northwind,
        version: "2027-03-01T10:00:00.000Z",
        groupId: null,
      }),
    ).toEqual({ success: true });
    expect(await storedCompany(northwind)).toMatchObject({ groupId: null });
  });

  it("stays when the form does not send it or sends the same one", async () => {
    expect(await update(wholesale)).toEqual({ success: true });
    expect(received).toEqual([]);

    await updateCompanyCommand({
      id: northwind,
      version: SAVED_VERSION,
      city: "Sopot",
    });

    expect(await storedCompany(northwind)).toMatchObject({
      groupId: wholesale,
      city: "Sopot",
    });
  });

  it.each<[string, () => string, string[]]>([
    ["the same group", () => wholesale, ["city"]],
    ["another group", () => retail, ["city", "groupId"]],
  ])(
    "sent with a new city and %s is in the event only when it changed",
    async (_name, groupId, changedFields) => {
      expect(
        await updateCompanyCommand({
          id: northwind,
          version: SAVED_VERSION,
          city: "Sopot",
          groupId: groupId(),
        }),
      ).toEqual({ success: true });

      expect(received.map(({ payload }) => payload)).toEqual([
        { companyId: northwind, changedFields },
      ]);
    },
  );

  it("cannot be a foreign or an unknown one", async () => {
    const before = await contactsTables();

    for (const groupId of [foreign, UNKNOWN_ID]) {
      expect(await createCompanyCommand({ name: "Contoso", groupId })).toEqual(
        GROUP_NOT_FOUND,
      );
      expect(await update(groupId)).toEqual(GROUP_NOT_FOUND);
    }

    expect(await contactsTables()).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "a new company",
      () => createCompanyCommand({ name: "Contoso", groupId: retail }),
    ],
    ["a changed company", () => update(retail)],
  ])("cannot be one deleted at the same moment: %s", async (_name, save) => {
    expect(
      await runWhileUncommitted(async (tx) => {
        await tx.companyGroup.deleteMany({ where: { id: retail } });
      }, save),
    ).toEqual(GROUP_NOT_FOUND);

    expect(await storedNames(world.orgA)).toEqual(["Northwind"]);
    expect(await storedCompany(northwind)).toMatchObject({
      groupId: wholesale,
    });
    expect(received).toEqual([]);
  });
});

describe("the group on the pages of companies", () => {
  it("is on the list and on the page of a company", async () => {
    await seedCompany(world.orgA, "Contoso");

    expect(await listCompaniesQuery({})).toMatchObject({
      items: [
        { name: "Contoso", groupName: null },
        { name: "Northwind", groupName: "Wholesale" },
      ],
    });
    expect(await getCompanyQuery(northwind)).toMatchObject({
      groupId: wholesale,
      group: { value: wholesale, label: "Wholesale" },
    });
  });

  it("filters the list, together with the other filters", async () => {
    await seedCompany(world.orgA, "Contoso", { groupId: retail });
    await seedCompany(world.orgA, "Old", {
      groupId: wholesale,
      archivedAt: SAVED_AT,
    });

    expect(await listCompaniesQuery({ groupId: wholesale })).toMatchObject({
      totalItems: 1,
      items: [{ id: northwind }],
    });
    expect(
      await listCompaniesQuery({ groupId: wholesale, archived: "true" }),
    ).toMatchObject({ totalItems: 1, items: [{ name: "Old" }] });
    expect(
      await listCompaniesQuery({ groupId: retail, search: "north" }),
    ).toMatchObject({ totalItems: 0, items: [] });
  });

  it("shows nothing for a foreign group and everything for a wrong one", async () => {
    await seedCompany(world.orgB, "Brave", { groupId: foreign });

    expect(await listCompaniesQuery({ groupId: foreign })).toMatchObject({
      totalItems: 0,
      items: [],
    });
    expect(await listCompaniesQuery({ groupId: "wholesale" })).toMatchObject({
      totalItems: 1,
    });
  });
});

describe("a group that another module points at", () => {
  async function required(id: string) {
    const context = await getOrgContext();
    return runInRequestOrganization(context, () =>
      prisma.$transaction((tx) => requireGroup(tx, context, id)),
    );
  }

  it("is given with its id and name", async () => {
    expect(await required(wholesale)).toStrictEqual({
      id: wholesale,
      name: "Wholesale",
    });
  });

  it("must be a known group of the organization", async () => {
    for (const id of [
      foreign,
      UNKNOWN_ID,
      "wholesale",
      "",
      undefined as unknown as string,
      { not: null } as unknown as string,
    ]) {
      await expect(required(id)).rejects.toMatchObject({
        name: "DomainError",
        code: "contacts.group-not-found",
      });
    }
  });

  it("is given with the company that has it", async () => {
    const context = await getOrgContext();

    expect(
      await runInRequestOrganization(context, () =>
        prisma.$transaction((tx) => requireCompany(tx, context, northwind)),
      ),
    ).toMatchObject({ id: northwind, groupId: wholesale });
  });
});
