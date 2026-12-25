import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

vi.mock("@/i18n/config", () => ({
  locales: ["de", "pt-BR"],
  defaultLocale: "de",
}));

import { invitationIdFromNext } from "../magic-link-invitation-hint";

describe("invitationIdFromNext in a project with the locales de and pt-BR", () => {
  it.each([
    ["the default locale", "/de"],
    ["a locale with a region", "/pt-BR"],
    ["no locale", ""],
  ])("reads the id of an invitation page with %s", (_label, prefix) => {
    expect(
      invitationIdFromNext(
        `${prefix}/accept-invitation/55555555-5555-4555-8555-555555555555`,
      ),
    ).toBe("55555555-5555-4555-8555-555555555555");
  });

  it.each([
    ["en, which the project does not have", "/en"],
    ["pl, which the project does not have", "/pl"],
    ["pt, the language of pt-BR without its region", "/pt"],
  ])("ignores an invitation page under %s", (_label, prefix) => {
    expect(
      invitationIdFromNext(
        `${prefix}/accept-invitation/55555555-5555-4555-8555-555555555555`,
      ),
    ).toBeNull();
  });
});
