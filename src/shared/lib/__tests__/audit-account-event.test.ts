// @vitest-environment node
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

const { mockLoggerError } = vi.hoisted(() => ({ mockLoggerError: vi.fn() }));

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: mockLoggerError, warn: vi.fn(), info: vi.fn() },
}));

import type { UserDomainEvent } from "@/shared/lib/events/define-events";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import {
  accountAuditOrigin,
  isAccountAuditEvent,
  trackAudit,
  type AccountAuditEvent,
  type AuditEvent,
  type AuditSink,
  type OrganizationAuditEvent,
} from "../audit";

const ACCOUNT_EVENT: AccountAuditEvent = {
  organizationId: null,
  subjectUserId: "u-1",
  actorUserId: "u-1",
  impersonatedBy: null,
  action: "account.profile_updated",
  newData: { fields: ["name"] },
};

const ORGANIZATION_EVENT: OrganizationAuditEvent = {
  organizationId: "org-a",
  actorUserId: "u-1",
  action: "member.role_changed",
  entityType: "member",
};

function userEvent(
  overrides: Partial<Pick<UserDomainEvent, "actorUserId" | "impersonatedBy">>,
): UserDomainEvent {
  return {
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "account.profile-updated",
    scope: "user",
    organizationId: null,
    actorUserId: "u-1",
    serviceMode: false,
    impersonatedBy: null,
    payload: { userId: "u-9", fields: ["name"] },
    ...overrides,
  };
}

beforeEach(() => {
  mockLoggerError.mockReset();
});

describe("isAccountAuditEvent", () => {
  it("is true for an event without an organization", () => {
    expect(isAccountAuditEvent(ACCOUNT_EVENT)).toBe(true);
  });

  it("is true for a removal, which has no subject row", () => {
    expect(isAccountAuditEvent({ ...ACCOUNT_EVENT, subjectUserId: null })).toBe(
      true,
    );
  });

  it("is false for an organization event", () => {
    expect(isAccountAuditEvent(ORGANIZATION_EVENT)).toBe(false);
  });
});

describe("accountAuditOrigin", () => {
  it("takes the actor and the impersonator from the user event and nothing else", () => {
    expect(
      accountAuditOrigin(userEvent({ impersonatedBy: "a-1" })),
    ).toStrictEqual({
      organizationId: null,
      actorUserId: "u-1",
      impersonatedBy: "a-1",
    });
  });

  it("keeps a missing actor and a missing impersonator as null", () => {
    expect(accountAuditOrigin(userEvent({ actorUserId: null }))).toStrictEqual({
      organizationId: null,
      actorUserId: null,
      impersonatedBy: null,
    });
  });
});

describe("trackAudit with an account event", () => {
  it("hands the event to every sink", async () => {
    const first = vi.fn<AuditSink>(async () => undefined);
    const second = vi.fn<AuditSink>(async () => undefined);

    await trackAudit(ACCOUNT_EVENT, [first, second]);

    expect(first).toHaveBeenCalledExactlyOnceWith(ACCOUNT_EVENT);
    expect(second).toHaveBeenCalledExactlyOnceWith(ACCOUNT_EVENT);
    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it("logs a failing sink with the action and the subject, never the recorded data, and runs the next sink", async () => {
    const failure = new Error("db down");
    const next = vi.fn<AuditSink>(async () => undefined);

    await expect(
      trackAudit(
        {
          ...ACCOUNT_EVENT,
          actorUserId: "a-1",
          oldData: { name: "Ann" },
          newData: { name: "Anna" },
        },
        [
          async () => {
            throw failure;
          },
          next,
        ],
      ),
    ).resolves.toBeUndefined();

    expect(mockLoggerError.mock.calls).toStrictEqual([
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
    expect(JSON.stringify(mockLoggerError.mock.calls)).not.toContain("Ann");
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("logs a failing removal row with the removed id as the subject", async () => {
    const failure = new Error("db down");

    await trackAudit(
      {
        organizationId: null,
        subjectUserId: null,
        removedUserId: "u-2",
        actorUserId: "a-1",
        action: "user.removed",
        newData: { userId: "u-2" },
      },
      [
        async () => {
          throw failure;
        },
      ],
    );

    expect(mockLoggerError.mock.calls).toStrictEqual([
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

  it("logs a null subject when the event names neither a subject nor a removed user", async () => {
    const failure = new Error("db down");

    await trackAudit(
      {
        organizationId: null,
        subjectUserId: null,
        actorUserId: null,
        action: "user.removed",
        newData: { userId: "u-2" },
      },
      [
        async () => {
          throw failure;
        },
      ],
    );

    expect(mockLoggerError).toHaveBeenCalledExactlyOnceWith(
      "trackAudit failed",
      {
        action: "user.removed",
        organizationId: null,
        subjectUserId: null,
        error: failure,
      },
    );
  });

  it("logs a failing organization event without a subject, as before", async () => {
    const failure = new Error("db down");

    await trackAudit(ORGANIZATION_EVENT, [
      async () => {
        throw failure;
      },
    ]);

    expect(mockLoggerError.mock.calls).toStrictEqual([
      [
        "trackAudit failed",
        {
          action: "member.role_changed",
          organizationId: "org-a",
          error: failure,
        },
      ],
    ]);
  });

  it("marks an account event tracked inside a job as SYSTEM", async () => {
    const sink = vi.fn<AuditSink>(async () => undefined);

    await runInJobScope(() => trackAudit(ACCOUNT_EVENT, [sink]));

    expect(sink).toHaveBeenCalledExactlyOnceWith({
      organizationId: null,
      subjectUserId: "u-1",
      actorUserId: "u-1",
      impersonatedBy: null,
      action: "account.profile_updated",
      newData: { fields: ["name"] },
      channel: "SYSTEM",
    });
  });
});

function sinksThatAssumeAnOrganization() {
  return [
    // @ts-expect-error an account event has no organization
    (event: AuditEvent) => event.organizationId.length,
  ];
}

describe("types of audit events", () => {
  it("a sink that reads the organization as a string no longer compiles", () => {
    expect(sinksThatAssumeAnOrganization).toBeTypeOf("function");
    expectTypeOf<AuditEvent>().toEqualTypeOf<
      OrganizationAuditEvent | AccountAuditEvent
    >();
    expectTypeOf<
      (event: OrganizationAuditEvent) => Promise<void>
    >().not.toExtend<AuditSink>();
  });

  it("isAccountAuditEvent narrows to the account shape", () => {
    expectTypeOf(isAccountAuditEvent).guards.toEqualTypeOf<AccountAuditEvent>();
    expectTypeOf<AccountAuditEvent["organizationId"]>().toEqualTypeOf<null>();
    expectTypeOf<AccountAuditEvent["removedUserId"]>().toEqualTypeOf<
      string | undefined
    >();
    expectTypeOf<
      OrganizationAuditEvent["organizationId"]
    >().toEqualTypeOf<string>();
  });
});
