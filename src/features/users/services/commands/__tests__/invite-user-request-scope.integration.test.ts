import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentHeaders, signUp, delivered } = vi.hoisted(() => ({
  delivered: [] as { event: string; scope: string | undefined }[],
  currentHeaders: { value: new Headers() },
  signUp: { fails: false },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
function observedAs(id: string) {
  return {
    id,
    run: async ({ name }: { name: string }) => {
      const { currentRequestOrganization } =
        await import("@/shared/lib/tenant-scope/request-organization");
      delivered.push({ event: name, scope: currentRequestOrganization() });
    },
  };
}

vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  jobRuntimes: [],
  moduleJobs: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  auditSinks: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.invited": observedAs("probe.invited"),
        "organizations.member-added": observedAs("probe.member-added"),
      },
    },
  ],
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => currentHeaders.value),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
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
vi.mock("@/shared/lib/auth", async (importOriginal) => {
  const { auth } = await importOriginal<typeof import("@/shared/lib/auth")>();
  return {
    auth: {
      options: auth.options,
      $context: auth.$context,
      api: new Proxy(auth.api, {
        get: (api, key) =>
          key === "signUpEmail" && signUp.fails
            ? async () => {
                throw new Error("the sign-up failed");
              }
            : Reflect.get(api, key),
      }),
    },
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { inviteUserCommand } from "../invite-user-command";

const EMAIL = "new@example.com";
const INPUT = { name: "New User", email: EMAIL, role: "member" };

let orgA: { id: string };
let orgB: { id: string };
let invitationOfB: { id: string };

function inviteInA() {
  return runInRequestOrganization({ organizationId: orgA.id }, () =>
    inviteUserCommand(INPUT),
  );
}

function invitations() {
  return prisma.invitation.findMany({
    where: { email: EMAIL },
    orderBy: { organization: { name: "asc" } },
    select: { organizationId: true, status: true },
  });
}

beforeEach(async () => {
  signUp.fails = false;
  delivered.length = 0;
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const ownerB = await createUser({ email: "owner@b.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: ownerB.id, role: "owner" }],
  });
  invitationOfB = await createInvitation({
    organizationId: orgB.id,
    inviterId: ownerB.id,
    email: EMAIL,
    expiresAt: new Date("2999-01-01T00:00:00.000Z"),
  });
  const { id } = await createSession({
    userId: admin.id,
    activeOrganizationId: orgA.id,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("inviteUserCommand inside the request scope of A", () => {
  it("creates the account as a member of A and leaves the invitation of B pending", async () => {
    const result = await inviteInA();

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: EMAIL },
      select: {
        id: true,
        members: { select: { organizationId: true, role: true } },
      },
    });
    expect(result).toEqual({ success: true, data: { userId: user.id } });
    expect(user.members).toEqual([{ organizationId: orgA.id, role: "member" }]);
    expect(await invitations()).toEqual([
      { organizationId: orgA.id, status: "accepted" },
      { organizationId: orgB.id, status: "pending" },
    ]);
  });

  it("opens the scope of A itself and delivers its events in it", async () => {
    const result = await inviteUserCommand(INPUT);

    expect(result).toEqual({
      success: true,
      data: { userId: expect.any(String) },
    });
    expect(delivered).toEqual([
      { event: "users.invited", scope: orgA.id },
      { event: "organizations.member-added", scope: orgA.id },
    ]);
  });

  it("withdraws only its own invitation when the sign-up fails", async () => {
    signUp.fails = true;

    const result = await inviteInA();

    expect(result).toMatchObject({
      success: false,
      code: "users.invite-failed",
    });
    expect(
      await prisma.invitation.findMany({
        where: { email: EMAIL },
        select: { id: true, organizationId: true, status: true },
      }),
    ).toEqual([
      { id: invitationOfB.id, organizationId: orgB.id, status: "pending" },
    ]);
    expect(await prisma.user.count({ where: { email: EMAIL } })).toBe(0);
  });
});
