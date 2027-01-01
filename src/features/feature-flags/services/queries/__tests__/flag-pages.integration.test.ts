import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const { aiSummary, pdfExport } =
    await import("../../../__tests__/flags-fixture");
  return {
    ...(await importOriginal<typeof import("@/server-registry.generated")>()),
    moduleFlags: [{ module: "projects", value: [pdfExport, aiSummary] }],
  };
});
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: async () => {
    const { currentHeaders } =
      await import("../../commands/__tests__/flag-commands-world-fixture");
    return currentHeaders();
  },
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  as,
  seedAppValue,
  seedOrganizationValue,
  signIn,
} from "../../commands/__tests__/flag-commands-world-fixture";
import { savedFlagValues } from "../../saved-flag-values";
import { getFlagDetailsQuery } from "../flag-details-query";
import { getFlagsOverviewQuery } from "../flags-overview-query";

const AI_SUMMARY = "projects.ai-summary";
const PDF_EXPORT = "projects.pdf-export";
const OLD_EXPORT = "projects.old-export";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

type Admin = Awaited<ReturnType<typeof createUser>>;

let admin: Admin;
let adminHeaders: Headers;
let ownerHeaders: Headers;
let memberHeaders: Headers;
let superadminHeaders: Headers;
let alfa: string;
let beta: string;

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-15T12:00:00.000Z"),
  });
  await resetDatabase();
  await prisma.featureFlagValue.deleteMany();
  savedFlagValues().forget();

  admin = await createUser({ email: "admin@example.com", role: "admin" });
  const superadmin = await createUser({
    email: "service@example.com",
    role: "superadmin",
  });
  const owner = await createUser({ email: "owner@example.com" });
  const member = await createUser({ email: "member@example.com" });
  alfa = (
    await createOrganization({
      name: "Alfa",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [
        { userId: owner.id, role: "owner" },
        { userId: member.id, role: "member" },
        { userId: admin.id, role: "member" },
      ],
    })
  ).id;
  beta = await addOrganization("Beta");
  adminHeaders = await signIn(admin.id, alfa);
  superadminHeaders = await signIn(superadmin.id, alfa);
  ownerHeaders = await signIn(owner.id, alfa);
  memberHeaders = await signIn(member.id, alfa);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function addOrganization(name: string): Promise<string> {
  const { id } = await createOrganization({
    name,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  return id;
}

async function addNineteenOrganizations(): Promise<void> {
  await addOrganization("Org 19");
  await addOrganization("Org 18");
  await addOrganization("Org 17");
  await addOrganization("Org 16");
  await addOrganization("Org 15");
  await addOrganization("Org 14");
  await addOrganization("Org 13");
  await addOrganization("Org 12");
  await addOrganization("Org 11");
  await addOrganization("Org 10");
  await addOrganization("Org 09");
  await addOrganization("Org 08");
  await addOrganization("Org 07");
  await addOrganization("Org 06");
  await addOrganization("Org 05");
  await addOrganization("Org 04");
  await addOrganization("Org 03");
  await addOrganization("Org 02");
  await addOrganization("Org 01");
}

function setTimezone(organizationId: string, timezone: string) {
  return prisma.organization.update({
    where: { id: organizationId },
    data: { timezone },
    select: { id: true },
  });
}

const overview = (person = adminHeaders, locale: "en" | "pl" = "en") =>
  as(person, () => getFlagsOverviewQuery(locale));

const details = (input: Record<string, unknown> = {}, key = AI_SUMMARY) =>
  as(adminHeaders, () => getFlagDetailsQuery(key, input, "en"));

async function listOf(input: Record<string, unknown> = {}, key = AI_SUMMARY) {
  const found = await details(input, key);
  if (found === null) {
    throw new Error(`the flag ${key} is missing`);
  }
  return found.list;
}

async function namesOf(input: Record<string, unknown> = {}) {
  return (await listOf(input)).items.map(({ name }) => name);
}

const questions: [name: string, ask: () => Promise<unknown>][] = [
  ["the list of flags", () => getFlagsOverviewQuery("en")],
  ["the page of a flag", () => getFlagDetailsQuery(AI_SUMMARY, {}, "en")],
  [
    "the page of a flag that is not in the code",
    () => getFlagDetailsQuery(OLD_EXPORT, {}, "en"),
  ],
];

describe.each(questions)("access to %s", (_name, ask) => {
  it("is refused to an owner and to a member of an organization", async () => {
    await expect(as(ownerHeaders, ask)).rejects.toMatchObject(NOT_FOUND);
    await expect(as(memberHeaders, ask)).rejects.toMatchObject(NOT_FOUND);
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(as(new Headers(), ask)).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  });
});

describe("access of a global admin", () => {
  it("is given to an admin who is only a member of the organization", async () => {
    expect((await overview()).flags).toHaveLength(2);
    expect(await details()).toMatchObject({ key: AI_SUMMARY });
  });

  it("is given to a superadmin", async () => {
    expect((await overview(superadminHeaders)).flags).toHaveLength(2);
    expect(
      await as(superadminHeaders, () =>
        getFlagDetailsQuery(AI_SUMMARY, {}, "en"),
      ),
    ).toMatchObject({ key: AI_SUMMARY });
  });
});

describe("the list of flags", () => {
  it("has the flags in the order of their keys, with the own values of all organizations", async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedOrganizationValue(alfa, AI_SUMMARY, true);
    await seedOrganizationValue(beta, AI_SUMMARY, false);
    await seedOrganizationValue(beta, OLD_EXPORT, true);

    expect(await overview()).toEqual({
      flags: [
        {
          key: "projects.ai-summary",
          label: "AI summary",
          state: "on",
          default: false,
          organizations: 2,
          removeBy: "2027-06-30",
          isPastRemoval: false,
        },
        {
          key: "projects.pdf-export",
          label: "PDF export",
          state: "default",
          default: true,
          organizations: 0,
          removeBy: null,
          isPastRemoval: false,
        },
      ],
      leftovers: [{ key: "projects.old-export", organizations: 1 }],
    });
  });

  it("has the labels in the language of the page", async () => {
    const { flags } = await overview(adminHeaders, "pl");

    expect(flags.map(({ label }) => label)).toEqual([
      "Podsumowanie AI",
      "Eksport do PDF",
    ]);
  });

  it("says that a flag is off for everybody", async () => {
    await seedAppValue(PDF_EXPORT, "off-for-everybody", "the service is down");

    expect((await overview()).flags).toMatchObject([
      { key: AI_SUMMARY, state: "default" },
      { key: PDF_EXPORT, state: "off-for-everybody" },
    ]);
  });

  it("shows the default for a saved state that the code does not know", async () => {
    await seedAppValue(AI_SUMMARY, "maybe");

    expect((await overview()).flags[0]).toMatchObject({
      key: AI_SUMMARY,
      state: "default",
    });
  });

  it("has a leftover that is saved only for the app", async () => {
    await seedAppValue(OLD_EXPORT, "on");

    expect((await overview()).leftovers).toEqual([
      { key: "projects.old-export", organizations: 0 },
    ]);
  });

  it("has a leftover of both tables once", async () => {
    await seedAppValue(OLD_EXPORT, "on");
    await seedOrganizationValue(alfa, OLD_EXPORT, true);
    await seedOrganizationValue(beta, OLD_EXPORT, false);

    expect((await overview()).leftovers).toEqual([
      { key: "projects.old-export", organizations: 2 },
    ]);
  });

  it("has no leftovers when every saved key is in the code", async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedOrganizationValue(alfa, PDF_EXPORT, false);

    expect((await overview()).leftovers).toEqual([]);
  });
});

