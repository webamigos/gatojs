import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { WEBHOOKS_ERROR_CODES } from "../../contracts/error-codes";

function message(locale: "pl" | "en", key: string): unknown {
  const messages: unknown = JSON.parse(
    readFileSync(path.join(__dirname, "..", `${locale}.json`), "utf8"),
  );
  return key
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );
}

const MESSAGES: [string, string, string][] = [
  ["nav", "Webhooki", "Webhooks"],
  [
    "errors.invalid-url",
    "Podaj adres https:// do publicznego serwera.",
    "Enter an https:// address of a public server.",
  ],
  [
    "errors.host-not-allowed",
    "Ten adres nie jest dozwolony w tej aplikacji.",
    "This address is not allowed in this app.",
  ],
  [
    "errors.unknown-event",
    "Wybierz zdarzenia z listy.",
    "Choose events from the list.",
  ],
  [
    "errors.no-events",
    "Wybierz co najmniej jedno zdarzenie.",
    "Choose at least one event.",
  ],
  [
    "errors.limit-reached",
    "Organizacja może mieć najwyżej 10 endpointów.",
    "An organization can have at most 10 endpoints.",
  ],
  [
    "errors.endpoint-not-found",
    "Nie znaleziono endpointu.",
    "Endpoint not found.",
  ],
  [
    "errors.delivery-not-found",
    "Nie znaleziono dostawy.",
    "Delivery not found.",
  ],
  [
    "emails.endpoint-disabled.subject",
    "Webhook „{description}” został wyłączony",
    'Webhook "{description}" was disabled',
  ],
  [
    "emails.endpoint-disabled.body",
    "Od {days} dni nie udało się dostarczyć zdarzeń do {host}. Ostatni błąd: {error}. Sprawdź endpoint i włącz go ponownie.",
    "Events could not be delivered to {host} for {days} days. Last error: {error}. Check the endpoint and enable it again.",
  ],
  ["emails.endpoint-disabled.cta", "Otwórz endpoint", "Open the endpoint"],
  [
    "errors.rotation-pending",
    "Poprzedni sekret jest jeszcze ważny. Spróbuj po jego wygaśnięciu albo usuń endpoint i dodaj go ponownie.",
    "The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.",
  ],
  [
    "errors.failed",
    "Nie udało się zapisać zmian webhooka.",
    "The webhook change could not be saved.",
  ],
  [
    "audit.endpoint-created",
    "Dodano endpoint webhooka",
    "Webhook endpoint added",
  ],
  [
    "audit.endpoint-updated",
    "Zmieniono endpoint webhooka",
    "Webhook endpoint changed",
  ],
  [
    "audit.endpoint-enabled",
    "Włączono endpoint webhooka",
    "Webhook endpoint enabled",
  ],
  [
    "audit.endpoint-disabled",
    "Wyłączono endpoint webhooka",
    "Webhook endpoint disabled",
  ],
  [
    "audit.endpoint-auto-disabled",
    "Endpoint webhooka wyłączony automatycznie",
    "Webhook endpoint disabled automatically",
  ],
  [
    "audit.endpoint-deleted",
    "Usunięto endpoint webhooka",
    "Webhook endpoint deleted",
  ],
  [
    "audit.secret-rotated",
    "Wygenerowano nowy sekret webhooka",
    "Webhook secret rotated",
  ],
  [
    "audit.delivery-resent",
    "Ponownie wysłano zdarzenie webhooka",
    "Webhook delivery resent",
  ],
  [
    "audit.test-sent",
    "Wysłano testową wiadomość webhooka",
    "Webhook test message sent",
  ],
  ["permissions.manage", "Zarządzanie webhookami", "Manage webhooks"],
];

