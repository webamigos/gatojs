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
