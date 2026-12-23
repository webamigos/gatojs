// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createAccountRow, createOrganizationRow, logError } = vi.hoisted(
  () => ({
    createAccountRow: vi.fn(),
    createOrganizationRow: vi.fn(),
    logError: vi.fn(),
  }),
);

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    accountAuditLog: { create: createAccountRow },
    auditLog: { create: createOrganizationRow },
  },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { subscribers } from "../../subscribers";

interface Subscriber {
  id: string;
  run?: (event: unknown) => Promise<void> | void;
  queued?: unknown;
}

function onlySubscriberOf(name: string): Subscriber {
  const entry = (subscribers as Record<string, unknown>)[name];
  const list = [entry ?? []].flat() as Subscriber[];
  expect(list).toHaveLength(1);
  return list[0];
}

async function deliver(
  name: string,
  payload: Record<string, unknown>,
  origin: { actorUserId: string | null; impersonatedBy: string | null },
): Promise<void> {
  await onlySubscriberOf(name).run?.(
    Object.freeze({
      id: "0190a000-0000-7000-8000-000000000001",
      occurredAt: "2026-12-19T10:00:00.000Z",
      name,
      scope: "user",
      organizationId: null,
      serviceMode: false,
      ...origin,
      payload: Object.freeze(payload),
    }),
  );
}

const BY_ADMIN = { actorUserId: "a-1", impersonatedBy: null };

const ACCOUNT_SUBSCRIBERS = [
  ["account.profile-updated", "audit-logs.account-profile-updated"],
  ["account.password-changed", "audit-logs.account-password-changed"],
  ["users.role-changed", "audit-logs.account-role-changed"],
  ["users.banned", "audit-logs.account-suspended"],
  ["users.unbanned", "audit-logs.account-unsuspended"],
  ["users.sessions-revoked", "audit-logs.account-sessions-revoked"],
  ["users.password-reset-sent", "audit-logs.account-password-reset-sent"],
  ["users.removed", "audit-logs.account-removed"],
  ["account.two-factor-enabled", "audit-logs.account-two-factor-enabled"],
  ["account.two-factor-disabled", "audit-logs.account-two-factor-disabled"],
  [
    "account.backup-codes-regenerated",
    "audit-logs.account-backup-codes-regenerated",
  ],
  ["account.backup-code-used", "audit-logs.account-backup-code-used"],
  ["users.two-factor-reset", "audit-logs.account-two-factor-reset"],
] as const;

beforeEach(() => {
  createAccountRow.mockReset();
  createAccountRow.mockResolvedValue(undefined);
  createOrganizationRow.mockReset();
  logError.mockReset();
});

describe("subscriptions of the account audit", () => {
  it.each(ACCOUNT_SUBSCRIBERS)(
    "%s has one subscriber, %s, which runs in the request and is not queued",
    (name, id) => {
      const subscriber = onlySubscriberOf(name);

      expect(subscriber.id).toBe(id);
      expect(subscriber.run).toBeTypeOf("function");
      expect(subscriber.queued).toBeUndefined();
    },
  );

  it("the account map covers exactly the thirteen user events", async () => {
    const { accountAuditSubscribers } =
      await import("../account-audit-subscribers");

    expect(Object.keys(accountAuditSubscribers).sort()).toEqual([
      "account.backup-code-used",
      "account.backup-codes-regenerated",
      "account.password-changed",
      "account.profile-updated",
      "account.two-factor-disabled",
      "account.two-factor-enabled",
      "users.banned",
      "users.password-reset-sent",
      "users.removed",
      "users.role-changed",
      "users.sessions-revoked",
      "users.two-factor-reset",
      "users.unbanned",
    ]);
  });
});

