import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, domainEvents, settings } = vi.hoisted(() => ({
  settings: { auth: { magicLink: true, password: { enabled: false } } },
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  domainEvents: [] as unknown[],
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  const record = (event: unknown) => {
    domainEvents.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    ...(await import("@/test/message-registry")).messageRegistry(),
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: settings,
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.password-reset-sent": { id: "probe.reset-sent", run: record },
        },
      },
    ],
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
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

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { sendPasswordResetCommand } from "../send-password-reset-command";
import { FAILURES } from "./account-command-fixtures";
import { translationState } from "./users-translations-double";

let world: {
  adminHeaders: Headers;
  ownerHeaders: Headers;
  targetId: string;
};

async function headersFor(
  userId: string,
  activeOrganizationId: string,
): Promise<Headers> {
  const session = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function as<T>(headers: Headers, work: () => Promise<T>): Promise<T> {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(headers, work);
}

async function resetRows(): Promise<number> {
  return prisma.verification.count({
    where: { identifier: { startsWith: "reset-password:" } },
  });
}

beforeEach(async () => {
  domainEvents.length = 0;
  mailCapture.clear();
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const owner = await createUser({ email: "owner@a.example" });
  const target = await createUser({ email: "target@a.example" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "admin" },
      { userId: owner.id, role: "owner" },
      { userId: target.id, role: "member" },
    ],
  });
  world = {
    adminHeaders: await headersFor(admin.id, org.id),
    ownerHeaders: await headersFor(owner.id, org.id),
    targetId: target.id,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectNothingSent(): Promise<void> {
  expect(await resetRows()).toBe(0);
  expect(mailCapture.sent).toEqual([]);
  expect(domainEvents).toEqual([]);
}

describe("users.send-password-reset with passwords turned off on real Postgres", () => {
  it.each([
    ["pl", "Logowanie hasłem jest wyłączone. Użyj linku do logowania."],
    ["en", "Password sign-in is turned off. Use a sign-in link."],
  ] as const)(
    "an admin is refused in %s: no reset token, no mail, no event",
    async (locale, error) => {
      translationState.locale = locale;

      const result = await as(world.adminHeaders, () =>
        sendPasswordResetCommand({ userId: world.targetId }),
      );

      expect(result).toEqual({
        success: false,
        code: "auth.password-sign-in-disabled",
        error,
      });
      await expectNothingSent();
    },
  );

  it("an organization owner without the admin role still gets core.denied", async () => {
    const result = await as(world.ownerHeaders, () =>
      sendPasswordResetCommand({ userId: world.targetId }),
    );

    expect(result).toEqual(FAILURES.denied.pl);
    await expectNothingSent();
  });
});