const PLANNED_PAGE_MESSAGES: [string, string, string][] = [
  ["title", "Webhooki", "Webhooks"],
  [
    "description",
    "Wysyłaj zdarzenia organizacji do innych systemów.",
    "Send organization events to other systems.",
  ],
  ["empty", "Nie dodano jeszcze żadnego endpointu.", "No endpoints yet."],
  ["add", "Dodaj endpoint", "Add endpoint"],
  ["field-url", "Adres URL", "URL"],
  ["field-description", "Opis", "Description"],
  ["field-events", "Zdarzenia", "Events"],
  ["secret-title", "Sekret do podpisywania", "Signing secret"],
  [
    "secret-once",
    "Skopiuj sekret teraz. Nie pokażemy go ponownie.",
    "Copy the secret now. It will not be shown again.",
  ],
  ["status-enabled", "Włączony", "Enabled"],
  ["status-disabled", "Wyłączony", "Disabled"],
  [
    "status-disabled-failures",
    "Wyłączony po powtarzających się błędach",
    "Disabled after repeated failures",
  ],
  [
    "status-disabled-gone",
    "Wyłączony: odbiorca zwrócił 410 Gone",
    "Disabled: the receiver answered 410 Gone",
  ],
  ["delivery-pending", "Oczekuje", "Pending"],
  ["delivery-succeeded", "Dostarczono", "Delivered"],
  ["delivery-failed", "Nie dostarczono", "Failed"],
  ["delivery-canceled", "Anulowano", "Canceled"],
  ["resend", "Wyślij ponownie", "Resend"],
  ["send-test", "Wyślij wiadomość testową", "Send test message"],
  ["rotate-secret", "Wygeneruj nowy sekret", "Rotate secret"],
  [
    "rotate-note",
    "Poprzedni sekret działa jeszcze przez 24 godziny.",
    "The previous secret keeps working for 24 hours.",
  ],
  ["enable", "Włącz", "Enable"],
  ["disable", "Wyłącz", "Disable"],
  ["delete", "Usuń endpoint", "Delete endpoint"],
  [
    "delete-confirm",
    "Usunąć endpoint i jego historię dostaw?",
    "Delete the endpoint and its delivery log?",
  ],
];

const PAGE_MESSAGES: [string, string, string][] = [
  ["edit-title", "Edytuj endpoint", "Edit endpoint"],
  ["events-unavailable", "Już niedostępne", "No longer available"],
  ["secret-copy", "Kopiuj sekret", "Copy secret"],
  ["secret-copied", "Skopiowano sekret", "Secret copied"],
  [
    "secret-copy-failed",
    "Nie udało się skopiować sekretu",
    "Could not copy the secret",
  ],
  ["secret-close", "Gotowe", "Done"],
  ["column-host", "Host", "Host"],
  ["column-status", "Status", "Status"],
  ["column-last-delivered", "Ostatnio dostarczono", "Last delivered"],
  ["column-event", "Zdarzenie", "Event"],
  ["column-attempts", "Próby", "Attempts"],
  ["column-status-code", "Kod odpowiedzi", "Status code"],
  ["column-time", "Czas", "Time"],
  ["column-attempt", "Próba", "Attempt"],
  ["column-duration", "Czas trwania", "Duration"],
  ["column-error", "Błąd", "Error"],
  ["column-response", "Odpowiedź serwera", "Server response"],
  ["never", "Nigdy", "Never"],
  ["deliveries-title", "Historia dostaw", "Delivery log"],
  ["deliveries-empty", "Nie ma jeszcze żadnych dostaw.", "No deliveries yet."],
  ["load-older", "Wczytaj starsze", "Load older"],
  ["details", "Szczegóły", "Details"],
  ["delivery-title", "Szczegóły dostawy", "Delivery details"],
  ["attempts-empty", "Nie było jeszcze żadnej próby.", "No attempts yet."],
  ["duration-ms", "{value} ms", "{value} ms"],
  ["saved", "Zapisano endpoint", "Endpoint saved"],
  ["enabled", "Włączono endpoint", "Endpoint enabled"],
  ["disabled", "Wyłączono endpoint", "Endpoint disabled"],
  ["deleted", "Usunięto endpoint", "Endpoint deleted"],
  [
    "test-queued",
    "Wiadomość testowa zostanie zaraz wysłana",
    "The test message will be sent shortly",
  ],
  [
    "resend-queued",
    "Zdarzenie zostanie zaraz wysłane ponownie",
    "The event will be sent again shortly",
  ],
  [
    "delivery-error.http-status",
    "Serwer odpowiedział kodem błędu.",
    "The server answered with an error status.",
  ],
  [
    "delivery-error.redirect",
    "Serwer odpowiedział przekierowaniem.",
    "The server answered with a redirect.",
  ],
  [
    "delivery-error.timeout",
    "Serwer nie odpowiedział na czas.",
    "The server did not answer in time.",
  ],
  [
    "delivery-error.connect",
    "Nie udało się połączyć.",
    "The connection failed.",
  ],
  [
    "delivery-error.tls",
    "Nie udało się nawiązać bezpiecznego połączenia (TLS).",
    "The secure connection (TLS) failed.",
  ],
  [
    "delivery-error.response-too-large",
    "Odpowiedź była za duża.",
    "The answer was too large.",
  ],
  [
    "delivery-error.unreachable-address",
    "Adres jest nieosiągalny.",
    "The address could not be reached.",
  ],
  [
    "delivery-error.secret-unreadable",
    "Nie udało się odczytać sekretu do podpisywania.",
    "The signing secret could not be read.",
  ],
  [
    "delivery-error.payload-too-large",
    "Zdarzenie było za duże, aby je wysłać.",
    "The event was too large to send.",
  ],
  ["delivery-error.unknown", "Nieznany błąd.", "Unknown error."],
];

