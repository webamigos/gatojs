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
  it("has no navigation and no routes, and names its audit action", () => {
    expect(workflowsModule).toMatchObject({
      key: "workflows",
      nav: [],
      routePrefixes: [],
      auditActions: [
        {
          action: "workflow.status_changed",
          labelKey: "action-status-changed",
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
    });
  });

  it("refuses to read the history without an organization", async () => {
    const query = vi.fn(async () => []);

    await expect(
      guardTenantQuery({
        model: "StatusChange",
        operation: "findMany",
        args: { where: { workflow: "requests.request" } },
        query,
      }),
    ).rejects.toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
  });
});
