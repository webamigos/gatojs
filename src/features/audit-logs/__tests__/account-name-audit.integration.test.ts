import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { registry, requestState } = vi.hoisted(() => ({
  registry: {
    auditSinks: [] as unknown[],
    moduleSubscribers: [] as unknown[],
  },
  requestState: { headers: new Headers() },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
  cookies: vi.fn(async () => ({
    get: () => undefined,
    set: () => undefined,
    delete: () => undefined,
  })),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: registry.auditSinks,
  moduleCommandHooks: [
    {
      module: "fixture",
      command: "account.update-name",
      hook: {
        id: "fixture.reserved-names",
        scope: "self",
        before: async (input: { name?: unknown }) => {
          if (input.name === "admin") {
            const { codedError } =
              await import("@/shared/lib/commands/command-errors");
            throw codedError("fixture.name-reserved");
          }
        },
      },
    },
  ],
  moduleEvents: [],
  moduleSubscribers: registry.moduleSubscribers,
}));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  return {
    modules: [
      ...original.modules,
      { key: "fixture", nav: [], routePrefixes: [] },
    ],
  };
});

import { updateAccountNameCommand } from "@/features/account/services/commands/update-account-name-command";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { auditSink } from "../audit-sink";
import { subscribers } from "../subscribers";

let ann: { id: string };
let superadmin: { id: string };
let organization: { id: string };

async function signIn(impersonatedBy: string | null = null): Promise<string> {
  const { id } = await createSession({
    userId: ann.id,
    activeOrganizationId: organization.id,
  });
  const { token } = await prisma.session.update({
    where: { id },
    data: { impersonatedBy },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  const cookie = signed.split(";")[0] ?? "";
  requestState.headers = new Headers({ cookie });
  return cookie;
}

function accountRows() {
  return prisma.accountAuditLog.findMany({
    omit: { id: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
}

function organizationRowCount(): Promise<number> {
  return withoutTenantScope("test assertion", () => prisma.auditLog.count());
}

async function expectNoAuditRow(): Promise<void> {
  expect(await accountRows()).toEqual([]);
  expect(await organizationRowCount()).toBe(0);
}

beforeAll(() => {
  registry.auditSinks.push(auditSink);
  registry.moduleSubscribers.push({ module: "audit-logs", value: subscribers });
});

beforeEach(async () => {
  await resetDatabase();
  requestState.headers = new Headers();
  superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  ann = await createUser({ email: "ann@a.example" });
  await prisma.user.update({ where: { id: ann.id }, data: { name: "Ann" } });
  organization = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: ann.id, role: "member" }],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("account audit rows of updateAccountNameCommand", () => {
  it("a rename writes one account row that never carries the name, and no organization row", async () => {
    await signIn();

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual({ success: true, data: { name: "Anna" } });
    const rows = await accountRows();
    expect(rows).toEqual([
      {
        subjectUserId: ann.id,
        actorUserId: ann.id,
        impersonatedBy: null,
        action: "account.profile_updated",
        oldData: null,
        newData: { fields: ["name"] },
        channel: "WEB",
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("Anna");
    expect(await organizationRowCount()).toBe(0);
  });

  it("a rename while impersonating records the administrator, and writes no organization row", async () => {
    await signIn(superadmin.id);

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual({ success: true, data: { name: "Anna" } });
    expect(await accountRows()).toEqual([
      {
        subjectUserId: ann.id,
        actorUserId: ann.id,
        impersonatedBy: superadmin.id,
        action: "account.profile_updated",
        oldData: null,
        newData: { fields: ["name"] },
        channel: "WEB",
      },
    ]);
    expect(await organizationRowCount()).toBe(0);
  });

  it("the same change sent twice writes one account row", async () => {
    await signIn();

    await updateAccountNameCommand({ name: "Anna" });
    const second = await updateAccountNameCommand({ name: "Anna" });

    expect(second).toEqual({ success: true, data: { name: "Anna" } });
    expect(await accountRows()).toHaveLength(1);
  });

  it.each(["Ann", "  Ann  "])(
    "submitting the current name as %j writes no row",
    async (name) => {
      await signIn();

      const result = await updateAccountNameCommand({ name });

      expect(result).toEqual({ success: true, data: { name: "Ann" } });
      await expectNoAuditRow();
    },
  );

  it.each([
    ["an empty name", "", "account.name-invalid"],
    [
      "a 101-character name",
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "account.name-invalid",
    ],
    [
      "a name better-auth's profile rules refuse",
      "An\u0000na",
      "account.name-invalid",
    ],
    ["a name a module's hook refuses", "admin", "fixture.name-reserved"],
  ])("%s writes no row", async (_label, name, code) => {
    await signIn();

    const result = await updateAccountNameCommand({ name });

    expect(result).toMatchObject({ success: false, code });
    await expectNoAuditRow();
  });

  it("no session writes no row", async () => {
    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toMatchObject({
      success: false,
      code: "core.session-expired",
    });
    await expectNoAuditRow();
  });

  it("a revoked session with a warm cookie cache writes no row", async () => {
    const tokenCookie = await signIn();
    const warm = await auth.handler(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { cookie: tokenCookie },
      }),
    );
    const dataCookie = warm.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0] ?? "")
      .find((entry) => entry.startsWith("better-auth.session_data="));
    expect(dataCookie).toBeDefined();
    await prisma.session.deleteMany({ where: { userId: ann.id } });
    requestState.headers = new Headers({
      cookie: `${tokenCookie}; ${dataCookie}`,
    });

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toMatchObject({
      success: false,
      code: "core.session-expired",
    });
    await expectNoAuditRow();
  });

  it("a failed save writes no row", async () => {
    await signIn();
    const failing = vi
      .spyOn(auth.api, "updateUser")
      .mockRejectedValue(new Error("db down"));

    const result = await updateAccountNameCommand({ name: "Anna" });
    failing.mockRestore();

    expect(result).toMatchObject({
      success: false,
      code: "account.name-save-failed",
    });
    await expectNoAuditRow();
  });
});
