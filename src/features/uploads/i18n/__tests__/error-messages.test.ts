import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface ModuleLocale {
  errors?: Record<string, unknown>;
}

const codeLists = import.meta.glob<Record<string, readonly string[]>>(
  "../../contracts/error-codes.ts",
  { eager: true },
);

function readErrors(locale: "pl" | "en"): Record<string, unknown> {
  const messages = JSON.parse(
    readFileSync(join(__dirname, "..", `${locale}.json`), "utf8"),
  ) as ModuleLocale;
  return messages.errors ?? {};
}

const table: [string, string, string][] = [
  ["delete-failed", "Nie udało się usunąć pliku", "Could not delete the file"],
  [
    "delete-denied",
    "Brak uprawnień do usunięcia pliku",
    "You do not have permission to delete this file",
  ],
];

const routeTable: [string, string, string][] = [
  [
    "unknown_purpose",
    "Nieznany cel przesyłania pliku",
    "Unknown upload purpose",
  ],
];

describe("uploads error messages", () => {
  it.each(table)("%s reads %s in pl and %s in en", (key, pl, en) => {
    expect(readErrors("pl")[key]).toBe(pl);
    expect(readErrors("en")[key]).toBe(en);
  });

  it.each(routeTable)(
    "route error code %s reads %s in pl and %s in en",
    (key, pl, en) => {
      expect(readErrors("pl")[key]).toBe(pl);
      expect(readErrors("en")[key]).toBe(en);
    },
  );

  it("the errors objects hold exactly the command and route keys in both locales", () => {
    const keys = [...table, ...routeTable].map(([key]) => key).sort();

    expect(Object.keys(readErrors("pl")).sort()).toEqual(keys);
    expect(Object.keys(readErrors("en")).sort()).toEqual(keys);
  });

  it("contracts/error-codes.ts lists exactly the table codes", () => {
    const exported = Object.values(codeLists)[0];

    expect(exported).toBeDefined();
    expect([...(exported?.UPLOADS_ERROR_CODES ?? [])].sort()).toEqual(
      table.map(([key]) => `uploads.${key}`).sort(),
    );
  });
});
