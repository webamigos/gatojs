import { beforeEach, describe, expect, it, vi } from "vitest";

const { trackAudit } = vi.hoisted(() => ({ trackAudit: vi.fn() }));

vi.mock("@/shared/lib/audit", () => ({ trackAudit }));

import { organizationAuditSubscribers } from "../organization-audit-subscribers";

interface Subscriber {
  id: string;
  run: (event: unknown) => Promise<void> | void;
}

function only(name: string): Subscriber {
  const entry = (organizationAuditSubscribers as Record<string, unknown>)[name];
  const list = [entry]
    .flat()
    .filter((item) => item !== undefined) as Subscriber[];
  expect(list).toHaveLength(1);
  return list[0];
}

function event(
  name: string,
  payload: unknown,
  serviceMode = false,
  organizationId = "org-1",
) {
  return Object.freeze({
    name,
    organizationId,
    actorUserId: "a1",
    serviceMode,
    payload: Object.freeze(payload),
  });
}

beforeEach(() => {
  trackAudit.mockReset();
  trackAudit.mockResolvedValue(undefined);
});

describe("user suspension audit subscribers", () => {
  it.each([
    ["users.banned", "audit-logs.user-suspended"],
    ["users.unbanned", "audit-logs.user-unsuspended"],
    ["users.sessions-revoked", "audit-logs.user-sessions-revoked"],
    ["users.password-reset-sent", "audit-logs.user-password-reset-sent"],
  ])("%s has exactly one subscriber with the id %s", (name, id) => {
    expect(only(name).id).toBe(id);
  });

  it("users.banned writes user.suspended with the reason and expiry in newData", async () => {
    await only("users.banned").run(
      event("users.banned", { userId: "u1", reason: "spam", expiresAt: null }),
    );
    expect(trackAudit).toHaveBeenCalledTimes(1);
    expect(trackAudit.mock.calls[0][0]).toEqual({
      organizationId: "org-1",
      actorUserId: "a1",
      serviceMode: false,
      action: "user.suspended",
      entityType: "user",
      entityId: "u1",
      newData: { reason: "spam", expiresAt: null },
    });
  });

  it("users.banned keeps a non-null expiry string in newData", async () => {
    await only("users.banned").run(
      event("users.banned", {
        userId: "u2",
        reason: "abuse",
        expiresAt: "2026-12-12T10:00:00.000Z",
      }),
    );
    expect(trackAudit.mock.calls[0][0]).toEqual({
      organizationId: "org-1",
      actorUserId: "a1",
      serviceMode: false,
      action: "user.suspended",
      entityType: "user",
      entityId: "u2",
      newData: { reason: "abuse", expiresAt: "2026-12-12T10:00:00.000Z" },
    });
  });

  it.each([
    ["users.unbanned", "user.unsuspended"],
    ["users.sessions-revoked", "user.sessions_revoked"],
    ["users.password-reset-sent", "user.password_reset_sent"],
  ])("%s writes %s with only the ids and no data", async (name, action) => {
    await only(name).run(event(name, { userId: "u1" }));
    expect(trackAudit).toHaveBeenCalledTimes(1);
    expect(trackAudit.mock.calls[0][0]).toEqual({
      organizationId: "org-1",
      actorUserId: "a1",
      serviceMode: false,
      action,
      entityType: "user",
      entityId: "u1",
    });
  });

  it.each([
    ["users.banned", { userId: "u1", reason: "spam", expiresAt: null }],
    ["users.unbanned", { userId: "u1" }],
    ["users.sessions-revoked", { userId: "u1" }],
    ["users.password-reset-sent", { userId: "u1" }],
  ])(
    "%s from a service-mode origin writes serviceMode true",
    async (name, payload) => {
      await only(name).run(event(name, payload, true));
      expect(trackAudit.mock.calls[0][0]).toMatchObject({ serviceMode: true });
    },
  );

  it.each([
    ["users.banned", { userId: "target-user", reason: "r", expiresAt: null }],
    ["users.unbanned", { userId: "target-user" }],
    ["users.sessions-revoked", { userId: "target-user" }],
    ["users.password-reset-sent", { userId: "target-user" }],
  ])(
    "%s takes the organization from the event origin, not the target",
    async (name, payload) => {
      await only(name).run(event(name, payload, false, "org-origin"));
      expect(trackAudit.mock.calls[0][0]).toMatchObject({
        organizationId: "org-origin",
        entityId: "target-user",
      });
    },
  );
});

describe("users.removed audit subscriber", () => {
  it("has exactly one subscriber with the id audit-logs.user-removed", () => {
    expect(only("users.removed").id).toBe("audit-logs.user-removed");
  });

  it("writes user.removed for the removed user with the actor and organization of the origin and no data", async () => {
    await only("users.removed").run(
      event("users.removed", { userId: "u9" }, false, "org-origin"),
    );

    expect(trackAudit).toHaveBeenCalledTimes(1);
    expect(trackAudit.mock.calls[0][0]).toEqual({
      organizationId: "org-origin",
      actorUserId: "a1",
      serviceMode: false,
      action: "user.removed",
      entityType: "user",
      entityId: "u9",
    });
  });

  it("from a service-mode origin writes serviceMode true", async () => {
    await only("users.removed").run(
      event("users.removed", { userId: "u9" }, true),
    );

    expect(trackAudit.mock.calls[0][0]).toMatchObject({ serviceMode: true });
  });

  it("does not put an email or any payload field except the user id into the audit entry", async () => {
    await only("users.removed").run(
      event("users.removed", { userId: "u9", email: "gone@example.com" }),
    );

    expect(JSON.stringify(trackAudit.mock.calls[0][0])).not.toContain(
      "gone@example.com",
    );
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
