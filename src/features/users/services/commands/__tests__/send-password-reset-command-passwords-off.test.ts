// @vitest-environment node
import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockGetSession,
  mockGetOrgContext,
  mockLogger,
  mockRevalidatePath,
  mockCreateUrl,
  mockSendMail,
  authOptions,
  emitted,
  rawEmits,
  audited,
  settings,
} = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    session: { deleteMany: vi.fn() },
    verification: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockGetSession: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockRevalidatePath: vi.fn(),
  mockCreateUrl: vi.fn(),
  mockSendMail: vi.fn(),
  authOptions: { secondaryStorage: undefined as unknown },
  emitted: [] as unknown[],
  rawEmits: [] as { name: string; payload: unknown }[],
  audited: [] as { action: string }[],
  settings: { auth: {} as Record<string, unknown> },
}));

vi.mock("@/gato.config", () => ({ default: settings }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession }, options: authOptions },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/password-reset-url", () => ({
  createPasswordResetUrl: (userId: string) => mockCreateUrl(userId),
}));
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: (input: unknown) => mockSendMail(input),
}));
vi.mock("@/shared/lib/events", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/shared/lib/events")>();
  return {
    ...original,
    emitEvent: (
      ...args: Parameters<typeof original.emitEvent>
    ): ReturnType<typeof original.emitEvent> => {
      rawEmits.push({ name: args[1], payload: args[2] });
      return original.emitEvent(...args);
    },
  };
});
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));
vi.mock("@/server-registry.generated", () => ({
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: settings,
  auditSinks: [
    async (entry: { action: string }) => {
      audited.push(entry);
    },
  ],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.password-reset-sent": {
          id: "probe.reset-sent",
          run: (event: unknown) => {
            emitted.push(event);
          },
        },
      },
    },
  ],
}));

import { sendPasswordResetCommand } from "../send-password-reset-command";
import {
  ADMIN_CONTEXT,
  FAILURES,
  LOCALES,
  MEMBER_CONTEXT,
  ORG_ID,
  OWNER_CONTEXT,
  SERVICE_MODE_RESULT,
  SESSION_OF,
  SUPERADMIN_SERVICE_CONTEXT,
} from "./account-command-fixtures";
import {
  translationCalls,
  translationState,
} from "./users-translations-double";

const RESET_URL =
  "http://localhost:3000/api/auth/reset-password/tok123?callbackURL=%2Freset-password";

const TARGET = {
  id: testId("u1"),
  email: "ann@example.com",
  role: "user",
  banned: false,
  banExpires: null,
};

function signIn(
  session: (typeof SESSION_OF)[keyof typeof SESSION_OF],
  context: Record<string, unknown>,
  impersonatedBy: string | null = null,
) {
  mockGetSession.mockResolvedValue({
    user: session.user,
    session: impersonatedBy === null ? {} : { impersonatedBy },
  });
  mockGetOrgContext.mockResolvedValue({ ...context, impersonatedBy });
}

function expectNothingHappened() {
  expect(mockCreateUrl).not.toHaveBeenCalled();
  expect(mockSendMail).not.toHaveBeenCalled();
  expect(mockPrisma.verification.create).not.toHaveBeenCalled();
  expect(rawEmits).toEqual([]);
  expect(emitted).toEqual([]);
  expect(audited).toEqual([]);
  expect(mockRevalidatePath).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  emitted.length = 0;
  rawEmits.length = 0;
  audited.length = 0;
  settings.auth = { magicLink: true, password: { enabled: false } };
  authOptions.secondaryStorage = undefined;
  translationState.locale = "pl";
  translationState.reject = false;
  translationCalls.length = 0;
  signIn(SESSION_OF.admin, ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(TARGET);
  mockPrisma.session.deleteMany.mockResolvedValue({ count: 2 });
  mockCreateUrl.mockResolvedValue(RESET_URL);
  mockSendMail.mockResolvedValue({ ok: true, queued: false, id: null });
});

const DISABLED = {
  pl: {
    success: false,
    code: "auth.password-sign-in-disabled",
    error: "Logowanie hasłem jest wyłączone. Użyj linku do logowania.",
  },
  en: {
    success: false,
    code: "auth.password-sign-in-disabled",
    error: "Password sign-in is turned off. Use a sign-in link.",
  },
};

describe("users.send-password-reset with passwords turned off", () => {
  it.each(LOCALES)(
    "an admin is refused in %s: no link, no mail, no event, no audit entry",
    async (locale) => {
      translationState.locale = locale;

      const result = await sendPasswordResetCommand({ userId: testId("u1") });

      expect(result).toEqual(DISABLED[locale]);
      expectNothingHappened();
    },
  );

  it("a superadmin in service mode with the confirmation is refused too", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);

    const result = await sendPasswordResetCommand(
      { userId: testId("u1") },
      { serviceModeConfirmed: true, organizationId: ORG_ID },
    );

    expect(result).toEqual(DISABLED.pl);
    expectNothingHappened();
  });

  it("a superadmin in service mode without the confirmation is still asked for it", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual(SERVICE_MODE_RESULT);
    expectNothingHappened();
  });

  it.each([
    ["a member", SESSION_OF.member, MEMBER_CONTEXT],
    ["an organization owner", SESSION_OF.owner, OWNER_CONTEXT],
  ] as const)(
    "%s without a global admin role still gets core.denied",
    async (_label, session, context) => {
      signIn(session, context);

      const result = await sendPasswordResetCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.denied.pl);
      expectNothingHappened();
    },
  );
});

describe("users.send-password-reset with passwords on", () => {
  it.each([
    ["no auth settings", {}],
    ["magic link on", { magicLink: true }],
    ["passwords stated as on", { password: { enabled: true } }],
  ])("sends the reset with %s", async (_label, authSettings) => {
    settings.auth = authSettings;

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    expect(emitted).toHaveLength(1);
    expect(audited.map(({ action }) => action)).toEqual([
      "user.password_reset_sent",
    ]);
  });
});