describe("webhooks page messages", () => {
  it.each([...PLANNED_PAGE_MESSAGES, ...PAGE_MESSAGES])(
    "%s reads %s in pl and %s in en",
    (key, pl, en) => {
      expect(message("pl", key)).toBe(pl);
      expect(message("en", key)).toBe(en);
    },
  );
});

describe("webhooks page messages added after the manual pass", () => {
  function plTextNextTo(en: string): unknown {
    const messages = JSON.parse(
      readFileSync(path.join(__dirname, "..", "en.json"), "utf8"),
    ) as Record<string, unknown>;
    const key = Object.keys(messages).find((name) => messages[name] === en);
    return key === undefined ? `no key for: ${en}` : message("pl", key);
  }

  it.each([
    [
      "These events no longer exist and are not sent.",
      "Te zdarzenia już nie istnieją i nie są wysyłane.",
    ],
    [
      "You can't add an endpoint while you act as another user.",
      "Nie możesz dodać endpointu, gdy działasz jako inny użytkownik.",
    ],
    [
      "You can't rotate the secret while you act as another user.",
      "Nie możesz wygenerować nowego sekretu, gdy działasz jako inny użytkownik.",
    ],
  ])("%s reads %s in pl", (en, pl) => {
    expect(plTextNextTo(en)).toBe(pl);
  });
});

describe("webhooks messages", () => {
  it.each(MESSAGES)("%s reads %s in pl and %s in en", (key, pl, en) => {
    expect(message("pl", key)).toBe(pl);
    expect(message("en", key)).toBe(en);
  });
});

describe("webhooks messages of a refused manual delivery", () => {
  it("tell the user to enable a disabled endpoint first", () => {
    expect(message("en", "errors.endpoint-disabled")).toMatch(
      /enable the endpoint first/i,
    );
    expect(message("pl", "errors.endpoint-disabled")).toMatch(
      /najpierw włącz endpoint/i,
    );
  });

  it("name the limit of manual deliveries in both languages", () => {
    const pl = message("pl", "errors.too-many-manual-deliveries");
    const en = message("en", "errors.too-many-manual-deliveries");

    expect(pl).toEqual(expect.stringMatching(/\S \S/));
    expect(en).toEqual(expect.stringMatching(/\S \S/));
    expect(pl).not.toBe(en);
  });
});

describe("webhooks error codes", () => {
  it.each([
    "webhooks.invalid-url",
    "webhooks.host-not-allowed",
    "webhooks.unknown-event",
    "webhooks.no-events",
    "webhooks.limit-reached",
    "webhooks.endpoint-not-found",
    "webhooks.rotation-pending",
    "webhooks.delivery-not-found",
    "webhooks.endpoint-disabled",
    "webhooks.too-many-manual-deliveries",
    "webhooks.failed",
  ])("contracts/error-codes.ts lists %s", (code) => {
    expect(WEBHOOKS_ERROR_CODES).toContain(code);
  });
});