describe("account rows of user events", () => {
  it("account.profile-updated stores the field names", async () => {
    await deliver(
      "account.profile-updated",
      { userId: "u-1", fields: ["name"] },
      { actorUserId: "u-1", impersonatedBy: null },
    );

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: "u-1",
        actorUserId: "u-1",
        impersonatedBy: null,
        action: "account.profile_updated",
        newData: { fields: ["name"] },
        channel: "WEB",
      },
    });
  });

  it("a profile change made while impersonating names the impersonator and keeps the user as actor", async () => {
    await deliver(
      "account.profile-updated",
      { userId: "u-1", fields: ["name"] },
      { actorUserId: "u-1", impersonatedBy: "a-1" },
    );

    expect(createAccountRow.mock.calls[0]?.[0].data).toMatchObject({
      subjectUserId: "u-1",
      actorUserId: "u-1",
      impersonatedBy: "a-1",
    });
  });

  it.each([
    ["change", true],
    ["change", false],
    ["reset", true],
  ])(
    "account.password-changed stores the method %s and otherSessionsRevoked %s",
    async (method, otherSessionsRevoked) => {
      await deliver(
        "account.password-changed",
        { userId: "u-1", method, otherSessionsRevoked },
        { actorUserId: "u-1", impersonatedBy: null },
      );

      expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
        data: {
          subjectUserId: "u-1",
          actorUserId: "u-1",
          impersonatedBy: null,
          action: "account.password_changed",
          newData: { method, otherSessionsRevoked },
          channel: "WEB",
        },
      });
    },
  );

  it("users.role-changed stores the previous role as old data and the new role as new data", async () => {
    await deliver(
      "users.role-changed",
      { userId: "u-2", previousRole: "user", role: "admin" },
      BY_ADMIN,
    );

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: "u-2",
        actorUserId: "a-1",
        impersonatedBy: null,
        action: "user.role_changed",
        oldData: { role: "user" },
        newData: { role: "admin" },
        channel: "WEB",
      },
    });
  });

  it.each([null, "2026-12-29T10:00:00.000Z"])(
    "users.banned stores the reason and the expiry %s",
    async (expiresAt) => {
      await deliver(
        "users.banned",
        { userId: "u-2", reason: "Spam", expiresAt },
        BY_ADMIN,
      );

      expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
        data: {
          subjectUserId: "u-2",
          actorUserId: "a-1",
          impersonatedBy: null,
          action: "user.suspended",
          newData: { reason: "Spam", expiresAt },
          channel: "WEB",
        },
      });
    },
  );

  it.each([
    ["users.unbanned", "user.unsuspended"],
    ["users.sessions-revoked", "user.sessions_revoked"],
    ["users.password-reset-sent", "user.password_reset_sent"],
    ["users.two-factor-reset", "user.two_factor_reset"],
    ["account.two-factor-enabled", "account.two_factor_enabled"],
    ["account.two-factor-disabled", "account.two_factor_disabled"],
    ["account.backup-codes-regenerated", "account.backup_codes_regenerated"],
  ])("%s stores %s about the user without data", async (name, action) => {
    await deliver(name, { userId: "u-2" }, BY_ADMIN);

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: "u-2",
        actorUserId: "a-1",
        impersonatedBy: null,
        action,
        channel: "WEB",
      },
    });
  });

  it("account.backup-code-used stores how many codes are left and nothing else", async () => {
    await deliver(
      "account.backup-code-used",
      { userId: "u-1", remaining: 1, code: "aB3dE-fG7hJ" },
      { actorUserId: "u-1", impersonatedBy: null },
    );

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: "u-1",
        actorUserId: "u-1",
        impersonatedBy: null,
        action: "account.backup_code_used",
        newData: { remaining: 1 },
        channel: "WEB",
      },
    });
  });

  it("users.two-factor-reset made by a script stores no actor", async () => {
    await deliver(
      "users.two-factor-reset",
      { userId: "u-2" },
      { actorUserId: null, impersonatedBy: null },
    );

    expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
      data: {
        subjectUserId: "u-2",
        actorUserId: null,
        impersonatedBy: null,
        action: "user.two_factor_reset",
        channel: "WEB",
      },
    });
  });

  it.each([["a-1"], [null]])(
    "users.removed by %s stores no subject and the removed id in the data",
    async (actorUserId) => {
      await deliver(
        "users.removed",
        { userId: "u-2" },
        { actorUserId, impersonatedBy: null },
      );

      expect(createAccountRow).toHaveBeenCalledExactlyOnceWith({
        data: {
          subjectUserId: null,
          actorUserId,
          impersonatedBy: null,
          action: "user.removed",
          newData: { userId: "u-2" },
          channel: "WEB",
        },
      });
    },
  );
});

describe("account rows and the organization audit", () => {
  it.each([
    ["account.profile-updated", { userId: "u-1", fields: ["name"] }],
    [
      "account.password-changed",
      { userId: "u-1", method: "change", otherSessionsRevoked: true },
    ],
    [
      "users.role-changed",
      { userId: "u-1", previousRole: "user", role: "admin" },
    ],
    ["users.banned", { userId: "u-1", reason: "Spam", expiresAt: null }],
    ["users.unbanned", { userId: "u-1" }],
    ["users.sessions-revoked", { userId: "u-1" }],
    ["users.password-reset-sent", { userId: "u-1" }],
    ["users.removed", { userId: "u-1" }],
    ["users.two-factor-reset", { userId: "u-1" }],
    ["account.two-factor-enabled", { userId: "u-1" }],
    ["account.two-factor-disabled", { userId: "u-1" }],
    ["account.backup-codes-regenerated", { userId: "u-1" }],
    ["account.backup-code-used", { userId: "u-1", remaining: 1 }],
  ])(
    "%s writes one account row and no organization row",
    async (name, payload) => {
      await deliver(name, payload, BY_ADMIN);

      expect(createAccountRow).toHaveBeenCalledTimes(1);
      expect(createOrganizationRow).not.toHaveBeenCalled();
    },
  );

  it("a failing account table does not reach the emitter and is logged once with the subject", async () => {
    const failure = new Error("db down");
    createAccountRow.mockRejectedValueOnce(failure);

    await deliver(
      "account.profile-updated",
      { userId: "u-1", fields: ["name"] },
      { actorUserId: "u-1", impersonatedBy: null },
    );

    expect(logError.mock.calls).toStrictEqual([
      [
        "trackAudit failed",
        {
          action: "account.profile_updated",
          organizationId: null,
          subjectUserId: "u-1",
          error: failure,
        },
      ],
    ]);
  });

  it("a failing row of a removal is logged once with the removed user as the subject", async () => {
    const failure = new Error("db down");
    createAccountRow.mockRejectedValueOnce(failure);

    await deliver("users.removed", { userId: "u-2" }, BY_ADMIN);

    expect(logError.mock.calls).toStrictEqual([
      [
        "trackAudit failed",
        {
          action: "user.removed",
          organizationId: null,
          subjectUserId: "u-2",
          error: failure,
        },
      ],
    ]);
  });
});
