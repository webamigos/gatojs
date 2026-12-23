type Locale = "pl" | "en";

export const translationState: {
  locale: Locale;
  reject: boolean;
  rejectLocale: boolean;
} = {
  locale: "pl",
  reject: false,
  rejectLocale: false,
};

const TABLES: Record<Locale, Record<string, Record<string, string>>> = {
  pl: {
    core: {
      "errors.service-mode-confirmation-required":
        "Potwierdź zmianę w trybie serwisowym",
      "errors.session-expired": "Sesja wygasła. Zaloguj się ponownie.",
      "errors.denied": "Brak uprawnień",
      "errors.invalid-input": "Nieprawidłowe dane",
      "errors.impersonation-blocked":
        "Ta czynność jest niedostępna, gdy działasz jako inny użytkownik. Wróć najpierw do własnego konta.",
    },
    auth: {
      "errors.password-sign-in-disabled":
        "Logowanie hasłem jest wyłączone. Użyj linku do logowania.",
    },
    users: {
      "errors.invite-failed": "Nie udało się zaprosić użytkownika",
      "errors.invite-email-exists": "Użytkownik z tym adresem już istnieje",
      "errors.ban-failed": "Nie udało się zawiesić konta",
      "errors.unban-failed": "Nie udało się odwiesić konta",
      "errors.send-reset-failed": "Nie udało się wysłać linku do resetu hasła",
      "errors.revoke-failed": "Nie udało się unieważnić sesji",
      "errors.reset-two-factor-failed":
        "Nie udało się zresetować uwierzytelniania dwuskładnikowego",
      "errors.two-factor-not-enabled":
        "To konto nie ma włączonego uwierzytelniania dwuskładnikowego",
      "errors.reason-required": "Podaj powód",
      "errors.reason-too-long": "Powód może mieć najwyżej 500 znaków",
      "errors.impersonation-start-failed":
        "Nie udało się zalogować jako ten użytkownik",
      "errors.impersonation-no-organization":
        "To konto nie należy do żadnej organizacji, więc nie można się pod nie podszyć",
      "errors.impersonating": "Zakończ podszywanie się, aby zarządzać kontami",
      "errors.user-not-found": "Nie znaleziono użytkownika",
      "errors.self": "Nie możesz wykonać tej akcji na własnym koncie",
      "errors.superadmin-target":
        "Konto serwisowe może zmieniać tylko superadmin",
      "errors.already-suspended": "Konto jest już zawieszone",
      "errors.not-suspended": "Konto nie jest zawieszone",
      "errors.last-admin":
        "Nie możesz zawiesić, zdegradować ani usunąć ostatniego aktywnego administratora",
      "errors.set-role-failed": "Nie udało się zmienić roli",
      "errors.remove-failed": "Nie udało się usunąć użytkownika",
      "errors.last-owner":
        "Nie możesz usunąć jedynego właściciela organizacji. Przekaż własność lub usuń organizację",
    },
  },
  en: {
    core: {
      "errors.service-mode-confirmation-required":
        "Confirm the change in service mode",
      "errors.session-expired": "Your session has expired. Sign in again.",
      "errors.denied": "You do not have permission",
      "errors.invalid-input": "Invalid data",
      "errors.impersonation-blocked":
        "This action is not available while you act as another user. Return to your own account first.",
    },
    auth: {
      "errors.password-sign-in-disabled":
        "Password sign-in is turned off. Use a sign-in link.",
    },
    users: {
      "errors.invite-failed": "Could not invite the user",
      "errors.invite-email-exists": "A user with this address already exists",
      "errors.ban-failed": "Could not suspend the account",
      "errors.unban-failed": "Could not restore the account",
      "errors.send-reset-failed": "Could not send the password reset link",
      "errors.revoke-failed": "Could not revoke the sessions",
      "errors.reset-two-factor-failed":
        "Could not reset two-factor authentication",
      "errors.two-factor-not-enabled":
        "Two-factor authentication is not on for this account",
      "errors.reason-required": "Enter a reason",
      "errors.reason-too-long": "The reason can have at most 500 characters",
      "errors.impersonation-start-failed": "Could not sign in as this user",
      "errors.impersonation-no-organization":
        "This account has no organization, so you cannot sign in as it",
      "errors.impersonating": "End impersonation to manage accounts",
      "errors.user-not-found": "User not found",
      "errors.self": "You cannot do this to your own account",
      "errors.superadmin-target":
        "Only a superadmin can change a service account",
      "errors.already-suspended": "The account is already suspended",
      "errors.not-suspended": "The account is not suspended",
      "errors.last-admin":
        "You cannot suspend, demote or remove the last active administrator",
      "errors.set-role-failed": "Could not change the role",
      "errors.remove-failed": "Could not remove the user",
      "errors.last-owner":
        "You cannot remove the only owner of an organization. Transfer ownership or delete the organization first",
    },
  },
};

export const translationCalls: string[] = [];

export const nextIntlServerDouble = {
  getLocale: async () => {
    if (translationState.rejectLocale) {
      throw new Error("locale lookup failed");
    }
    return translationState.locale;
  },
  getTranslations: async (namespace: string) => {
    translationCalls.push(namespace);
    if (translationState.reject) {
      throw new Error("translations unavailable");
    }
    const table = TABLES[translationState.locale][namespace] ?? {};
    return Object.assign((key: string) => table[key] ?? `${namespace}.${key}`, {
      has: (key: string) => key in table,
    });
  },
};
