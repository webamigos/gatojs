import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { currentHeaders } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
}));

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: {},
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
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: vi.fn(async () => undefined),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

import { prisma } from "@/shared/lib/prisma";
import { inviteUserCommand } from "../invite-user-command";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const BLOCKED = {
  success: false,
  code: "core.impersonation-blocked",
  error:
    "This action is not available while you act as another user. Return to your own account first.",
};

const INPUT = {
  name: "New User",
  email: "new@a.example",
  role: "member",
};

let world: {
  admin: { id: string };
  superadmin: { id: string };
  orgA: { id: string };
};

async function signInAs(impersonatedBy: string | null): Promise<void> {
  const token = `token-invite-${impersonatedBy ?? "own"}`;
  await prisma.session.create({
    data: {
      userId: world.admin.id,
      token,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      activeOrganizationId: world.orgA.id,
      impersonatedBy,
    },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

beforeEach(async () => {
  currentHeaders.value = new Headers();
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  world = { admin, superadmin, orgA };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("users.invite while impersonating", () => {
  it("is blocked and creates no Invitation row and no user", async () => {
    await signInAs(world.superadmin.id);

    const result = await inviteUserCommand(INPUT);

    expect(result).toEqual(BLOCKED);
    expect(await prisma.invitation.count()).toBe(0);
    expect(
      await prisma.user.findUnique({ where: { email: "new@a.example" } }),
    ).toBeNull();
  });

  it("is blocked before the service mode confirmation and before input validation", async () => {
    await signInAs(world.superadmin.id);

    const result = await inviteUserCommand({ name: "", email: "nope" });

    expect(result).toEqual(BLOCKED);
    expect(await prisma.invitation.count()).toBe(0);
  });
});

describe("users.invite in a normal session", () => {
  it("still invites into the caller's organization", async () => {
    await signInAs(null);

    const result = await inviteUserCommand(INPUT);

    expect(result.success).toBe(true);
    const invitation = await prisma.invitation.findFirstOrThrow({
      where: { email: "new@a.example" },
      select: { organizationId: true },
    });
    expect(invitation.organizationId).toBe(world.orgA.id);
  });
});
