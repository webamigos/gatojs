import { describe, expect, it } from "vitest";
import extensionPoints from "../extension-points.json";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import auditLogsModule from "../module";

describe("the export of the audit log", () => {
  it("has a permission for the owner and the admin", () => {
    expect(auditLogsModule.permissions).toEqual({
      "audit-logs.export": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-export",
      },
    });
  });

  it("has its permission among the extension points", () => {
    expect(extensionPoints).toHaveProperty(
      ["permissions", "audit-logs.export", "description"],
      expect.stringMatching(/\S/),
    );
  });

  it.each([
    ["permission-export", "Export the audit log", "Eksport dziennika zdarzeń"],
    ["export-entries", "Audit log", "Dziennik zdarzeń"],
    ["export-entries-created-at", "Date", "Data"],
    ["export-entries-action", "Action", "Akcja"],
    ["export-entries-entity-type", "Entity", "Obiekt"],
    ["export-entries-entity-id", "Entity ID", "ID obiektu"],
    ["export-entries-actor", "Actor", "Kto"],
    ["export-entries-actor-email", "Email of the actor", "E-mail osoby"],
    ["export-entries-impersonator", "Acting for them", "Działa za tę osobę"],
    ["export-entries-channel", "Channel", "Kanał"],
    ["export-entries-service-mode", "Service mode", "Tryb serwisowy"],
  ])("has the text %s: %s, %s", (key, inEnglish, inPolish) => {
    expect(en).toHaveProperty([key], inEnglish);
    expect(pl).toHaveProperty([key], inPolish);
  });
});
