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
  [
    "password-change-failed",
    "Nie udało się zmienić hasła. Sprawdź aktualne hasło.",
    "Could not change the password. Check your current password.",
  ],
  [
    "password-sign-in-disabled",
    "Logowanie hasłem jest wyłączone. Użyj linku do logowania.",
    "Password sign-in is turned off. Use a sign-in link.",
  ],
];

describe("auth error messages", () => {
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
    expect([...(exported?.AUTH_ERROR_CODES ?? [])].sort()).toEqual(
      table.map(([key]) => `auth.${key}`).sort(),
    );
  });
});
