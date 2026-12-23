import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockGetAdminUserOrNull,
  mockGetOrgContext,
  mockAuthApi,
  mockLogger,
  mockCreateWelcomeUrl,
  mockSendWelcomeEmail,
  mockTrackAudit,
} = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    invitation: { create: vi.fn(), delete: vi.fn() },
    member: { findUnique: vi.fn() },
  },
  mockGetAdminUserOrNull: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockAuthApi: { signUpEmail: vi.fn() },
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
  mockCreateWelcomeUrl: vi.fn(),
  mockSendWelcomeEmail: vi.fn(),
  mockTrackAudit: vi.fn(),
}));

const { emitted, timeline, failingSubscriber, scopeInSubscriber } = vi.hoisted(
  () => ({
    emitted: [] as unknown[],
    timeline: [] as string[],
    failingSubscriber: { enabled: false },
    scopeInSubscriber: [] as boolean[],
  }),
);

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth", () => ({ auth: { api: mockAuthApi } }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/auth/welcome-set-password", () => ({
  createWelcomeSetPasswordUrl: mockCreateWelcomeUrl,
}));
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: mockSendWelcomeEmail,
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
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
vi.mock("@/shared/lib/audit", () => ({ trackAudit: mockTrackAudit }));
vi.mock("@/server-registry.generated", () => ({
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.invited": [
          {
            id: "probe.a-fail",
            run: () => {
              if (failingSubscriber.enabled) {
                throw new Error("subscriber down");
              }
            },
          },
          {
            id: "probe.record",
            run: (event: unknown) => {
              timeline.push("event");
              emitted.push(event);
            },
          },
          {
            id: "probe.scope",
            run: () => {
              scopeInSubscriber.push(isInviteSignup());
            },
          },
        ],
        "organizations.member-added": {
          id: "probe.member-added",
          run: (event: unknown) => {
            timeline.push("member-added");
            emitted.push(event);
          },
        },
        "users.invitation-accepted": {
          id: "probe.invitation-accepted",
          run: (event: unknown) => {
            timeline.push("invitation-accepted");
            emitted.push(event);
          },
        },
        "auth.signed-up": {
          id: "probe.signed-up",
          run: (event: unknown) => {
            timeline.push("signed-up");
            emitted.push(event);
          },
        },
      },
    },
  ],
}));

import { revalidatePath } from "next/cache";
import {
  isInviteSignup,
  recordInviteSignupMember,
} from "@/shared/lib/auth/invite-signup-scope";
import { inviteUserCommand } from "../invite-user-command";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const WELCOME_URL =
  "http://localhost:3000/api/auth/reset-password/tok?callbackURL=%2Fset-password";

const MEMBER_CONTEXT = {
  userId: "admin-1",
  organizationId: "org-1",
  orgRole: "admin",
  userRole: "admin",
  serviceMode: false,
  impersonatedBy: null,
};

const SERVICE_CONTEXT = {
  userId: "super-1",
  organizationId: "org-1",
  orgRole: "owner",
  userRole: "superadmin",
  serviceMode: true,
  impersonatedBy: null,
};

const SERVICE_MODE_ERROR = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Potwierdź zmianę w trybie serwisowym",
};

function signUpRecordingMember(memberId: string | null, userId: string) {
  return async () => {
    recordInviteSignupMember(memberId);
    return { user: { id: userId } };
  };
}

const validInput = {
  name: "Jan Kowalski",
  email: "jan@firma.pl",
  role: "member" as const,
};

beforeEach(() => {
  mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1", role: "admin" });
  mockGetOrgContext.mockResolvedValue(MEMBER_CONTEXT);
  mockPrisma.invitation.create.mockResolvedValue({ id: "inv-1" });
  mockPrisma.invitation.delete.mockResolvedValue({});
  mockPrisma.user.update.mockResolvedValue({});
  mockPrisma.member.findUnique.mockRejectedValue(
    new Error("member read after the registration"),
  );
  mockAuthApi.signUpEmail.mockImplementation(
    signUpRecordingMember("mem-new-1", "new-user-1"),
  );
  mockCreateWelcomeUrl.mockResolvedValue(WELCOME_URL);
  mockSendWelcomeEmail.mockResolvedValue({ ok: true, queued: false, id: null });
  mockTrackAudit.mockResolvedValue(undefined);
  emitted.length = 0;
  timeline.length = 0;
  failingSubscriber.enabled = false;
  scopeInSubscriber.length = 0;
});

