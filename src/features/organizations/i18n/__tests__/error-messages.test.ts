import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codeLists = import.meta.glob<Record<string, readonly string[]>>(
  "../../contracts/error-codes.ts",
  { eager: true },
);

function readErrors(locale: "pl" | "en"): Record<string, unknown> {
  const messages = JSON.parse(
    readFileSync(join(__dirname, "..", `${locale}.json`), "utf8"),
  ) as { errors?: Record<string, unknown> };
  return messages.errors ?? {};
}

const table: [string, string, string][] = [
  ["invitation-invalid", "Nieprawidłowe zaproszenie", "Invalid invitation"],
  [
    "sign-in-required",
    "Zaloguj się, aby przyjąć zaproszenie",
    "Sign in to accept the invitation",
  ],
  [
    "accept-failed",
    "Nie udało się przyjąć zaproszenia",
    "Could not accept the invitation",
  ],
  [
    "no-access",
    "Brak dostępu do organizacji",
    "You do not have access to this organization",
  ],
  [
    "timezone-failed",
    "Nie udało się zmienić strefy czasowej",
    "Could not change the time zone",
  ],
  [
    "timezone-denied",
    "Brak uprawnień do zmiany ustawień organizacji",
    "You do not have permission to change the organization settings",
  ],
  ["timezone-invalid", "Nieprawidłowa strefa czasowa", "Invalid time zone"],
];

describe("organizations error messages", () => {
  it.each(table)("%s reads %s in pl and %s in en", (key, pl, en) => {
    expect(readErrors("pl")[key]).toBe(pl);
    expect(readErrors("en")[key]).toBe(en);
  });

  it("the errors objects hold exactly the table keys in both locales", () => {
    const keys = table.map(([key]) => key).sort();

    expect(Object.keys(readErrors("pl")).sort()).toEqual(keys);
    expect(Object.keys(readErrors("en")).sort()).toEqual(keys);
  });

  it("contracts/error-codes.ts lists exactly the table codes", () => {
    const exported = Object.values(codeLists)[0];

    expect(exported).toBeDefined();
    expect([...(exported?.ORGANIZATIONS_ERROR_CODES ?? [])].sort()).toEqual(
      table.map(([key]) => `organizations.${key}`).sort(),
    );
  });
});
