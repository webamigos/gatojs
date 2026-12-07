import { describe, expect, it } from "vitest";
import usersPl from "../pl.json";
import usersEn from "../en.json";
import organizationsPl from "../../../organizations/i18n/pl.json";
import organizationsEn from "../../../organizations/i18n/en.json";

const SUSPENSION_USER_KEYS = [
  "col-status",
  "status-active",
  "status-suspended",
  "status-suspended-until",
  "status-suspended-indefinitely",
  "status-reason",
  "filter-status-all",
  "filter-status-suspended",
  "action-menu",
  "action-suspend",
  "action-unsuspend",
  "action-send-reset",
  "action-revoke-sessions",
  "dialog-suspend-title",
  "dialog-suspend-description",
  "suspend-reason-label",
  "suspend-reason-help",
  "suspend-duration-label",
  "duration-1d",
  "duration-7d",
  "duration-30d",
  "duration-indefinite",
  "suspend-submit",
  "confirm-unsuspend",
  "confirm-revoke",
  "confirm-send-reset",
  "confirm-action",
  "toast-suspended",
  "toast-unsuspended",
  "toast-reset-sent",
  "toast-reset-mail-failed",
  "toast-sessions-revoked",
  "toast-action-error",
];

describe("suspension i18n files", () => {
  it("users pl and en have identical key sets", () => {
    expect(Object.keys(usersPl).sort()).toEqual(Object.keys(usersEn).sort());
  });

  it("organizations pl and en have identical key sets", () => {
    expect(Object.keys(organizationsPl).sort()).toEqual(
      Object.keys(organizationsEn).sort(),
    );
  });

  it.each(SUSPENSION_USER_KEYS)(
    "users defines %s with non-empty text in both locales",
    (key) => {
      expect((usersPl as unknown as Record<string, string>)[key]).toMatch(/\S/);
      expect((usersEn as unknown as Record<string, string>)[key]).toMatch(/\S/);
    },
  );

  it.each(["member-suspended", "member-suspended-hint"])(
    "organizations defines %s with non-empty text in both locales",
    (key) => {
      expect(
        (organizationsPl as unknown as Record<string, string>)[key],
      ).toMatch(/\S/);
      expect(
        (organizationsEn as unknown as Record<string, string>)[key],
      ).toMatch(/\S/);
    },
  );

  it("the suspension description names every organization in both locales", () => {
    expect(
      usersEn["dialog-suspend-description" as keyof typeof usersEn],
    ).toContain("every organization");
    expect(
      usersPl["dialog-suspend-description" as keyof typeof usersPl],
    ).toContain("wszystkich organizacjach");
  });
});
