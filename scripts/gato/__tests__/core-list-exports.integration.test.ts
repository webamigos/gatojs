import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: { value: null as unknown },
}));

vi.mock("@/gato.config", () => ({
  default: {
    app: { name: "Gato app" },
    security: { requestTenantGuard: "error" },
    modules: {
      jobs: { enabled: false },
      webhooks: { enabled: false },
    },
    organizationRoles: {
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowy" },
        permissions: ["organizations.export-members", "audit-logs.export"],
      },
    },
  },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { loadMessages } = await import("@/i18n/load-messages");
  return {
    getLocale: async () => "en",
    getTranslations: async ({
      locale,
      namespace,
    }: {
      locale: "en" | "pl";
      namespace?: string;
    }) =>
      createTranslator({
        locale,
        messages: (await loadMessages(locale)) as Record<string, never>,
        namespace: namespace as never,
        onError: (error) => {
          throw error;
        },
      }),
  };
});
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => currentSession.value } },
}));

import { GET } from "@/app/api/list-exports/[key]/route";
import { ListExportButton } from "@/features/list-export/components/list-export-button";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const KEYS = ["audit-logs.entries", "organizations.members"];

let alexId: string;
let orgA: string;
let orgB: string;

async function signIn(role: string): Promise<void> {
  await prisma.member.updateMany({
    where: { organizationId: orgA, userId: alexId },
    data: { role },
  });
  const { id } = await createSession({
    userId: alexId,
    activeOrganizationId: orgA,
  });
  currentSession.value = {
    user: { id: alexId, role: "user", banned: false, banExpires: null },
    session: { id, activeOrganizationId: orgA },
  };
}

function download(key: string, search: string): Promise<Response> {
  return GET(
    new Request(`http://localhost/api/list-exports/${key}?${search}`),
    { params: Promise.resolve({ key }) },
  );
}

async function linesOf(response: Response): Promise<string[]> {
  expect(response.status).toBe(200);
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.toString("utf8").split("\r\n");
}

beforeEach(async () => {
  await resetDatabase();
  alexId = (await createUser({ email: "alex@a.example" })).id;
  await prisma.user.update({ where: { id: alexId }, data: { name: "Alex" } });
  const bob = await createUser({ email: "bob@b.example" });
  orgA = (
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: alexId, role: "owner" }],
    })
  ).id;
  orgB = (
    await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [{ userId: bob.id, role: "owner" }],
    })
  ).id;
  await prisma.organization.update({
    where: { id: orgA },
    data: { timezone: "Europe/Warsaw" },
  });
  await prisma.member.updateMany({
    where: { organizationId: orgA },
    data: { createdAt: new Date("2026-01-01T23:30:00.000Z") },
  });
  await prisma.auditLog.createMany({
    data: [
      {
        organizationId: orgA,
        userId: alexId,
        action: "member.invited",
        entityType: "invitation",
        entityId: "inv-a",
        createdAt: new Date("2026-01-31T13:05:09.000Z"),
      },
      {
        organizationId: orgB,
        userId: bob.id,
        action: "member.invited",
        entityType: "invitation",
        entityId: "inv-b",
        createdAt: new Date("2026-01-31T14:05:09.000Z"),
      },
    ],
  });
  await signIn("owner");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the audit log as a CSV", () => {
  it.each([
    [
      "en",
      "\uFEFFDate,Action,Entity,Entity ID,Actor,Email of the actor,Acting for them,Channel,Service mode",
      "2026-01-31 14:05,Member invited,invitation,inv-a,Alex,alex@a.example,,,No",
    ],
    [
      "pl",
      "\uFEFFData;Akcja;Obiekt;ID obiektu;Kto;E-mail osoby;Działa za tę osobę;Kanał;Tryb serwisowy",
      "2026-01-31 14:05;Zaproszenie członka;invitation;inv-a;Alex;alex@a.example;;;Nie",
    ],
  ])(
    "has the texts of %s and only the own entries",
    async (locale, ...lines) => {
      const response = await download(
        "audit-logs.entries",
        `format=csv&locale=${locale}`,
      );

      expect(await linesOf(response)).toEqual([...lines, ""]);
    },
  );

  it("names an action of another module", async () => {
    await linesOf(await download(KEYS[1], "format=csv&locale=en"));

    const lines = await linesOf(
      await download(
        "audit-logs.entries",
        "format=csv&locale=en&action=list-export.downloaded",
      ),
    );

    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2},List exported to a file,list-export,organizations\.members,Alex,alex@a\.example,,,No$/,
    );
  });
});

describe("the members as a CSV", () => {
  it.each([
    [
      "en",
      "\uFEFFName,Email,Role,Status,Joined",
      "Alex,alex@a.example,Owner,Active,2026-01-02 00:30",
    ],
    [
      "pl",
      "\uFEFFImię i nazwisko;E-mail;Rola;Status;Dołączono",
      "Alex;alex@a.example;Właściciel;Aktywny;2026-01-02 00:30",
    ],
  ])("have the texts of %s", async (locale, ...lines) => {
    const response = await download(
      "organizations.members",
      `format=csv&locale=${locale}`,
    );

    expect(await linesOf(response)).toEqual([...lines, ""]);
  });
});

describe("who may export the lists of GatoJS", () => {
  it.each(KEYS)("an owner and an admin may export %s", async (key) => {
    for (const role of ["owner", "admin"]) {
      await signIn(role);

      expect((await download(key, "format=csv&locale=en")).status).toBe(200);
      expect(await ListExportButton({ exportKey: key })).toMatchObject({
        props: { exportKey: key, formats: ["xlsx", "csv"] },
      });
    }
  });

  it.each(KEYS)("a member gets no button and 404 for %s", async (key) => {
    await signIn("member");

    expect(await ListExportButton({ exportKey: key })).toBeNull();
    const response = await download(key, "format=csv&locale=en");
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  it("a custom role with both permissions gets the members, but not the audit log that it cannot open", async () => {
    await signIn("accountant");

    const lines = await linesOf(
      await download("organizations.members", "format=csv&locale=en"),
    );

    expect(lines[1]).toBe(
      "Alex,alex@a.example,Accountant,Active,2026-01-02 00:30",
    );
    expect(
      (await download("audit-logs.entries", "format=csv&locale=en")).status,
    ).toBe(404);
  });
});
