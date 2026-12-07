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
    pl: "Podaj powód zawieszenia",
    en: "Enter a reason for the suspension",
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

export const ORG_ID = "org-1";

export const ADMIN_CONTEXT = {
  userId: "a1",
  organizationId: ORG_ID,
  orgRole: "admin",
  userRole: "admin",
  serviceMode: false,
  timezone: "Europe/Warsaw",
} as const;

export const SUPERADMIN_MEMBER_CONTEXT = {
  userId: "s1",
  organizationId: ORG_ID,
  orgRole: "owner",
  userRole: "superadmin",
  serviceMode: false,
  timezone: "Europe/Warsaw",
} as const;

export const SUPERADMIN_SERVICE_CONTEXT = {
  userId: "s1",
  organizationId: ORG_ID,
  orgRole: "owner",
  userRole: "superadmin",
  serviceMode: true,
  timezone: "Europe/Warsaw",
} as const;

export const MEMBER_CONTEXT = {
  userId: "m1",
  organizationId: ORG_ID,
  orgRole: "member",
  userRole: "user",
  serviceMode: false,
  timezone: "Europe/Warsaw",
} as const;

export const OWNER_CONTEXT = {
  userId: "o1",
  organizationId: ORG_ID,
  orgRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "Europe/Warsaw",
} as const;

export const SESSION_OF = {
  admin: { user: { id: "a1", role: "admin" }, session: {} },
  superadmin: { user: { id: "s1", role: "superadmin" }, session: {} },
  member: { user: { id: "m1", role: "user" }, session: {} },
  owner: { user: { id: "o1", role: "user" }, session: {} },
} as const;
