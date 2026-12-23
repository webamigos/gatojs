import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentHeaders, settings } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
  settings: { auth: { magicLink: true, password: { enabled: false } } },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: settings,
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  auditSinks: [],
  moduleSubscribers: [],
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
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { inviteUserCommand } from "../invite-user-command";

const OLA = {
  name: "Ola",
  email: "ola@example.com",
  role: "member",
} as const;

let world: { adminId: string; superadminId: string; orgA: string };

async function signInAs(userId: string): Promise<void> {
  const session = await createSession({
    userId,
    activeOrganizationId: world.orgA,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function resetRows(): Promise<number> {
  return prisma.verification.count({
    where: { identifier: { startsWith: "reset-password:" } },
  });
}

beforeEach(async () => {
  currentHeaders.value = new Headers();
  mailCapture.clear();
  await resetDatabase();
  const admin = await createUser({ email: "admin@example.com", role: "admin" });
  const superadmin = await createUser({
    email: "root@example.com",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  world = { adminId: admin.id, superadminId: superadmin.id, orgA: orgA.id };
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

async function olaMemberships() {
  return prisma.member.findMany({
    where: { user: { email: "ola@example.com" } },
    select: { organizationId: true, role: true },
  });
}

describe("users.invite with passwords turned off", () => {
  it("creates the user and the membership in the admin's organization", async () => {
    await signInAs(world.adminId);

    const result = await inviteUserCommand(OLA);

    const created = await prisma.user.findUniqueOrThrow({
      where: { email: "ola@example.com" },
      select: { id: true, name: true },
    });
    expect(created.name).toBe("Ola");
    expect(result).toEqual({ success: true, data: { userId: created.id } });
    expect(await olaMemberships()).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
  });

  it("mails one welcome with a link to the sign-in page and stores no reset token", async () => {
    await signInAs(world.adminId);

    await inviteUserCommand(OLA);

    expect(
      mailCapture.sent.map(({ to, templateId, locale }) => ({
        to,
        templateId,
        locale,
      })),
    ).toEqual([
      {
        to: "ola@example.com",
        templateId: "users.welcome-sign-in",
        locale: "en",
      },
    ]);
    expect(mailCapture.sent[0]?.html).toContain(
      'href="http://localhost:3000/en/sign-in?email=ola%40example.com"',
    );
    expect(await resetRows()).toBe(0);
  });

  it("in service mode without a confirmation creates nobody and sends nothing", async () => {
    await signInAs(world.superadminId);

    const result = await inviteUserCommand(OLA);

    expect(result).toMatchObject({
      success: false,
      error: "Confirm the change in service mode",
    });
    expect(
      await prisma.user.count({ where: { email: "ola@example.com" } }),
    ).toBe(0);
    expect(mailCapture.sent).toEqual([]);
  });

  it("in service mode with the confirmation invites into the confirmed organization", async () => {
    await signInAs(world.superadminId);

    const result = await inviteUserCommand(OLA, {
      serviceModeConfirmed: true,
      organizationId: world.orgA,
    });

    expect(result.success).toBe(true);
    expect(await olaMemberships()).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(mailCapture.sent.map((entry) => entry.templateId)).toEqual([
      "users.welcome-sign-in",
    ]);
  });
});
