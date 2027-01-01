import { describe, expect, it } from "vitest";
import extensionPoints from "../extension-points.json";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import organizationsModule from "../module";

describe("the export of the members", () => {
  it("has a permission for the owner and the admin", () => {
    expect(
      organizationsModule.permissions?.["organizations.export-members"],
    ).toEqual({
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-export-members",
    });
  });

  it("has its permission among the extension points", () => {
    expect(extensionPoints).toHaveProperty(
      ["permissions", "organizations.export-members", "description"],
      expect.stringMatching(/\S/),
    );
  });

  it.each([
    [
      "permission-export-members",
      "Export the list of members",
      "Eksport listy członków",
    ],
    ["export-members", "Members", "Członkowie"],
    ["export-members-name", "Name", "Imię i nazwisko"],
    ["export-members-email", "Email", "E-mail"],
    ["export-members-role", "Role", "Rola"],
    ["export-members-status", "Status", "Status"],
    ["export-members-joined-at", "Joined", "Dołączono"],
  ])("has the text %s: %s, %s", (key, inEnglish, inPolish) => {
    expect(en).toHaveProperty([key], inEnglish);
    expect(pl).toHaveProperty([key], inPolish);
  });
});