function expectNoDatabaseAccess() {
  expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  expect(mockPrisma.user.update).not.toHaveBeenCalled();
  expect(mockPrisma.invitation.create).not.toHaveBeenCalled();
  expect(mockPrisma.invitation.delete).not.toHaveBeenCalled();
  expect(mockAuthApi.signUpEmail).not.toHaveBeenCalled();
  expect(mockSendWelcomeEmail).not.toHaveBeenCalled();
  expect(vi.mocked(revalidatePath)).not.toHaveBeenCalled();
}

describe("inviteUserCommand", () => {
  it("odrzuca wywołującego bez roli admin", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "Brak uprawnień",
    });
    expect(mockAuthApi.signUpEmail).not.toHaveBeenCalled();
    expect(mockPrisma.invitation.create).not.toHaveBeenCalled();
  });

  it("odrzuca nieprawidłowe dane", async () => {
    const result = await inviteUserCommand({ name: "", email: "x" });

    expect(result.success).toBe(false);
    expect(mockAuthApi.signUpEmail).not.toHaveBeenCalled();
  });

  it("answers core.invalid-input for a malformed email, not the raw schema message", async () => {
    const result = await inviteUserCommand({
      ...validInput,
      email: "not-an-email",
    });

    expect(result).toEqual({
      success: false,
      code: "core.invalid-input",
      error: "Nieprawidłowe dane",
    });
    expect(mockPrisma.invitation.create).not.toHaveBeenCalled();
  });

  it("odrzuca rolę spoza listy zapraszanych", async () => {
    const result = await inviteUserCommand({ ...validInput, role: "owner" });

    expect(result.success).toBe(false);
    expect(mockPrisma.invitation.create).not.toHaveBeenCalled();
  });

  it("odrzuca istniejący adres email", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({ id: "existing" });

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: false,
      code: "users.invite-email-exists",
      error: "Użytkownik z tym adresem już istnieje",
    });
    expect(mockPrisma.invitation.create).not.toHaveBeenCalled();
  });

  it("zaproszenie wygasa dokładnie 48 godzin po utworzeniu", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-03-10T08:00:00.000Z"),
    });
    try {
      mockPrisma.user.findUnique.mockResolvedValueOnce(null);

      await inviteUserCommand(validInput);

      const { expiresAt } = mockPrisma.invitation.create.mock.calls[0][0].data;
      expect(expiresAt).toEqual(new Date("2026-03-12T08:00:00.000Z"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("tworzy zaproszenie do aktywnej organizacji, konto z zaproszeniem i wysyła mail set-password", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);

    const result = await inviteUserCommand(validInput);

    expect(mockPrisma.invitation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: "org-1",
          email: validInput.email,
          role: "member",
          inviterId: "admin-1",
        }),
      }),
    );
    expect(mockAuthApi.signUpEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          email: validInput.email,
          name: validInput.name,
          invitationId: "inv-1",
        }),
      }),
    );
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
    expect(mockCreateWelcomeUrl).toHaveBeenCalledWith("new-user-1");
    expect(mockSendWelcomeEmail).toHaveBeenCalledWith({
      template: expect.objectContaining({ id: "users.welcome" }),
      to: validInput.email,
      props: { name: validInput.name, resetUrl: WELCOME_URL },
      locale: "pl",
    });
    expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
  });

  it("email z wielkimi literami: konto, zaproszenie i mail set-password na znormalizowanym adresie", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);

    const result = await inviteUserCommand({
      ...validInput,
      email: "  Jan@Firma.PL ",
    });

    expect(mockPrisma.user.findUnique).toHaveBeenCalledTimes(1);
    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: "jan@firma.pl" } }),
    );
    expect(mockPrisma.invitation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: "jan@firma.pl" }),
      }),
    );
    expect(mockAuthApi.signUpEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          email: "jan@firma.pl",
          invitationId: "inv-1",
        }),
      }),
    );
    expect(mockPrisma.invitation.delete).not.toHaveBeenCalled();
    expect(mockSendWelcomeEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "jan@firma.pl" }),
    );
    expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
  });

  it("usuwa zaproszenie, gdy rejestracja konta się nie powiedzie", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    mockAuthApi.signUpEmail.mockRejectedValue(new Error("signup failed"));

    const result = await inviteUserCommand(validInput);

    expect(mockPrisma.invitation.delete).toHaveBeenCalledWith({
      where: { id: "inv-1", organizationId: "org-1" },
    });
    expect(result.success).toBe(false);
    expect(mockCreateWelcomeUrl).not.toHaveBeenCalled();
    expect(mockSendWelcomeEmail).not.toHaveBeenCalled();
  });

  it("a failed delivery result → sukces z ostrzeżeniem mail-failed", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    mockSendWelcomeEmail.mockResolvedValue({
      ok: false,
      code: "mail.provider-failed",
    });

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: true,
      data: { userId: "new-user-1" },
      warning: "mail-failed",
    });
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it("błąd tworzenia tokenu → sukces z ostrzeżeniem mail-failed", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    mockCreateWelcomeUrl.mockRejectedValue(new Error("db down"));

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: true,
      data: { userId: "new-user-1" },
      warning: "mail-failed",
    });
    expect(mockSendWelcomeEmail).not.toHaveBeenCalled();
  });

  it("logs an undelivered welcome email with the user id and the delivery error code", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    mockSendWelcomeEmail.mockResolvedValue({
      ok: false,
      code: "mail.provider-failed",
    });

    await inviteUserCommand(validInput);

    expect(mockLogger.error).toHaveBeenCalledWith(
      "[USERS] Welcome email not delivered",
      { userId: "new-user-1", err: "mail.provider-failed" },
    );
  });

  it("logs a thrown token creation error with the user id and the error", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    const tokenError = new Error("db down");
    mockCreateWelcomeUrl.mockRejectedValue(tokenError);

    await inviteUserCommand(validInput);

    expect(mockLogger.error).toHaveBeenCalledWith(
      "[USERS] Failed to send welcome email",
      { userId: "new-user-1", err: tokenError },
    );
  });

  it("logs a thrown mail library error with the user id and the error", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    const smtpError = new Error("smtp down");
    mockSendWelcomeEmail.mockRejectedValue(smtpError);

    await inviteUserCommand(validInput);

    expect(mockLogger.error).toHaveBeenCalledWith(
      "[USERS] Failed to send welcome email",
      { userId: "new-user-1", err: smtpError },
    );
  });

  it("returns the failure and logs no invitation id when discarding the invitation also fails", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    mockAuthApi.signUpEmail.mockRejectedValue(new Error("signup failed"));
    const deleteError = new Error("delete failed");
    mockPrisma.invitation.delete.mockRejectedValue(deleteError);

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: false,
      code: "users.invite-failed",
      error: "Nie udało się zaprosić użytkownika",
    });
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[USERS] Failed to discard invitation",
      { err: deleteError },
    );
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain("inv-1");
  });

  it("a console provider delivery (id null) → brak ostrzeżenia", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);
    mockSendWelcomeEmail.mockResolvedValue({
      ok: true,
      queued: false,
      id: null,
    });

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
  });

  it("udane zaproszenie odświeża listę użytkowników", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);

    const result = await inviteUserCommand(validInput);

    expect(result.success).toBe(true);
    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/users");
  });

  it("zaproszenie bez uprawnień nie odświeża listy użytkowników", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);

    await inviteUserCommand(validInput);

    expect(vi.mocked(revalidatePath)).not.toHaveBeenCalled();
  });

  it("zaproszenie z błędem walidacji nie odświeża listy użytkowników", async () => {
    await inviteUserCommand({ name: "", email: "x" });

    expect(vi.mocked(revalidatePath)).not.toHaveBeenCalled();
  });

  describe("tryb serwisowy", () => {
    beforeEach(() => {
      mockGetAdminUserOrNull.mockResolvedValue({
        id: "super-1",
        role: "superadmin",
      });
      mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue(null);
    });

    it("bez potwierdzenia → błąd trybu serwisowego i brak dostępu do bazy", async () => {
      const result = await inviteUserCommand(validInput);

      expect(result).toEqual(SERVICE_MODE_ERROR);
      expectNoDatabaseAccess();
    });

    it("potwierdzenie innej organizacji → błąd trybu serwisowego i brak dostępu do bazy", async () => {
      const result = await inviteUserCommand(validInput, {
        serviceModeConfirmed: true,
        organizationId: "org-2",
      });

      expect(result).toEqual(SERVICE_MODE_ERROR);
      expectNoDatabaseAccess();
    });

    it("serviceModeConfirmed: false → błąd trybu serwisowego i brak dostępu do bazy", async () => {
      const result = await inviteUserCommand(validInput, {
        serviceModeConfirmed: false,
        organizationId: "org-1",
      });

      expect(result).toEqual(SERVICE_MODE_ERROR);
      expectNoDatabaseAccess();
    });

    it("potwierdzenie w postaci napisu → błąd trybu serwisowego", async () => {
      const result = await inviteUserCommand(validInput, "yes");

      expect(result).toEqual(SERVICE_MODE_ERROR);
      expectNoDatabaseAccess();
    });

    it("potwierdzenie aktywnej organizacji → zaproszenie utworzone w tej organizacji", async () => {
      const result = await inviteUserCommand(validInput, {
        serviceModeConfirmed: true,
        organizationId: "org-1",
      });

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(mockPrisma.invitation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: "org-1",
            email: validInput.email,
            inviterId: "super-1",
          }),
        }),
      );
      expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/users");
    });
  });

  describe("poza trybem serwisowym", () => {
    beforeEach(() => {
      mockGetOrgContext.mockResolvedValue({
        ...MEMBER_CONTEXT,
        orgRole: "owner",
      });
      mockPrisma.user.findUnique.mockResolvedValue(null);
    });

    it("owner organizacji A z potwierdzeniem dla organizacji B → błąd trybu serwisowego i brak dostępu do bazy", async () => {
      const result = await inviteUserCommand(validInput, {
        serviceModeConfirmed: true,
        organizationId: "org-2",
      });

      expect(result).toEqual(SERVICE_MODE_ERROR);
      expectNoDatabaseAccess();
    });

    it("potwierdzenie aktywnej organizacji → zaproszenie utworzone w tej organizacji", async () => {
      const result = await inviteUserCommand(validInput, {
        serviceModeConfirmed: true,
        organizationId: "org-1",
      });

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(mockPrisma.invitation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ organizationId: "org-1" }),
        }),
      );
    });

    it("bez potwierdzenia → zaproszenie utworzone jak dotąd", async () => {
      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(mockPrisma.invitation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ organizationId: "org-1" }),
        }),
      );
    });
  });

  describe("the member.invited audit entry is not written by the command", () => {
    beforeEach(() => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
    });

    it("a successful invitation does not call trackAudit itself", async () => {
      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(emitted).toHaveLength(2);
    });

    it("a confirmed service-mode invitation does not call trackAudit itself", async () => {
      mockGetAdminUserOrNull.mockResolvedValue({
        id: "super-1",
        role: "superadmin",
      });
      mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);

      const result = await inviteUserCommand(validInput, {
        serviceModeConfirmed: true,
        organizationId: "org-1",
      });

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(emitted).toHaveLength(2);
    });

    it("an undelivered welcome email still succeeds with a warning, users.invited and organizations.member-added", async () => {
      mockSendWelcomeEmail.mockRejectedValue(new Error("smtp down"));

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({
        success: true,
        data: { userId: "new-user-1" },
        warning: "mail-failed",
      });
      expect(emitted).toHaveLength(2);
      expect(mockTrackAudit).not.toHaveBeenCalled();
    });

    it("a failed account registration withdraws the invitation and emits nothing", async () => {
      mockAuthApi.signUpEmail.mockRejectedValue(new Error("signup failed"));

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({
        success: false,
        code: "users.invite-failed",
        error: "Nie udało się zaprosić użytkownika",
      });
      expect(mockPrisma.invitation.delete).toHaveBeenCalledWith({
        where: { id: "inv-1", organizationId: "org-1" },
      });
      expect(emitted).toEqual([]);
      expect(mockTrackAudit).not.toHaveBeenCalled();
    });
  });

  describe("users.invited domain event", () => {
    beforeEach(() => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
    });

    it("a successful invitation emits users.invited and then organizations.member-added with the member id recorded by the sign-up, both with the context organization and the admin as actor", async () => {
      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(emitted).toEqual([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "users.invited",
          scope: "organization",
          organizationId: "org-1",
          actorUserId: "admin-1",
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            invitationId: "inv-1",
            email: "jan@firma.pl",
            role: "member",
          },
        },
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "organizations.member-added",
          scope: "organization",
          organizationId: "org-1",
          actorUserId: "admin-1",
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            memberId: "mem-new-1",
            userId: "new-user-1",
            role: "member",
          },
        },
      ]);
    });

    it("an admin invite never emits users.invitation-accepted or auth.signed-up", async () => {
      await inviteUserCommand(validInput);

      expect(timeline).toEqual(["event", "member-added"]);
    });

    it("a sign-up that records no member emits only users.invited", async () => {
      mockAuthApi.signUpEmail.mockResolvedValue({ user: { id: "new-user-1" } });

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(emitted).toEqual([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "users.invited",
          scope: "organization",
          organizationId: "org-1",
          actorUserId: "admin-1",
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            invitationId: "inv-1",
            email: "jan@firma.pl",
            role: "member",
          },
        },
      ]);
    });

    it("a sign-up that records memberId null emits only users.invited, never a member-added with memberId null", async () => {
      mockAuthApi.signUpEmail.mockImplementation(
        signUpRecordingMember(null, "new-user-1"),
      );

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(timeline).toEqual(["event"]);
    });

    it("the member id comes from the invite scope, so prisma.member.findUnique is never called", async () => {
      await inviteUserCommand(validInput);

      expect(mockPrisma.member.findUnique).not.toHaveBeenCalled();
      expect(timeline).toEqual(["event", "member-added"]);
    });

    it("a rejecting prisma.member.findUnique does not affect the invitation: it succeeds with users.invited and organizations.member-added", async () => {
      mockPrisma.member.findUnique.mockRejectedValue(new Error("db down"));

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(emitted).toEqual([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "users.invited",
          scope: "organization",
          organizationId: "org-1",
          actorUserId: "admin-1",
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            invitationId: "inv-1",
            email: "jan@firma.pl",
            role: "member",
          },
        },
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "organizations.member-added",
          scope: "organization",
          organizationId: "org-1",
          actorUserId: "admin-1",
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            memberId: "mem-new-1",
            userId: "new-user-1",
            role: "member",
          },
        },
      ]);
    });

    it("the member-added payload carries the recorded member id and the registered user id, not one for the other", async () => {
      mockAuthApi.signUpEmail.mockImplementation(
        signUpRecordingMember("mem-77", "user-77"),
      );

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "user-77" } });
      expect(emitted[1]).toEqual({
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "admin-1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { memberId: "mem-77", userId: "user-77", role: "member" },
      });
    });

    it("a member recorded outside the invite scope before the invitation is not used", async () => {
      recordInviteSignupMember("mem-stray");
      mockAuthApi.signUpEmail.mockResolvedValue({ user: { id: "new-user-1" } });

      await inviteUserCommand(validInput);

      expect(timeline).toEqual(["event"]);
    });

    it("the last member recorded by the sign-up inside the invite scope wins", async () => {
      mockAuthApi.signUpEmail.mockImplementation(async () => {
        recordInviteSignupMember("mem-first");
        await new Promise((resolve) => setTimeout(resolve, 1));
        recordInviteSignupMember("mem-final");
        return { user: { id: "new-user-1" } };
      });

      await inviteUserCommand(validInput);

      expect(emitted[1]).toMatchObject({
        name: "organizations.member-added",
        payload: { memberId: "mem-final", userId: "new-user-1" },
      });
    });

    it("the organization, actor and serviceMode come from the context, the email and role from the parsed input", async () => {
      mockGetAdminUserOrNull.mockResolvedValue({
        id: "super-1",
        role: "superadmin",
      });
      mockGetOrgContext.mockResolvedValue({
        ...SERVICE_CONTEXT,
        organizationId: "org-9",
      });
      mockPrisma.invitation.create.mockResolvedValue({ id: "inv-9" });
      mockAuthApi.signUpEmail.mockImplementation(
        signUpRecordingMember("mem-org9-new-1", "new-user-1"),
      );

      await inviteUserCommand(
        { ...validInput, email: "  Ewa@Firma.PL ", role: "admin" },
        { serviceModeConfirmed: true, organizationId: "org-9" },
      );

      expect(emitted).toEqual([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "users.invited",
          scope: "organization",
          organizationId: "org-9",
          actorUserId: "super-1",
          serviceMode: true,
          impersonatedBy: null,
          payload: {
            invitationId: "inv-9",
            email: "ewa@firma.pl",
            role: "admin",
          },
        },
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "organizations.member-added",
          scope: "organization",
          organizationId: "org-9",
          actorUserId: "super-1",
          serviceMode: true,
          impersonatedBy: null,
          payload: {
            memberId: "mem-org9-new-1",
            userId: "new-user-1",
            role: "admin",
          },
        },
      ]);
    });

    it("the event comes after the account registration has finished", async () => {
      mockAuthApi.signUpEmail.mockImplementation(async () => {
        timeline.push("signup:start");
        await new Promise((resolve) => setTimeout(resolve, 5));
        recordInviteSignupMember("mem-new-1");
        timeline.push("signup:end");
        return { user: { id: "new-user-1" } };
      });

      await inviteUserCommand(validInput);

      expect(timeline).toEqual([
        "signup:start",
        "signup:end",
        "event",
        "member-added",
      ]);
    });

    it("an existing email emits no event", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: "existing" });

      await inviteUserCommand(validInput);

      expect(emitted).toEqual([]);
    });

    it("a failed account registration emits no event", async () => {
      mockAuthApi.signUpEmail.mockRejectedValue(new Error("signup failed"));

      await inviteUserCommand(validInput);

      expect(emitted).toEqual([]);
    });

    it("a caller without the admin role emits no event", async () => {
      mockGetAdminUserOrNull.mockResolvedValue(null);

      await inviteUserCommand(validInput);

      expect(emitted).toEqual([]);
    });

    it("service mode without confirmation emits no event", async () => {
      mockGetAdminUserOrNull.mockResolvedValue({
        id: "super-1",
        role: "superadmin",
      });
      mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);

      await inviteUserCommand(validInput);

      expect(emitted).toEqual([]);
    });

    it("a throwing subscriber does not fail the invitation", async () => {
      failingSubscriber.enabled = true;

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(emitted).toHaveLength(2);
      expect(mockSendWelcomeEmail).toHaveBeenCalledTimes(1);
    });
  });

  describe("account registration inside the admin invite scope", () => {
    beforeEach(() => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
    });

    it("isInviteSignup() is true while auth.api.signUpEmail runs, also after an await inside it", async () => {
      const seen: boolean[] = [];
      mockAuthApi.signUpEmail.mockImplementation(async () => {
        seen.push(isInviteSignup());
        await new Promise((resolve) => setTimeout(resolve, 1));
        seen.push(isInviteSignup());
        return { user: { id: "new-user-1" } };
      });

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(seen).toEqual([true, true]);
    });

    it("isInviteSignup() is false after a successful invitation", async () => {
      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(isInviteSignup()).toBe(false);
    });

    it("isInviteSignup() is false after a failed account registration", async () => {
      const seen: boolean[] = [];
      mockAuthApi.signUpEmail.mockImplementation(async () => {
        seen.push(isInviteSignup());
        throw new Error("signup failed");
      });

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({
        success: false,
        code: "users.invite-failed",
        error: "Nie udało się zaprosić użytkownika",
      });
      expect(seen).toEqual([true]);
      expect(isInviteSignup()).toBe(false);
    });

    it("the users.invited subscribers run outside the invite scope", async () => {
      await inviteUserCommand(validInput);

      expect(emitted).toHaveLength(2);
      expect(scopeInSubscriber).toEqual([false]);
    });

    it("the existing-email check, the invitation write and the welcome mail run outside the invite scope", async () => {
      const seen: Record<string, boolean> = {};
      mockPrisma.user.findUnique.mockImplementation(async () => {
        seen.findUnique = isInviteSignup();
        return null;
      });
      mockPrisma.invitation.create.mockImplementation(async () => {
        seen.invitationCreate = isInviteSignup();
        return { id: "inv-1" };
      });
      mockSendWelcomeEmail.mockImplementation(async () => {
        seen.welcomeMail = isInviteSignup();
        return { ok: true, queued: false, id: null };
      });

      await inviteUserCommand(validInput);

      expect(seen).toEqual({
        findUnique: false,
        invitationCreate: false,
        welcomeMail: false,
      });
    });
  });
});

describe("inviteUserCommand invite password", () => {
  function invitePassword(): string {
    const call = mockAuthApi.signUpEmail.mock.calls[0]?.[0] as
      { body: { password: string } } | undefined;
    return call?.body.password ?? "";
  }

  it("signs the invitee up with a 128-character base64url password, the longest better-auth accepts, so any configured minimum up to 128 is met", async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce(null);

    await inviteUserCommand(validInput);

    expect(invitePassword()).toHaveLength(128);
    expect(invitePassword()).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("signs two invitees up with different passwords", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    await inviteUserCommand(validInput);
    await inviteUserCommand({ ...validInput, email: "second@example.com" });

    const [first, second] = mockAuthApi.signUpEmail.mock.calls.map(
      (call) => (call[0] as { body: { password: string } }).body.password,
    );
    expect(first).not.toBe(second);
  });
});
