import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { modules } from "@/modules.data.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { TenantScopeError } from "@/shared/lib/tenant-scope";
import { guardTenantQuery } from "@/shared/lib/tenant-scope/tenant-scope-extension";
import extensionPoints from "../extension-points.json";
import workflowsModule from "../module";

const listed = {
  stability: "experimental",
  description: expect.stringMatching(/\S/),
};

const registry: readonly ModuleDef[] = modules;

function messages(locale: "pl" | "en"): unknown {
  return JSON.parse(
    readFileSync(
      path.join(import.meta.dirname, "..", "i18n", `${locale}.json`),
      "utf8",
    ),
  );
}

describe("the workflows module", () => {
  it("owns the waiting page without a link in the menu, and names its audit actions", () => {
    expect(workflowsModule).toMatchObject({
      key: "workflows",
      nav: [],
      routePrefixes: ["/waiting"],
      commands: ["workflows.set-waiting-mail"],
      auditActions: [
        {
          action: "workflow.status_changed",
          labelKey: "action-status-changed",
        },
        {
          action: "workflow.approval_recorded",
          labelKey: "action-approval-recorded",
        },
      ],
    });
  });

  it("is in the generated registry", () => {
    expect(registry.filter(({ key }) => key === "workflows")).toHaveLength(1);
  });

  it("has its texts in Polish", () => {
    expect(messages("pl")).toMatchObject({
      errors: {
        "record-not-found": "Nie znaleziono rekordu",
        "status-changed":
          "Status zmienił się w międzyczasie. Sprawdź go i spróbuj ponownie",
        "transition-not-allowed":
          "Tej zmiany nie można wykonać w obecnym statusie",
        "reason-required": "Podaj powód",
        "already-approved": "Już to zatwierdzono z Twojego konta",
        "approval-not-needed": "Twoje zatwierdzenie nie jest tu potrzebne",
        "record-changed":
          "Rekord zmienił się w międzyczasie. Sprawdź go i spróbuj ponownie",
        "mail-setting-failed": "Nie udało się zapisać ustawienia",
        "mail-setting-members-only":
          "Ten e-mail dostają tylko członkowie tej organizacji",
        "input-invalid": "Sprawdź wprowadzone dane",
        "input-too-large": "Wprowadzone dane są za długie",
      },
      "change-status": "Zmień status",
      "toast-changed": "Status zmieniony",
      "reason-label": "Powód",
      "history-empty": "Brak historii",
      "history-created": "Utworzono",
      "history-limited": "Pokazano ostatnie 100 zmian",
      "actor-system": "System",
      "actor-deleted": "Usunięte konto",
      "support-badge": "Wsparcie",
      "action-status-changed": "Zmiana statusu",
      "action-approval-recorded": "Zapisano zatwierdzenie",
      "approval-progress": "{given} z {needed}",
      "toast-approval-saved":
        "Zatwierdzenie zapisane. Muszą zatwierdzić jeszcze inne osoby",
      "history-approval": "Zatwierdzenie: {transition}",
      "waiting-title": "Czeka na mnie",
      "waiting-empty": "Nic na Ciebie nie czeka",
      "waiting-kind": "Rodzaj",
      "waiting-record": "Rekord",
      "waiting-status": "Status",
      "waiting-since": "Czeka od",
      "waiting-limited": "Pokazano najstarsze rekordy. Może być ich więcej",
      "waiting-mail": "Wysyłaj mi e-mail, gdy czeka coś nowego",
      emails: {
        "waiting-digest": {
          "subject-limited": "Rekordy czekają na Ciebie",
          intro: "Te rekordy czekają na Twoją decyzję:",
          "turn-off": "Ten e-mail możesz wyłączyć u góry listy.",
          more: "i jeszcze {count}",
          "more-limited": "Może być ich więcej",
          incomplete:
            "Części rekordów nie udało się wczytać. Otwórz listę, aby sprawdzić.",
          cta: "Otwórz listę",
        },
      },
    });
  });

  it("has its texts in English", () => {
    expect(messages("en")).toMatchObject({
      errors: {
        "record-not-found": "The record was not found",
        "status-changed":
          "The status has changed in the meantime. Check it and try again",
        "transition-not-allowed":
          "This change is not possible in the current status",
        "reason-required": "Enter a reason",
        "already-approved": "You have already approved this",
        "approval-not-needed": "Your approval is not needed here",
        "record-changed":
          "The record has changed in the meantime. Check it and try again",
        "mail-setting-failed": "The setting could not be saved",
        "mail-setting-members-only":
          "Only members of this organization get this e-mail",
        "input-invalid": "Check the entered data",
        "input-too-large": "The entered data is too long",
      },
      "change-status": "Change status",
      "toast-changed": "Status changed",
      "reason-label": "Reason",
      "history-empty": "No history yet",
      "history-created": "Created",
      "history-limited": "The last 100 changes are shown",
      "actor-system": "System",
      "actor-deleted": "Deleted account",
      "support-badge": "Support",
      "action-status-changed": "Status changed",
      "action-approval-recorded": "Approval recorded",
      "approval-progress": "{given} of {needed}",
      "toast-approval-saved": "Approval saved. Others still have to approve",
      "history-approval": "Approval given: {transition}",
      "waiting-title": "Waiting for me",
      "waiting-empty": "Nothing is waiting for you",
      "waiting-kind": "Type",
      "waiting-record": "Record",
      "waiting-status": "Status",
      "waiting-since": "Waiting since",
      "waiting-limited": "The oldest records are shown. There may be more",
      "waiting-mail": "E-mail me when something new is waiting",
      emails: {
        "waiting-digest": {
          "subject-limited": "Records are waiting for you",
          intro: "These records are waiting for your decision:",
          "turn-off": "You can turn this e-mail off at the top of the list.",
          more: "and {count} more",
          "more-limited": "There may be more",
          incomplete:
            "Some records could not be loaded. Open the list to check.",
          cta: "Open the list",
        },
      },
    });
  });

  it("lists its command, event, jobs, schedules and mail as extension points", () => {
    expect(extensionPoints).toMatchObject({
      commands: { "workflows.set-waiting-mail": listed },
      events: { "workflows.waiting-mail-changed": listed },
      jobs: {
        "workflows.waiting-digest": listed,
        "workflows.expire": listed,
      },
      schedules: {
        "workflows.waiting-digest-daily": listed,
        "workflows.expire-overdue": listed,
      },
      emails: { "workflows.waiting-digest": listed },
    });
  });

  it("refuses to read the history without an organization", async () => {
    const query = vi.fn(async () => []);

    await expect(
      guardTenantQuery({
        model: "StatusChange",
        operation: "findMany",
        args: { where: { workflow: "requests.sample" } },
        query,
      }),
    ).rejects.toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
  });
});
