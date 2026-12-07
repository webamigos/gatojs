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
    "name-invalid",
    "Podaj imię i nazwisko (od 1 do 100 znaków).",
    "Enter your full name (1 to 100 characters).",
  ],
  [
    "name-save-failed",
    "Nie udało się zapisać imienia i nazwiska.",
    "Could not save your name.",
  ],
];

describe("account error messages", () => {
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
    expect([...(exported?.ACCOUNT_ERROR_CODES ?? [])].sort()).toEqual(
      table.map(([key]) => `account.${key}`).sort(),
    );
  });
});
