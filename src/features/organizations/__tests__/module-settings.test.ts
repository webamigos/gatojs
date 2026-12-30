import { describe, expect, it } from "vitest";
import extensionPoints from "../extension-points.json";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import organizationsModule from "../module";
import { slotDefinitions } from "../slots";
import { moduleForPath } from "@/shared/lib/auth/permissions";

const SETTINGS_KEYS = [
  "nav-settings",
  "permission-manage-settings",
  "settings-title",
  "settings-description",
  "timezone-label",
  "timezone-description",
  "timezone-app-default",
  "timezone-save",
  "timezone-saving",
  "toast-timezone-saved",
];

type Catalog = Record<
  string,
  Record<string, { stability: string; description: string }> | undefined
>;

const catalog = extensionPoints as unknown as Catalog;

describe("organizations module: settings declarations", () => {
  it("declares the organizations.update-timezone command", () => {
    expect(organizationsModule.commands).toContain(
      "organizations.update-timezone",
    );
  });

  it("declares organizations.manage-settings for owner and admin", () => {
    expect(
      organizationsModule.permissions?.["organizations.manage-settings"],
    ).toEqual({
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage-settings",
    });
  });

  it("declares one settings nav item gated by organizations.manage-settings", () => {
    expect(organizationsModule.nav).toEqual([
      {
        id: "organizations.settings",
        href: "/organization",
        labelKey: "nav-settings",
        icon: "settings",
        order: 95,
        permission: "organizations.manage-settings",
      },
    ]);
  });

  it("owns /organization next to its existing routes", () => {
    expect([...organizationsModule.routePrefixes].sort()).toEqual([
      "/accept-invitation",
      "/no-organization",
      "/organization",
    ]);
  });

  it.each(["/organization", "/organization/anything"])(
    "%s belongs to the organizations module in the registry",
    (path) => {
      expect(moduleForPath(path)?.key).toBe("organizations");
    },
  );

  it("/organizations-x does not belong to the organizations module", () => {
    expect(moduleForPath("/organizations-x")?.key).not.toBe("organizations");
  });

  it("defines the server slot organizations.settings.sections", () => {
    expect(slotDefinitions).toContainEqual({
      id: "organizations.settings.sections",
      kind: "server",
    });
  });
});

describe("organizations module: settings extension points", () => {
  it.each([
    ["nav", "organizations.settings", "stable"],
    ["slots", "organizations.settings.sections", "experimental"],
    ["commands", "organizations.update-timezone", "stable"],
    ["events", "organizations.timezone-changed", "stable"],
    ["permissions", "organizations.manage-settings", "stable"],
  ])("lists %s %s as %s", (kind, key, stability) => {
    expect(catalog[kind]?.[key]?.stability).toBe(stability);
    expect(catalog[kind]?.[key]?.description).toEqual(expect.any(String));
  });
});

describe("organizations module: sending an invitation again", () => {
  it("declares and documents the command organizations.resend-invitation", () => {
    expect(organizationsModule.commands).toContain(
      "organizations.resend-invitation",
    );
    expect(
      catalog.commands?.["organizations.resend-invitation"]?.description,
    ).toEqual(expect.stringContaining("users.invitation-resent"));
  });

  it.each([
    ["invitation-resend", "Send again", "Wyślij ponownie"],
    [
      "invitation-resend-for",
      "Send again to {email}",
      "Wyślij ponownie do {email}",
    ],
    [
      "invitation-cancel-for",
      "Cancel the invitation of {email}",
      "Anuluj zaproszenie dla {email}",
    ],
    ["invitation-expired", "Expired", "Wygasło"],
    [
      "toast-invitation-resent",
      "Invitation sent again to {email}",
      "Ponownie wysłano zaproszenie do {email}",
    ],
    [
      "toast-invitation-resend-mail-failed",
      "The invitation was extended, but the email to {email} was not sent. Try again later.",
      "Zaproszenie przedłużono, ale wiadomość do {email} nie została wysłana. Spróbuj ponownie później.",
    ],
  ])("%s reads %s in en and %s in pl", (key, inEnglish, inPolish) => {
    expect(en).toHaveProperty([key], inEnglish);
    expect(pl).toHaveProperty([key], inPolish);
  });
});

describe("organizations module: settings messages", () => {
  it.each(SETTINGS_KEYS)("%s exists in en and pl", (key) => {
    expect(en).toHaveProperty([key], expect.any(String));
    expect(pl).toHaveProperty([key], expect.any(String));
  });

  it.each(["timezone-search", "timezone-empty"])(
    "%s is gone from en and pl, because the shared field has its own texts",
    (key) => {
      expect(en).not.toHaveProperty([key]);
      expect(pl).not.toHaveProperty([key]);
    },
  );

  it("the English page title is Organization settings", () => {
    expect(en).toHaveProperty(["settings-title"], "Organization settings");
  });

  it("the app default option names the zone in both locales", () => {
    expect(en).toHaveProperty(
      ["timezone-app-default"],
      "Use the app default ({zone})",
    );
    expect(pl).toHaveProperty(
      ["timezone-app-default"],
      expect.stringContaining("{zone}"),
    );
  });
});
