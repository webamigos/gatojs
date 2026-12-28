// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CORE_ERROR_CODES } from "../core-error-codes";

const ROOT = path.resolve(__dirname, "../../../../..");

function readJson(relative: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(ROOT, relative), "utf8"));
}

function errorsOf(messages: Record<string, unknown>): Record<string, unknown> {
  const errors = messages.errors;
  return typeof errors === "object" && errors !== null
    ? (errors as Record<string, unknown>)
    : {};
}

describe("core error codes", () => {
  it("lists exactly the eighteen core codes", () => {
    expect([...CORE_ERROR_CODES].sort()).toEqual([
      "core.already-archived",
      "core.archive-reason-required",
      "core.archive-reason-too-long",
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
      "core.not-archived",
      "core.record-changed",
      "core.record-not-found",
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
    [
      "en",
      "core.record-changed",
      "Somebody saved this record first. Your changes are not saved.",
    ],
    ["en", "core.record-not-found", "The record was not found"],
    [
      "pl",
      "core.record-changed",
      "Ktoś zapisał ten rekord wcześniej. Twoje zmiany nie są zapisane.",
    ],
    ["pl", "core.record-not-found", "Nie znaleziono rekordu"],
    ["en", "core.already-archived", "This record is already archived"],
    ["pl", "core.already-archived", "Ten rekord jest już w archiwum"],
    ["en", "core.not-archived", "This record is not archived"],
    ["pl", "core.not-archived", "Tego rekordu nie ma w archiwum"],
    ["en", "core.archive-reason-required", "Enter a reason for archiving"],
    ["pl", "core.archive-reason-required", "Podaj powód archiwizacji"],
    [
      "en",
      "core.archive-reason-too-long",
      "The reason for archiving can have at most 1,000 characters",
    ],
    [
      "pl",
      "core.archive-reason-too-long",
      "Powód archiwizacji może mieć najwyżej 1000 znaków",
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
