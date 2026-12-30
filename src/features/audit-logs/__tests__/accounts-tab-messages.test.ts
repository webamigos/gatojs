import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";

const MESSAGES = [
  ["tab-organization", "Organizacja", "Organization"],
  ["tab-accounts", "Konta", "Accounts"],
  [
    "accounts-description",
    "Zmiany kont użytkowników w całej aplikacji. Widoczne dla administratorów globalnych.",
    "Changes to user accounts across the app. Visible to global administrators.",
  ],
  ["accounts-empty", "Brak zmian kont", "No account changes yet"],
  ["col-subject", "Użytkownik", "User"],
  ["detail-fields", "Zmienione pola", "Changed fields"],
  ["password-method-change", "Zmiana hasła", "Password change"],
  ["password-method-reset", "Link resetujący", "Reset link"],
] as const;

describe("messages of the accounts tab", () => {
  it.each(MESSAGES)("%s reads %s in pl", (key, inPolish) => {
    expect(pl).toHaveProperty(key, inPolish);
  });

  it.each(MESSAGES)(
    "%s reads in en as declared (pl: %s): %s",
    (key, _pl, inEnglish) => {
      expect(en).toHaveProperty(key, inEnglish);
    },
  );
});

describe("messages of the audit log filters", () => {
  it.each(["filter-from", "filter-to"])(
    "%s is gone from en and pl, because the shared field has its own texts",
    (key) => {
      expect(en).not.toHaveProperty([key]);
      expect(pl).not.toHaveProperty([key]);
    },
  );
});
