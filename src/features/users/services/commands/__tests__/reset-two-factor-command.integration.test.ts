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

const { settings, headerStore, domainEvents, mockRevalidatePath } = vi.hoisted(
  () => ({
    settings: { auth: { twoFactor: true } },
    headerStore: { current: new Headers() },
    domainEvents: [] as unknown[],
    mockRevalidatePath: vi.fn(),
  }),
);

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
  revalidatePath: mockRevalidatePath,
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
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  storeVerifications,
  twoFactorStateOf,
  verificationIdentifiers,
} from "@/test/integration/two-factor-rows";
import {
  BACKUP_CODE_1,
  createPasswordUser,
  storeKnownSecret,
} from "@/test/integration/two-factor-user";
import { resetTwoFactorCommand } from "../reset-two-factor-command";
import { FAILURES, SERVICE_MODE_RESULTS } from "./account-command-fixtures";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const PASSWORD = "Password-123";
const CODE_AT_NOW = "559145";
const ON = { twoFactorEnabled: true, factorRows: 1, sessions: 2 };
const RESET = { twoFactorEnabled: false, factorRows: 0, sessions: 0 };

let mails: MailCapture;
let orgA: { id: string };
let orgB: { id: string };
let admin: { id: string };
let superadmin: { id: string };
let owner: { id: string };
let anna: { id: string };

async function signIn(
  user: { id: string },
  organization: { id: string },
  impersonatedBy: string | null = null,
): Promise<void> {
  const { id } = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  const { token } = await prisma.session.update({
    where: { id },
    data: { impersonatedBy },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  headerStore.current = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function createProtected(input: {
  email: string;
  role?: "user" | "admin" | "superadmin";
}): Promise<{ id: string }> {
  const user = await createPasswordUser({
    ...input,
    password: PASSWORD,
    factor: "on",
  });
  await createSession({ userId: user.id, activeOrganizationId: null });
  await createSession({ userId: user.id, activeOrganizationId: null });
  return user;
}

function success(user: { id: string }) {
  return { success: true, data: { userId: user.id } };
}

function expectNothingReported(): void {
  expect(domainEvents).toEqual([]);
  expect(mails.sent).toEqual([]);
}

async function sendPassword(browser: AuthBrowser): Promise<number> {
  const response = await browser.post("/sign-in/email", {
    email: ANNA,
    password: PASSWORD,
  });
  return response.status;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  requestLocale.current = "en";
  headerStore.current = new Headers();
  mails = captureMail();
  await resetDatabase();
  admin = await createUser({ email: "admin@a.example", role: "admin" });
  superadmin = await createUser({
    email: "service@a.example",
    role: "superadmin",
  });
  owner = await createUser({ email: "owner@b.example" });
  anna = await createProtected({ email: ANNA });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: owner.id, role: "owner" },
      { userId: superadmin.id, role: "member" },
      { userId: anna.id, role: "member" },
    ],
  });
  domainEvents.length = 0;
});

