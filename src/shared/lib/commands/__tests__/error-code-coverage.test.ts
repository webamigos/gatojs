// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CORE_ERROR_CODES } from "../core-error-codes";

const ROOT = path.resolve(__dirname, "../../../../..");

const moduleCodeLists = import.meta.glob<Record<string, unknown>>(
  "/src/features/*/contracts/error-codes.ts",
  { eager: true },
);

function readJson(relative: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(ROOT, relative), "utf8"));
}

function errorsOf(messages: Record<string, unknown>): Record<string, unknown> {
  const errors = messages.errors;
  return typeof errors === "object" && errors !== null
    ? (errors as Record<string, unknown>)
    : {};
}

function codeListsOf(exported: Record<string, unknown>): (readonly string[])[] {
  return Object.entries(exported)
    .filter(([name]) => name.endsWith("_ERROR_CODES"))
    .map(([, value]) => value as readonly string[]);
}

describe("core error codes", () => {
  it("lists exactly the twelve core codes", () => {
    expect([...CORE_ERROR_CODES].sort()).toEqual([
      "core.denied",
      "core.external-bad-response",
      "core.external-busy",
      "core.external-conflict",
      "core.external-not-found",
      "core.external-rejected",
      "core.external-timeout",
      "core.external-unavailable",
      "core.impersonation-blocked",
      "core.invalid-input",
      "core.service-mode-confirmation-required",
      "core.session-expired",
    ]);
  });

  it.each([
    ["en", "core.denied", "You do not have permission"],
    [
      "en",
      "core.impersonation-blocked",
      "This action is not available while you act as another user. Return to your own account first.",
    ],
    ["en", "core.invalid-input", "Invalid data"],
    [
      "en",
      "core.service-mode-confirmation-required",
      "Confirm the change in service mode",
    ],
    ["en", "core.session-expired", "Your session has expired. Sign in again."],
    ["pl", "core.denied", "Brak uprawnień"],
    [
      "pl",
      "core.impersonation-blocked",
      "Ta czynność jest niedostępna, gdy działasz jako inny użytkownik. Wróć najpierw do własnego konta.",
    ],
    ["pl", "core.invalid-input", "Nieprawidłowe dane"],
    [
      "pl",
      "core.service-mode-confirmation-required",
      "Potwierdź zmianę w trybie serwisowym",
    ],
    ["pl", "core.session-expired", "Sesja wygasła. Zaloguj się ponownie."],
    [
      "en",
      "core.external-unavailable",
      "The service is not available right now. Try again in a moment.",
    ],
    [
      "en",
      "core.external-timeout",
      "The service did not respond in time. Try again.",
    ],
    ["en", "core.external-busy", "The service is busy. Try again in a moment."],
    ["en", "core.external-not-found", "The item was not found."],
    [
      "en",
      "core.external-conflict",
      "The data has changed. Refresh the page and try again.",
    ],
    ["en", "core.external-rejected", "The service rejected the request."],
    [
      "en",
      "core.external-bad-response",
      "The service returned an unexpected response.",
    ],
    [
      "pl",
      "core.external-unavailable",
      "Usługa jest teraz niedostępna. Spróbuj ponownie za chwilę.",
    ],
    [
      "pl",
      "core.external-timeout",
      "Usługa nie odpowiedziała na czas. Spróbuj ponownie.",
    ],
    [
      "pl",
      "core.external-busy",
      "Usługa jest przeciążona. Spróbuj ponownie za chwilę.",
    ],
    ["pl", "core.external-not-found", "Nie znaleziono elementu."],
    [
      "pl",
      "core.external-conflict",
      "Dane się zmieniły. Odśwież stronę i spróbuj ponownie.",
    ],
    ["pl", "core.external-rejected", "Usługa odrzuciła żądanie."],
    [
      "pl",
      "core.external-bad-response",
      "Usługa zwróciła nieoczekiwaną odpowiedź.",
    ],
  ])("%s message of %s is %s", (locale, code, text) => {
    const core = readJson(`src/app/messages/${locale}.json`).core as Record<
      string,
      unknown
    >;

    expect(errorsOf(core)[code.slice("core.".length)]).toBe(text);
  });

  it.each(["en", "pl"])(
    "every core code has an errors message in %s",
    (locale) => {
      const core = readJson(`src/app/messages/${locale}.json`).core as Record<
        string,
        unknown
      >;

      for (const code of CORE_ERROR_CODES) {
        expect(errorsOf(core)).toHaveProperty([code.slice("core.".length)]);
      }
    },
  );

  it("contains only core-prefixed codes", () => {
    for (const code of CORE_ERROR_CODES) {
      expect(code).toMatch(/^core\.[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
    }
  });
});

describe("module error code lists", () => {
  it.each(Object.entries(moduleCodeLists))(
    "%s has own-prefixed codes with messages in both locales",
    (file, exported) => {
      const owner = file.split("/")[3];
      for (const list of codeListsOf(exported)) {
        for (const code of list) {
          expect(code).toMatch(
            new RegExp(`^${owner}\\.[a-z][a-z0-9]*(-[a-z0-9]+)*$`),
          );
          for (const locale of ["en", "pl"]) {
            const messages = readJson(
              `src/features/${owner}/i18n/${locale}.json`,
            );
            expect(errorsOf(messages)).toHaveProperty([
              code.slice(owner.length + 1),
            ]);
          }
        }
      }
    },
  );
});
