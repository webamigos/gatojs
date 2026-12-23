import { testId } from "@/test/ids";
export type Locale = "pl" | "en";

export const LOCALES: readonly Locale[] = ["pl", "en"];

export const MESSAGES = {
  banFailed: {
    pl: "Nie udało się zawiesić konta",
    en: "Could not suspend the account",
  },
  unbanFailed: {
    pl: "Nie udało się odwiesić konta",
    en: "Could not restore the account",
  },
  denied: { pl: "Brak uprawnień", en: "You do not have permission" },
  invalidInput: { pl: "Nieprawidłowe dane", en: "Invalid data" },
  reasonRequired: {
    pl: "Podaj powód",
    en: "Enter a reason",
  },
  sendResetFailed: {
    pl: "Nie udało się wysłać linku do resetu hasła",
    en: "Could not send the password reset link",
  },
  revokeFailed: {
    pl: "Nie udało się unieważnić sesji",
    en: "Could not revoke the sessions",
  },
  reasonTooLong: {
    pl: "Powód może mieć najwyżej 500 znaków",
    en: "The reason can have at most 500 characters",
  },
  impersonating: {
    pl: "Zakończ podszywanie się, aby zarządzać kontami",
    en: "End impersonation to manage accounts",
  },
  userNotFound: { pl: "Nie znaleziono użytkownika", en: "User not found" },
  self: {
    pl: "Nie możesz wykonać tej akcji na własnym koncie",
    en: "You cannot do this to your own account",
  },
  superadminTarget: {
    pl: "Konto serwisowe może zmieniać tylko superadmin",
    en: "Only a superadmin can change a service account",
  },
  alreadySuspended: {
    pl: "Konto jest już zawieszone",
    en: "The account is already suspended",
  },
  notSuspended: {
    pl: "Konto nie jest zawieszone",
    en: "The account is not suspended",
  },
  setRoleFailed: {
    pl: "Nie udało się zmienić roli",
    en: "Could not change the role",
  },
  removeFailed: {
    pl: "Nie udało się usunąć użytkownika",
    en: "Could not remove the user",
  },
  lastOwner: {
    pl: "Nie możesz usunąć jedynego właściciela organizacji. Przekaż własność lub usuń organizację",
    en: "You cannot remove the only owner of an organization. Transfer ownership or delete the organization first",
  },
  lastAdmin: {
    pl: "Nie możesz zawiesić, zdegradować ani usunąć ostatniego aktywnego administratora",
    en: "You cannot suspend, demote or remove the last active administrator",
  },
} as const;