afterEach(() => {
  mails.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("who may reset whom", () => {
  it("an admin resets a user", async () => {
    await signIn(admin, orgA);

    expect(await resetTwoFactorCommand({ userId: anna.id })).toEqual(
      success(anna),
    );
    expect(await twoFactorStateOf(anna.id)).toEqual(RESET);
  });

  it("an admin resets another admin", async () => {
    const other = await createProtected({
      email: "admin2@a.example",
      role: "admin",
    });
    await signIn(admin, orgA);

    expect(await resetTwoFactorCommand({ userId: other.id })).toEqual(
      success(other),
    );
    expect(await twoFactorStateOf(other.id)).toEqual(RESET);
  });

  it("a superadmin resets another superadmin", async () => {
    const other = await createProtected({
      email: "service2@a.example",
      role: "superadmin",
    });
    await signIn(superadmin, orgB);

    expect(await resetTwoFactorCommand({ userId: other.id })).toEqual(
      success(other),
    );
    expect(await twoFactorStateOf(other.id)).toEqual(RESET);
  });

  it.each(["en", "pl"] as const)(
    "an admin cannot reset a superadmin, in %s",
    async (locale) => {
      requestLocale.current = locale;
      const other = await createProtected({
        email: "service2@a.example",
        role: "superadmin",
      });
      await signIn(admin, orgA);

      expect(await resetTwoFactorCommand({ userId: other.id })).toEqual(
        FAILURES.superadminTarget[locale],
      );
      expect(await twoFactorStateOf(other.id)).toEqual(ON);
      expectNothingReported();
    },
  );

  it.each(["admin", "superadmin"] as const)(
    "a signed-in %s cannot reset their own account",
    async (role) => {
      const self = await createProtected({ email: "self@b.example", role });
      await prisma.member.create({
        data: { organizationId: orgB.id, userId: self.id, role: "member" },
      });
      await signIn(self, orgB);

      expect(await resetTwoFactorCommand({ userId: self.id })).toEqual(
        FAILURES.self.en,
      );
      expect(await twoFactorStateOf(self.id)).toEqual({ ...ON, sessions: 3 });
      expectNothingReported();
    },
  );

  it("an organization owner without a global role cannot reset a member", async () => {
    await signIn(owner, orgB);

    expect(await resetTwoFactorCommand({ userId: anna.id })).toEqual(
      FAILURES.denied.en,
    );
    expect(await twoFactorStateOf(anna.id)).toEqual(ON);
    expectNothingReported();
  });

  it("a superadmin acting as an admin cannot reset anyone", async () => {
    await signIn(admin, orgA, superadmin.id);

    expect(await resetTwoFactorCommand({ userId: anna.id })).toEqual(
      FAILURES.impersonating.en,
    );
    expect(await twoFactorStateOf(anna.id)).toEqual(ON);
    expectNothingReported();
  });

  it("a request without a session is sent to the sign-in page and changes nothing", async () => {
    await expect(resetTwoFactorCommand({ userId: anna.id })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(await twoFactorStateOf(anna.id)).toEqual(ON);
    expectNothingReported();
  });
});

describe("a successful reset", () => {
  it("removes the factor, the pending challenge, the trusted device and the sessions of the user", async () => {
    expect(await sendPassword(openAuthBrowser(auth.handler))).toBe(200);
    await storeVerifications([
      { identifier: "trust-device-anna", value: anna.id },
    ]);
    expect(await prisma.verification.count({ where: { value: anna.id } })).toBe(
      2,
    );
    await signIn(admin, orgA);

    await resetTwoFactorCommand({ userId: anna.id });

    expect(await twoFactorStateOf(anna.id)).toEqual(RESET);
    expect(await prisma.verification.count({ where: { value: anna.id } })).toBe(
      0,
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });

  it("is reported by one event that names the admin", async () => {
    await signIn(admin, orgA);

    await resetTwoFactorCommand({ userId: anna.id });

    expect(domainEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.two-factor-reset",
        scope: "user",
        organizationId: null,
        actorUserId: admin.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: anna.id },
      },
    ]);
  });

  it.each([
    [
      "en",
      "A change in your account security",
      "An administrator reset two-factor authentication. Your password alone signs you in until you turn it on again.",
      "If this was not you, contact your administrator.",
    ],
    [
      "pl",
      "Zmiana w zabezpieczeniach konta",
      "Administrator zresetował uwierzytelnianie dwuskładnikowe. Do logowania wystarczy hasło, dopóki nie włączysz go ponownie.",
      "Jeśli to nie Ty, skontaktuj się z administratorem.",
    ],
  ] as const)(
    "sends one mail to the user in %s",
    async (locale, subject, text, footer) => {
      requestLocale.current = locale;
      await signIn(admin, orgA);

      await resetTwoFactorCommand({ userId: anna.id });

      expect(mails.sent).toHaveLength(1);
      expect(mails.sent[0]).toMatchObject({
        templateId: "auth.two-factor-changed",
        to: ANNA,
        locale,
        subject,
        props: { change: "reset", remaining: null, otherSessionsEnded: false },
      });
      const body = (mails.sent[0]?.text ?? "").replace(/\s+/g, " ");
      expect(body).toContain(text);
      expect(body).toContain(footer);
    },
  );

  it("leaves the factor, the sessions and the rows of another user", async () => {
    const celina = await createProtected({ email: "celina@example.com" });
    await storeVerifications([
      { identifier: "2fa-anna", value: anna.id },
      { identifier: "2fa-celina", value: celina.id },
      { identifier: "2fa-names-anna", value: `${anna.id}-1` },
      { identifier: "reset-password:anna", value: anna.id },
      { identifier: "trust-device-anna", value: anna.id },
      { identifier: "trust-device-celina", value: celina.id },
    ]);
    await signIn(admin, orgA);

    await resetTwoFactorCommand({ userId: anna.id });

    expect(await twoFactorStateOf(celina.id)).toEqual(ON);
    expect(await verificationIdentifiers()).toEqual([
      "2fa-celina",
      "2fa-names-anna",
      "reset-password:anna",
      "trust-device-celina",
    ]);
    expect(await prisma.session.count({ where: { userId: admin.id } })).toBe(1);
  });

  it("a second call finds no factor and reports nothing more", async () => {
    await signIn(admin, orgA);

    await resetTwoFactorCommand({ userId: anna.id });
    const again = await resetTwoFactorCommand({ userId: anna.id });

    expect(again).toEqual(FAILURES.twoFactorNotEnabled.en);
    expect(domainEvents).toHaveLength(1);
    expect(mails.sent).toHaveLength(1);
  });

  it("stands with a warning when the mail fails", async () => {
    mails.restore();
    mails = captureMail({ fail: "mail.provider-failed" });
    await signIn(admin, orgA);

    const result = await resetTwoFactorCommand({ userId: anna.id });

    expect(result).toEqual({ ...success(anna), warning: "mail-failed" });
    expect(await twoFactorStateOf(anna.id)).toEqual(RESET);
    expect(domainEvents).toHaveLength(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });
});

describe("signing in after a reset", () => {
  it.each([
    ["app", "/two-factor/verify-totp", CODE_AT_NOW],
    ["backup", "/two-factor/verify-backup-code", BACKUP_CODE_1],
  ])(
    "a correct %s code for a challenge from before the reset opens no session",
    async (_kind, path, code) => {
      const browser = openAuthBrowser(auth.handler);
      expect(await sendPassword(browser)).toBe(200);
      await signIn(admin, orgA);
      await resetTwoFactorCommand({ userId: anna.id });

      const response = await browser.post(path, { code });

      expect(response.status).toBe(401);
      expect(await browser.signedInEmail()).toBeNull();
      expect(await twoFactorStateOf(anna.id)).toEqual(RESET);
    },
  );

  it("the password alone opens a session", async () => {
    await signIn(admin, orgA);
    await resetTwoFactorCommand({ userId: anna.id });
    const browser = openAuthBrowser(auth.handler);

    expect(await sendPassword(browser)).toBe(200);

    expect(await browser.signedInEmail()).toBe(ANNA);
  });

  it("the user can turn the factor on again and is then asked for a code", async () => {
    await signIn(admin, orgA);
    await resetTwoFactorCommand({ userId: anna.id });
    const browser = openAuthBrowser(auth.handler);
    expect(await sendPassword(browser)).toBe(200);

    const started = await browser.post("/two-factor/enable", {
      password: PASSWORD,
    });
    expect(started.status).toBe(200);
    await storeKnownSecret(anna.id);
    const confirmed = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect(confirmed.status).toBe(200);
    expect(await twoFactorStateOf(anna.id)).toEqual({ ...ON, sessions: 1 });
    const next = openAuthBrowser(auth.handler);
    expect(await sendPassword(next)).toBe(200);
    expect(await next.signedInEmail()).toBeNull();
  });
});

describe("a refused reset", () => {
  it.each(["en", "pl"] as const)(
    "a user without the factor keeps the sessions, in %s",
    async (locale) => {
      requestLocale.current = locale;
      const basia = await createPasswordUser({
        email: "basia@example.com",
        password: PASSWORD,
        factor: "none",
      });
      await createSession({ userId: basia.id, activeOrganizationId: null });
      await signIn(admin, orgA);

      expect(await resetTwoFactorCommand({ userId: basia.id })).toEqual(
        FAILURES.twoFactorNotEnabled[locale],
      );
      expect(await twoFactorStateOf(basia.id)).toEqual({
        twoFactorEnabled: false,
        factorRows: 0,
        sessions: 1,
      });
      expectNothingReported();
    },
  );

  it("service mode needs the confirmation of the active organization", async () => {
    await signIn(superadmin, orgA);

    const missing = await resetTwoFactorCommand({ userId: anna.id });
    const otherOrganization = await resetTwoFactorCommand(
      { userId: anna.id },
      { serviceModeConfirmed: true, organizationId: orgB.id },
    );

    expect(missing).toEqual(SERVICE_MODE_RESULTS.en);
    expect(otherOrganization).toEqual(SERVICE_MODE_RESULTS.en);
    expect(await twoFactorStateOf(anna.id)).toEqual(ON);
    expectNothingReported();

    const confirmed = await resetTwoFactorCommand(
      { userId: anna.id },
      { serviceModeConfirmed: true, organizationId: orgA.id },
    );

    expect(confirmed).toEqual(success(anna));
    expect(await twoFactorStateOf(anna.id)).toEqual(RESET);
  });

  it.each([
    ["malformed", "abc"],
    ["unknown", "11111111-1111-4111-8111-111111111111"],
  ])("a %s user id is not found", async (_kind, userId) => {
    await signIn(admin, orgA);

    expect(await resetTwoFactorCommand({ userId })).toEqual(
      FAILURES.userNotFound.en,
    );
    expect(await twoFactorStateOf(anna.id)).toEqual(ON);
    expectNothingReported();
  });

  it.each([undefined, null, {}, { userId: 7 }])(
    "the input %j is invalid",
    async (input) => {
      await signIn(admin, orgA);

      expect(await resetTwoFactorCommand(input)).toEqual(
        FAILURES.invalidInput.en,
      );
      expectNothingReported();
    },
  );
});