describe("the day of removal", () => {
  it("is compared with today in the time zone of the active organization", async () => {
    vi.setSystemTime(new Date("2027-06-30T22:30:00.000Z"));
    adminHeaders = await signIn(admin.id, alfa);

    await setTimezone(alfa, "UTC");
    expect((await overview()).flags[0]).toMatchObject({
      key: AI_SUMMARY,
      isPastRemoval: false,
    });
    expect(await details()).toMatchObject({ isPastRemoval: false });

    await setTimezone(alfa, "Europe/Warsaw");
    expect((await overview()).flags[0]).toMatchObject({
      key: AI_SUMMARY,
      isPastRemoval: true,
    });
    expect(await details()).toMatchObject({ isPastRemoval: true });
  });
});

describe("the page of a flag", () => {
  it("has the saved state, the reason, the time and the name of the author", async () => {
    await prisma.featureFlagValue.create({
      data: {
        key: AI_SUMMARY,
        state: "off-for-everybody",
        note: "costs too much",
        updatedById: admin.id,
        updatedAt: new Date("2027-01-10T08:00:00.000Z"),
      },
    });
    await seedOrganizationValue(beta, AI_SUMMARY, true);

    expect(await details()).toEqual({
      key: "projects.ai-summary",
      label: "AI summary",
      state: "off-for-everybody",
      default: false,
      organizations: 1,
      removeBy: "2027-06-30",
      isPastRemoval: false,
      note: "costs too much",
      permanent: null,
      updatedAt: new Date("2027-01-10T08:00:00.000Z"),
      updatedBy: "admin",
      list: {
        items: [
          { id: beta, name: "Beta", value: "on", note: null, isOn: false },
          { id: alfa, name: "Alfa", value: "default", note: null, isOn: false },
        ],
        totalItems: 2,
        totalPages: 1,
        currentPage: 1,
        pageSize: 20,
      },
    });
  });

  it("has no reason, time or author without a saved value", async () => {
    expect(await details({}, PDF_EXPORT)).toMatchObject({
      key: "projects.pdf-export",
      state: "default",
      default: true,
      organizations: 0,
      removeBy: null,
      note: null,
      permanent: "Emergency stop of the PDF service",
      updatedAt: null,
      updatedBy: null,
    });
  });

  it("has the label in the language of the page", async () => {
    expect(
      await as(adminHeaders, () => getFlagDetailsQuery(AI_SUMMARY, {}, "pl")),
    ).toMatchObject({ label: "Podsumowanie AI" });
  });

  it("counts only the own values of this flag", async () => {
    await seedOrganizationValue(alfa, AI_SUMMARY, true);
    await seedOrganizationValue(alfa, PDF_EXPORT, false);
    await seedOrganizationValue(beta, PDF_EXPORT, false);

    expect(await details()).toMatchObject({ organizations: 1 });
    expect(await details({}, PDF_EXPORT)).toMatchObject({ organizations: 2 });
  });

  it("does not exist for a key that is only saved", async () => {
    await seedAppValue(OLD_EXPORT, "on");
    await seedOrganizationValue(alfa, OLD_EXPORT, true);

    expect(await details({}, OLD_EXPORT)).toBeNull();
  });
});

