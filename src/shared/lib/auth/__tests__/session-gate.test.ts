import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { test } from "@fast-check/vitest";
import { requiresAuthoritativeSession } from "../session-gate";

describe("requiresAuthoritativeSession", () => {
  it.each([
    "/organization/invite-member",
    "/organization/update-member-role",
    "/update-user",
    "/list-accounts",
  ])("requires it for %s", (path) => {
    expect(requiresAuthoritativeSession(path)).toBe(true);
  });

  it.each([
    "/organizations",
    "/organization",
    "/organization-x",
    "/get-session",
    "/sign-in/email",
    "/admin/ban-user",
    "/change-password",
    "/update-user/x",
    "",
  ])("does not require it for %s", (path) => {
    expect(requiresAuthoritativeSession(path)).toBe(false);
  });

  test.prop([fc.string()])(
    "requires it for any path under /organization/",
    (suffix) => {
      expect(requiresAuthoritativeSession(`/organization/${suffix}`)).toBe(
        true,
      );
    },
  );

  test.prop([fc.string()])(
    "does not require it for other paths outside the two exact ones",
    (path) => {
      fc.pre(
        !path.startsWith("/organization/") &&
          path !== "/update-user" &&
          path !== "/list-accounts",
      );
      expect(requiresAuthoritativeSession(path)).toBe(false);
    },
  );
});
