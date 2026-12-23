import { describe, expect, it } from "vitest";
import en from "../en.json";
import pl from "../pl.json";

describe("the shipped messages of the activity page", () => {
  it("are these in English", () => {
    expect(en).toMatchObject({
      "column-calls": "Calls (24 h)",
      limited: "Limited",
      activity: "Activity",
      "activity-title": "Activity: {name}",
      "deleted-key": "Deleted key",
      "activity-description":
        "Limit: {limit} calls per minute. Entries are kept for {days, plural, one {# day} other {# days}}.",
      "activity-empty": "No calls in this period.",
      "back-to-keys": "Back to API keys",
      "load-older": "Load older",
      "column-time": "Time",
      "column-operation": "Operation",
      "column-method": "Method",
      "column-outcome": "Outcome",
      "column-http-status": "HTTP status",
      "column-duration": "Duration",
      "filter-outcome": "Filter by outcome",
      "filter-all": "All outcomes",
      "outcome-ok": "OK",
      "outcome-failed": "Failed",
      "outcome-denied": "Denied",
      "outcome-invalid_input": "Invalid input",
      "outcome-mutation_denied": "Change denied",
      "outcome-rate_limited": "Over the limit",
      "outcome-error": "Error",
      "reason-revoked": "revoked key",
      "reason-expired": "expired key",
      "reason-scope": "missing scope",
    });
  });

  it("are these in Polish", () => {
    expect(pl).toMatchObject({
      "column-calls": "Wywołania (24 h)",
      limited: "Ograniczony",
      activity: "Aktywność",
      "activity-title": "Aktywność: {name}",
      "deleted-key": "Usunięty klucz",
      "activity-description":
        "Limit wywołań na minutę: {limit}. Wpisy przechowujemy przez {days, plural, one {# dzień} few {# dni} many {# dni} other {# dnia}}.",
      "activity-empty": "Brak wywołań w tym okresie.",
      "back-to-keys": "Wróć do kluczy API",
      "load-older": "Wczytaj starsze",
      "column-time": "Czas",
      "column-operation": "Operacja",
      "column-method": "Metoda",
      "column-outcome": "Wynik",
      "column-http-status": "Status HTTP",
      "column-duration": "Czas trwania",
      "filter-outcome": "Filtruj według wyniku",
      "filter-all": "Wszystkie wyniki",
      "outcome-ok": "OK",
      "outcome-failed": "Niepowodzenie",
      "outcome-denied": "Odmowa",
      "outcome-invalid_input": "Błędne dane",
      "outcome-mutation_denied": "Odmowa zmiany",
      "outcome-rate_limited": "Przekroczony limit",
      "outcome-error": "Błąd",
      "reason-revoked": "klucz unieważniony",
      "reason-expired": "klucz wygasły",
      "reason-scope": "brak zakresu",
    });
  });
});
