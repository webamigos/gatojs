import { describe, expect, it } from "vitest";
import en from "../en.json";
import pl from "../pl.json";

const english: Record<string, unknown> = en;
const polish: Record<string, unknown> = pl;

describe("users texts for the passwords-off mode", () => {
  it.each([
    [
      "dialog-invite-description-passwords-off",
      "Użytkownik zostanie dodany do bieżącej organizacji i dostanie mailem link do strony logowania.",
      "The user is added to the current organization and receives an email with a link to the sign-in page.",
    ],
    [
      "password-reset-note-passwords-off",
      "Użytkownik nie potrzebuje hasła: loguje się linkiem wysyłanym na swój adres e-mail.",
      "The user does not need a password: they sign in with a link sent to their email address.",
    ],
    [
      "toast-invited-passwords-off",
      "Zaproszenie wysłane. Użytkownik dostał mail z linkiem do strony logowania.",
      "Invitation sent. The user received an email with a link to the sign-in page.",
    ],
    [
      "toast-invite-mail-failed-passwords-off",
      "Zaproszenie utworzone, ale nie udało się wysłać maila. Użytkownik może zalogować się swoim adresem e-mail na stronie logowania.",
      "Invitation created, but the email could not be sent. The user can sign in with their email address on the sign-in page.",
    ],
  ])("has %s in Polish and English", (key, polishText, englishText) => {
    expect(polish[key]).toBe(polishText);
    expect(english[key]).toBe(englishText);
  });
});