describe("the organizations of a flag", () => {
  it("are on 2 pages when there are 21, and the one with an own value is the first", async () => {
    await addNineteenOrganizations();
    await seedOrganizationValue(beta, AI_SUMMARY, true);

    expect(await listOf()).toMatchObject({
      totalItems: 21,
      totalPages: 2,
      currentPage: 1,
      pageSize: 20,
    });
    expect(await namesOf()).toEqual([
      "Beta",
      "Alfa",
      "Org 01",
      "Org 02",
      "Org 03",
      "Org 04",
      "Org 05",
      "Org 06",
      "Org 07",
      "Org 08",
      "Org 09",
      "Org 10",
      "Org 11",
      "Org 12",
      "Org 13",
      "Org 14",
      "Org 15",
      "Org 16",
      "Org 17",
      "Org 18",
    ]);
    expect(await namesOf({ page: "2" })).toEqual(["Org 19"]);
  });

  it("stay 20 on a page whatever the address asks for", async () => {
    await addNineteenOrganizations();

    expect(await namesOf({ pageSize: "100" })).toHaveLength(20);
  });

  it.each(["0", "-1", "many", ["2"]])(
    "are on the first page for the page %j",
    async (page) => {
      expect(await listOf({ page })).toMatchObject({
        currentPage: 1,
        totalItems: 2,
      });
    },
  );

  it("are ordered by name in both parts", async () => {
    const zeta = await addOrganization("Zeta");
    await addOrganization("Gamma");
    await seedOrganizationValue(zeta, AI_SUMMARY, false);
    await seedOrganizationValue(beta, AI_SUMMARY, true);

    expect(await namesOf()).toEqual(["Beta", "Zeta", "Alfa", "Gamma"]);
  });

  it("with the same name are ordered by id in both parts", async () => {
    const addTwin = (id: string, slug: string) =>
      prisma.organization.create({
        data: { id, slug, name: "Twin" },
        select: { id: true },
      });
    await addTwin("0190a000-0000-7000-8000-000000000004", "twin-4");
    await addTwin("0190a000-0000-7000-8000-000000000003", "twin-3");
    await addTwin("0190a000-0000-7000-8000-000000000002", "twin-2");
    await addTwin("0190a000-0000-7000-8000-000000000001", "twin-1");
    await seedOrganizationValue(
      "0190a000-0000-7000-8000-000000000004",
      AI_SUMMARY,
      true,
    );
    await seedOrganizationValue(
      "0190a000-0000-7000-8000-000000000003",
      AI_SUMMARY,
      true,
    );

    const { items } = await listOf({ search: "twin" });

    expect(items.map(({ id }) => id)).toEqual([
      "0190a000-0000-7000-8000-000000000003",
      "0190a000-0000-7000-8000-000000000004",
      "0190a000-0000-7000-8000-000000000001",
      "0190a000-0000-7000-8000-000000000002",
    ]);
  });

  it("are found by a part of the name in any letter case", async () => {
    expect(await listOf({ search: "ALF" })).toMatchObject({
      items: [{ id: alfa, name: "Alfa" }],
      totalItems: 1,
      totalPages: 1,
    });
    expect(await namesOf({ search: "eT" })).toEqual(["Beta"]);
  });

  it("are searched also among those with an own value", async () => {
    await seedOrganizationValue(beta, AI_SUMMARY, true);

    expect(await namesOf({ search: "alf" })).toEqual(["Alfa"]);
    expect(await namesOf({ search: "bet" })).toEqual(["Beta"]);
  });

  it("are not found by a wildcard of the database", async () => {
    expect(await listOf({ search: "%" })).toMatchObject({
      items: [],
      totalItems: 0,
    });
  });

  it("have only the values of this flag", async () => {
    await seedOrganizationValue(beta, PDF_EXPORT, false);

    expect((await listOf()).items).toEqual([
      { id: alfa, name: "Alfa", value: "default", note: null, isOn: false },
      { id: beta, name: "Beta", value: "default", note: null, isOn: false },
    ]);
  });

  it("have the reason of their own value", async () => {
    await prisma.featureFlagOrganizationValue.create({
      data: {
        organizationId: beta,
        key: AI_SUMMARY,
        enabled: true,
        note: "asked for it",
      },
    });

    expect((await listOf()).items[0]).toEqual({
      id: beta,
      name: "Beta",
      value: "on",
      note: "asked for it",
      isOn: true,
    });
  });
});

describe("what a flag gives to an organization", () => {
  it("is off with the own value off, and on without an own value, when the app has it on", async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedOrganizationValue(beta, AI_SUMMARY, false);

    expect((await listOf()).items).toEqual([
      { id: beta, name: "Beta", value: "off", note: null, isOn: false },
      { id: alfa, name: "Alfa", value: "default", note: null, isOn: true },
    ]);
  });

  it("is off for all when the flag is off for everybody", async () => {
    await seedAppValue(PDF_EXPORT, "off-for-everybody", "the service is down");
    await seedOrganizationValue(beta, PDF_EXPORT, true);

    expect((await listOf({}, PDF_EXPORT)).items).toEqual([
      { id: beta, name: "Beta", value: "on", note: null, isOn: false },
      { id: alfa, name: "Alfa", value: "default", note: null, isOn: false },
    ]);
  });

  it("is the default of the flag when nothing is saved for the app", async () => {
    await seedOrganizationValue(beta, PDF_EXPORT, false);

    expect((await listOf({}, PDF_EXPORT)).items).toEqual([
      { id: beta, name: "Beta", value: "off", note: null, isOn: false },
      { id: alfa, name: "Alfa", value: "default", note: null, isOn: true },
    ]);
  });
});
