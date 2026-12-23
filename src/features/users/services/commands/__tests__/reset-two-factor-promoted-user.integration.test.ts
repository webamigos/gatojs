import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings, headerStore, domainEvents } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  headerStore: { current: new Headers() },
  domainEvents: [] as unknown[],
}));

vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { databaseMomentExtension } =
    await import("@/test/integration/database-moment");
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  return {
    ...original,
    prisma: original.prisma.$extends(databaseMomentExtension("app")),
  };
});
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
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.two-factor-reset": {
          id: "probe.two-factor-reset",
          run: (event: unknown) => {
            domainEvents.push(event);
          },
        },
      },
    },
  ],
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/request-locale-translations"))
      .requestLocaleIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { requestLocale } from "@/features/users/__tests__/request-locale-translations";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
  type DatabaseMoment,
} from "@/test/integration/database-moment";
import { twoFactorStateOf } from "@/test/integration/two-factor-rows";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import { resetTwoFactorCommand } from "../reset-two-factor-command";

const TARGET_READ: DatabaseMoment = {
  when: "after",
  matches: ({ model, operation }) =>
    model === "User" && operation === "findUnique",
};

let mails: MailCapture;
let annaId: string;

async function signInAs(role: "admin" | "superadmin"): Promise<void> {
  const actor = await createUser({ email: `${role}@a.example`, role });
  const { id: activeOrganizationId } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: actor.id, role: "owner" }],
  });
  const session = await createSession({
    userId: actor.id,
    activeOrganizationId,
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
  headerStore.current = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function resetWhileAnnaIsPromoted() {
  const promote = vi.fn(async () => {
    await prisma.user.update({
      where: { id: annaId },
      data: { role: "superadmin" },
    });
  });
  atDatabaseMoment(TARGET_READ, promote);
  const result = await resetTwoFactorCommand({ userId: annaId });
  expect(promote).toHaveBeenCalledTimes(1);
  return result;
}

beforeEach(async () => {
  clearDatabaseMoment();
  requestLocale.current = "en";
  headerStore.current = new Headers();
  mails = captureMail();
  await resetDatabase();
  annaId = (
    await createPasswordUser({
      email: "anna@example.com",
      password: "Password-123",
      factor: "on",
    })
  ).id;
  await createSession({ userId: annaId, activeOrganizationId: null });
  domainEvents.length = 0;
});

afterEach(() => {
  clearDatabaseMoment();
  mails.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the user becomes a superadmin while the reset is running", () => {
  it("an admin's reset is refused, changes nothing and is not reported", async () => {
    await signInAs("admin");

    expect(await resetWhileAnnaIsPromoted()).toMatchObject({
      success: false,
      code: "users.two-factor-not-enabled",
    });

    expect(await twoFactorStateOf(annaId)).toEqual({
      twoFactorEnabled: true,
      factorRows: 1,
      sessions: 1,
    });
    expect(domainEvents).toEqual([]);
    expect(mails.sent).toEqual([]);
  });

  it("a superadmin's reset is applied", async () => {
    await signInAs("superadmin");

    expect(await resetWhileAnnaIsPromoted()).toEqual({
      success: true,
      data: { userId: annaId },
    });

    expect(await twoFactorStateOf(annaId)).toEqual({
      twoFactorEnabled: false,
      factorRows: 0,
      sessions: 0,
    });
    expect(domainEvents).toHaveLength(1);
    expect(mails.sent).toHaveLength(1);
  });
});