export const FAILURES = {
  banFailed: {
    pl: {
      success: false,
      code: "users.ban-failed",
      error: "Nie udało się zawiesić konta",
    },
    en: {
      success: false,
      code: "users.ban-failed",
      error: "Could not suspend the account",
    },
  },
  unbanFailed: {
    pl: {
      success: false,
      code: "users.unban-failed",
      error: "Nie udało się odwiesić konta",
    },
    en: {
      success: false,
      code: "users.unban-failed",
      error: "Could not restore the account",
    },
  },
  sendResetFailed: {
    pl: {
      success: false,
      code: "users.send-reset-failed",
      error: "Nie udało się wysłać linku do resetu hasła",
    },
    en: {
      success: false,
      code: "users.send-reset-failed",
      error: "Could not send the password reset link",
    },
  },
  revokeFailed: {
    pl: {
      success: false,
      code: "users.revoke-failed",
      error: "Nie udało się unieważnić sesji",
    },
    en: {
      success: false,
      code: "users.revoke-failed",
      error: "Could not revoke the sessions",
    },
  },
  denied: {
    pl: { success: false, code: "core.denied", error: "Brak uprawnień" },
    en: {
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    },
  },
  invalidInput: {
    pl: {
      success: false,
      code: "core.invalid-input",
      error: "Nieprawidłowe dane",
    },
    en: { success: false, code: "core.invalid-input", error: "Invalid data" },
  },
  reasonRequired: {
    pl: {
      success: false,
      code: "users.reason-required",
      error: "Podaj powód",
    },
    en: {
      success: false,
      code: "users.reason-required",
      error: "Enter a reason",
    },
  },
  reasonTooLong: {
    pl: {
      success: false,
      code: "users.reason-too-long",
      error: "Powód może mieć najwyżej 500 znaków",
    },
    en: {
      success: false,
      code: "users.reason-too-long",
      error: "The reason can have at most 500 characters",
    },
  },
  impersonating: {
    pl: {
      success: false,
      code: "core.impersonation-blocked",
      error:
        "Ta czynność jest niedostępna, gdy działasz jako inny użytkownik. Wróć najpierw do własnego konta.",
    },
    en: {
      success: false,
      code: "core.impersonation-blocked",
      error:
        "This action is not available while you act as another user. Return to your own account first.",
    },
  },
  userNotFound: {
    pl: {
      success: false,
      code: "users.user-not-found",
      error: "Nie znaleziono użytkownika",
    },
    en: {
      success: false,
      code: "users.user-not-found",
      error: "User not found",
    },
  },
  self: {
    pl: {
      success: false,
      code: "users.self",
      error: "Nie możesz wykonać tej akcji na własnym koncie",
    },
    en: {
      success: false,
      code: "users.self",
      error: "You cannot do this to your own account",
    },
  },
  superadminTarget: {
    pl: {
      success: false,
      code: "users.superadmin-target",
      error: "Konto serwisowe może zmieniać tylko superadmin",
    },
    en: {
      success: false,
      code: "users.superadmin-target",
      error: "Only a superadmin can change a service account",
    },
  },
  alreadySuspended: {
    pl: {
      success: false,
      code: "users.already-suspended",
      error: "Konto jest już zawieszone",
    },
    en: {
      success: false,
      code: "users.already-suspended",
      error: "The account is already suspended",
    },
  },
  notSuspended: {
    pl: {
      success: false,
      code: "users.not-suspended",
      error: "Konto nie jest zawieszone",
    },
    en: {
      success: false,
      code: "users.not-suspended",
      error: "The account is not suspended",
    },
  },
  lastAdmin: {
    pl: {
      success: false,
      code: "users.last-admin",
      error:
        "Nie możesz zawiesić, zdegradować ani usunąć ostatniego aktywnego administratora",
    },
    en: {
      success: false,
      code: "users.last-admin",
      error:
        "You cannot suspend, demote or remove the last active administrator",
    },
  },
  removeFailed: {
    pl: {
      success: false,
      code: "users.remove-failed",
      error: "Nie udało się usunąć użytkownika",
    },
    en: {
      success: false,
      code: "users.remove-failed",
      error: "Could not remove the user",
    },
  },
  lastOwner: {
    pl: {
      success: false,
      code: "users.last-owner",
      error:
        "Nie możesz usunąć jedynego właściciela organizacji. Przekaż własność lub usuń organizację",
    },
    en: {
      success: false,
      code: "users.last-owner",
      error:
        "You cannot remove the only owner of an organization. Transfer ownership or delete the organization first",
    },
  },
  setRoleFailed: {
    pl: {
      success: false,
      code: "users.set-role-failed",
      error: "Nie udało się zmienić roli",
    },
    en: {
      success: false,
      code: "users.set-role-failed",
      error: "Could not change the role",
    },
  },
  resetTwoFactorFailed: {
    pl: {
      success: false,
      code: "users.reset-two-factor-failed",
      error: "Nie udało się zresetować uwierzytelniania dwuskładnikowego",
    },
    en: {
      success: false,
      code: "users.reset-two-factor-failed",
      error: "Could not reset two-factor authentication",
    },
  },
  twoFactorNotEnabled: {
    pl: {
      success: false,
      code: "users.two-factor-not-enabled",
      error: "To konto nie ma włączonego uwierzytelniania dwuskładnikowego",
    },
    en: {
      success: false,
      code: "users.two-factor-not-enabled",
      error: "Two-factor authentication is not on for this account",
    },
  },
  inviteFailed: {
    pl: {
      success: false,
      code: "users.invite-failed",
      error: "Nie udało się zaprosić użytkownika",
    },
    en: {
      success: false,
      code: "users.invite-failed",
      error: "Could not invite the user",
    },
  },
  inviteEmailExists: {
    pl: {
      success: false,
      code: "users.invite-email-exists",
      error: "Użytkownik z tym adresem już istnieje",
    },
    en: {
      success: false,
      code: "users.invite-email-exists",
      error: "A user with this address already exists",
    },
  },
} as const;

export const SERVICE_MODE_RESULTS = {
  pl: {
    success: false,
    code: "core.service-mode-confirmation-required",
    error: "Potwierdź zmianę w trybie serwisowym",
  },
  en: {
    success: false,
    code: "core.service-mode-confirmation-required",
    error: "Confirm the change in service mode",
  },
} as const;

export const SERVICE_MODE_RESULT = SERVICE_MODE_RESULTS.pl;

export const ORG_ID = testId("org-1");

export const ADMIN_CONTEXT = {
  userId: testId("a1"),
  organizationId: ORG_ID,
  orgRole: "admin",
  userRole: "admin",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

export const SUPERADMIN_MEMBER_CONTEXT = {
  userId: testId("s1"),
  organizationId: ORG_ID,
  orgRole: "owner",
  userRole: "superadmin",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

export const SUPERADMIN_SERVICE_CONTEXT = {
  userId: testId("s1"),
  organizationId: ORG_ID,
  orgRole: "owner",
  userRole: "superadmin",
  serviceMode: true,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

export const MEMBER_CONTEXT = {
  userId: testId("m1"),
  organizationId: ORG_ID,
  orgRole: "member",
  userRole: "user",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

export const OWNER_CONTEXT = {
  userId: testId("o1"),
  organizationId: ORG_ID,
  orgRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

export const SESSION_OF = {
  admin: { user: { id: testId("a1"), role: "admin" }, session: {} },
  superadmin: { user: { id: testId("s1"), role: "superadmin" }, session: {} },
  member: { user: { id: testId("m1"), role: "user" }, session: {} },
  owner: { user: { id: testId("o1"), role: "user" }, session: {} },
} as const;
