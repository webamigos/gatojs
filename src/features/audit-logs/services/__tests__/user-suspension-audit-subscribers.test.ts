// @vitest-environment node
import { describe, expect, it } from "vitest";
import { moduleSubscribers } from "@/server-registry.generated";

function subscriberIds(event: string): string[] {
  return moduleSubscribers
    .flatMap(({ value }) => {
      const entry = (value as Record<string, unknown>)[event];
      return [entry ?? []].flat() as { id: string }[];
    })
    .map(({ id }) => id);
}

describe("registered subscribers of the user-scoped admin events", () => {
  it.each([
    ["users.banned", "audit-logs.account-suspended"],
    ["users.unbanned", "audit-logs.account-unsuspended"],
    ["users.removed", "audit-logs.account-removed"],
    ["users.sessions-revoked", "audit-logs.account-sessions-revoked"],
    ["users.password-reset-sent", "audit-logs.account-password-reset-sent"],
    ["users.role-changed", "audit-logs.account-role-changed"],
  ])("the only audit-logs subscriber of %s is %s", (name, id) => {
    expect(
      subscriberIds(name).filter((found) => found.startsWith("audit-logs.")),
    ).toEqual([id]);
  });

  it("the generated registry keeps the audit-logs subscriber of an organization event", () => {
    expect(
      subscriberIds("users.invited").filter((id) =>
        id.startsWith("audit-logs."),
      ),
    ).toEqual(["audit-logs.member-invited"]);
  });
});

describe("audit-logs module: suspension actions", () => {
  const actions = [
    [
      "user.suspended",
      "action-user-suspended",
      "Konto zawieszone",
      "User suspended",
    ],
    [
      "user.unsuspended",
      "action-user-unsuspended",
      "Konto odwieszone",
      "User restored",
    ],
    [
      "user.sessions_revoked",
      "action-user-sessions-revoked",
      "Sesje unieważnione",
      "Sessions revoked",
    ],
    [
      "user.password_reset_sent",
      "action-user-password-reset-sent",
      "Wysłano link do resetu hasła",
      "Password reset link sent",
    ],
  ] as const;

  it.each(actions)(
    "declares %s with the label key %s",
    async (action, labelKey) => {
      const { default: mod } = await import("@/features/audit-logs/module");
      expect(mod.auditActions).toContainEqual({ action, labelKey });
    },
  );

  it.each(actions)(
    "%s: %s reads %s in pl and %s in en",
    async (_a, labelKey, pl, en) => {
      const plMessages = (await import("@/features/audit-logs/i18n/pl.json"))
        .default as Record<string, string>;
      const enMessages = (await import("@/features/audit-logs/i18n/en.json"))
        .default as Record<string, string>;
      expect(plMessages[labelKey]).toBe(pl);
      expect(enMessages[labelKey]).toBe(en);
    },
  );

  it("every declared audit action has its label in both locale files", async () => {
    const { default: mod } = await import("@/features/audit-logs/module");
    const plMessages = (await import("@/features/audit-logs/i18n/pl.json"))
      .default as Record<string, string>;
    const enMessages = (await import("@/features/audit-logs/i18n/en.json"))
      .default as Record<string, string>;
    for (const entry of mod.auditActions ?? []) {
      expect(plMessages[entry.labelKey]).toEqual(expect.any(String));
      expect(enMessages[entry.labelKey]).toEqual(expect.any(String));
    }
  });
});
