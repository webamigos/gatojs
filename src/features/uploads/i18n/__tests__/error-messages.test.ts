import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface ModuleLocale {
  [key: string]: unknown;
  errors?: Record<string, unknown>;
}

const codeLists = import.meta.glob<Record<string, readonly string[]>>(
  "../../contracts/error-codes.ts",
  { eager: true },
);

function readMessages(locale: "pl" | "en"): ModuleLocale {
  return JSON.parse(
    readFileSync(join(__dirname, "..", `${locale}.json`), "utf8"),
  ) as ModuleLocale;
}

function readErrors(locale: "pl" | "en"): Record<string, unknown> {
  return readMessages(locale).errors ?? {};
}

const table: [string, string, string][] = [
  ["delete-failed", "Nie udało się usunąć pliku", "Could not delete the file"],
  [
    "delete-denied",
    "Brak uprawnień do usunięcia pliku",
    "You do not have permission to delete this file",
  ],
  ["not-found", "Nie znaleziono pliku", "The file was not found"],
  [
    "invalid-input",
    "Nieprawidłowe dane pliku",
    "The details of the file are not valid",
  ],
  [
    "unknown-purpose",
    "Nieznany cel przesyłania pliku",
    "Unknown upload purpose",
  ],
  ["empty", "Plik jest pusty", "The file is empty"],
  ["too-large", "Plik jest za duży", "File is too large"],
  ["unsupported-type", "Nieobsługiwany typ pliku", "Unsupported file type"],
  [
    "invalid-image",
    "Nie można odczytać tego obrazu",
    "This image cannot be read",
  ],
  [
    "incomplete",
    "Plik nie dotarł w całości",
    "The file did not arrive completely",
  ],
  ["exists", "Ten plik jest już zapisany", "This file is already saved"],
  [
    "resize-unavailable",
    "Tu nie można zmniejszyć obrazu",
    "An image cannot be resized here",
  ],
  ["storage-failed", "Nie udało się zapisać pliku", "Could not save the file"],
];

const routeTable: [string, string, string][] = [
  [
    "unknown_purpose",
    "Nieznany cel przesyłania pliku",
    "Unknown upload purpose",
  ],
];

describe("uploads messages of a running upload", () => {
  it.each([
    ["progress", "Wysłano {percent}%", "{percent}% sent"],
    ["cancel", "Przerwij wysyłanie", "Cancel upload"],
    [
      "error-too-slow",
      "Połączenie jest zbyt wolne dla tego pliku. Spróbuj z szybszego łącza.",
      "Your connection is too slow for this file. Try again on a faster one.",
    ],
  ])("%s reads %s in pl and %s in en", (key, pl, en) => {
    expect(readMessages("pl")[key]).toBe(pl);
    expect(readMessages("en")[key]).toBe(en);
  });
});

describe("uploads messages of the upload field", () => {
  it.each([
    ["file-label", "Wybierz plik", "Choose a file"],
    ["saving", "Zapisuję…", "Saving…"],
    [
      "error-not-allowed-type",
      "To nie jest plik dozwolonego typu ({types}). Sama zmiana rozszerzenia nie wystarczy.",
      "This is not a file of an allowed type ({types}). A changed extension is not enough.",
    ],
  ])("%s reads %s in pl and %s in en", (key, pl, en) => {
    expect(readMessages("pl")[key]).toBe(pl);
    expect(readMessages("en")[key]).toBe(en);
  });
});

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
