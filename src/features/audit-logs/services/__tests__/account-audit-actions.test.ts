// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createAccountRow } = vi.hoisted(() => ({ createAccountRow: vi.fn() }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { accountAuditLog: { create: createAccountRow } },
}));

import {
  ACCOUNT_AUDIT_ACTIONS,
  ACCOUNT_ONLY_AUDIT_ACTIONS,
} from "../../contracts/account-audit-log.types";
import { accountAuditSubscribers } from "../account-audit-subscribers";

const THIRTEEN_ACTIONS = [
  "account.backup_code_used",
  "account.backup_codes_regenerated",
  "account.password_changed",
  "account.profile_updated",
  "account.two_factor_disabled",
  "account.two_factor_enabled",
  "user.password_reset_sent",
  "user.removed",
  "user.role_changed",
  "user.sessions_revoked",
  "user.suspended",
  "user.two_factor_reset",
  "user.unsuspended",
];

interface RunnableSubscriber {
  run: (event: unknown) => Promise<void>;
}

async function actionsWrittenBySubscribers(): Promise<string[]> {
  for (const [name, subscriber] of Object.entries(accountAuditSubscribers)) {
    await (subscriber as unknown as RunnableSubscriber).run({
      id: "0190a000-0000-7000-8000-000000000001",
      occurredAt: "2026-12-19T10:00:00.000Z",
      name,
      scope: "user",
      organizationId: null,
      serviceMode: false,
      actorUserId: "a-1",
      impersonatedBy: null,
      payload: { userId: "u-1" },
    });
  }
  return createAccountRow.mock.calls.map(([row]) => row.data.action);
}

beforeEach(() => {
  createAccountRow.mockReset();
  createAccountRow.mockResolvedValue(undefined);
});

describe("actions of the accounts tab", () => {
  it("are exactly the thirteen account actions", () => {
    expect(ACCOUNT_AUDIT_ACTIONS.toSorted()).toEqual(THIRTEEN_ACTIONS);
  });

  it("leave seven that an organization's log never has", () => {
    expect(ACCOUNT_ONLY_AUDIT_ACTIONS.toSorted()).toEqual([
      "account.backup_code_used",
      "account.backup_codes_regenerated",
      "account.password_changed",
      "account.profile_updated",
      "account.two_factor_disabled",
      "account.two_factor_enabled",
      "user.role_changed",
    ]);
  });

  it("include every action an account audit subscriber writes", async () => {
    const written = await actionsWrittenBySubscribers();

    expect(written.toSorted()).toEqual(THIRTEEN_ACTIONS);
    expect(ACCOUNT_AUDIT_ACTIONS).toEqual(expect.arrayContaining(written));
  });
});
