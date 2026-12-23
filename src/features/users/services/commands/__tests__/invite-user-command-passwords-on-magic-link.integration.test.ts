import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentHeaders, settings } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
  settings: { auth: { magicLink: true } },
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

let world: { adminId: string; orgA: string };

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
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  world = { adminId: admin.id, orgA: orgA.id };
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("users.invite with magic link on and passwords left on", () => {
  it("still mails users.welcome with a set-password link", async () => {
    await signInAs(world.adminId);

    const result = await inviteUserCommand(OLA);

    expect(result.success).toBe(true);
    expect(
      mailCapture.sent.map(({ to, templateId }) => ({ to, templateId })),
    ).toEqual([{ to: "ola@example.com", templateId: "users.welcome" }]);
    expect(mailCapture.sent[0]?.text).toMatch(
      /http:\/\/localhost:3000\/api\/auth\/reset-password\/[A-Za-z0-9]{24}\?callbackURL=%2Fset-password/,
    );
    expect(await resetRows()).toBe(1);
  });
});
