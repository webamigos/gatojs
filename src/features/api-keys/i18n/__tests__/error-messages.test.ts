import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface ApiKeysLocale {
  errors?: Record<string, unknown>;
}

const codeLists = import.meta.glob<Record<string, readonly string[]>>(
  "../../contracts/error-codes.ts",
  { eager: true },
);

function readErrors(locale: "pl" | "en"): Record<string, unknown> {
  const messages = JSON.parse(
    readFileSync(join(__dirname, "..", `${locale}.json`), "utf8"),
  ) as ApiKeysLocale;
  return messages.errors ?? {};
}

const table: [string, string, string][] = [
  [
    "create-failed",
    "Nie udało się utworzyć klucza",
    "Could not create the key",
  ],
  [
    "limit-reached",
    "Osiągnięto limit 10 aktywnych kluczy",
    "The limit of 10 active keys has been reached",
  ],
  [
    "revoke-failed",
    "Nie udało się unieważnić klucza",
    "Could not revoke the key",
  ],
  ["delete-failed", "Nie udało się usunąć klucza", "Could not delete the key"],
  ["key-not-found", "Nie znaleziono klucza", "Key not found"],
  [
    "expiry-out-of-range",
    "Wybierz datę wygaśnięcia od dziś do 5 lat od dziś",
    "Choose an expiry date from today up to 5 years from today",
  ],
];

describe("api-keys error messages", () => {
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
    expect([...(exported?.API_KEYS_ERROR_CODES ?? [])].sort()).toEqual(
      table.map(([key]) => `api-keys.${key}`).sort(),
    );
  });
});
