import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { currentHeaders, settings } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
  settings: { auth: { password: { minLength: 128 } } },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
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
    locale: "pl",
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

afterAll(() => {
  mailCapture.restore();
});

import "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import { inviteUserCommand } from "../invite-user-command";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

beforeEach(async () => {
  currentHeaders.value = new Headers();
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  const session = await createSession({
    userId: admin.id,
    activeOrganizationId: org.id,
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
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("users.invite with auth.password.minLength 128", () => {
  it("creates the invited user without a PASSWORD_TOO_SHORT failure", async () => {
    const result = await inviteUserCommand({
      name: "Nowy Użytkownik",
      email: "nowy@a.example",
      role: "member",
    });

    expect(result.success).toBe(true);
    const created = await prisma.user.findUnique({
      where: { email: "nowy@a.example" },
      select: { name: true },
    });
    expect(created).toEqual({ name: "Nowy Użytkownik" });
  });

  it("stores a credential password hash for the invited user", async () => {
    await inviteUserCommand({
      name: "Nowy Użytkownik",
      email: "nowy@a.example",
      role: "member",
    });

    const accounts = await prisma.account.findMany({
      where: { user: { email: "nowy@a.example" }, providerId: "credential" },
      select: { password: true },
    });
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.password).toBeTruthy();
  });
});
