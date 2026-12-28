import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { modules } from "@/modules.data.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { TenantScopeError } from "@/shared/lib/tenant-scope";
import { guardTenantQuery } from "@/shared/lib/tenant-scope/tenant-scope-extension";
import workflowsModule from "../module";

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
  it("has no navigation and no routes, and names its audit actions", () => {
    expect(workflowsModule).toMatchObject({
      key: "workflows",
      nav: [],
      routePrefixes: [],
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
