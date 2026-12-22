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

function event(name: string, payload: unknown, serviceMode: boolean) {
  return Object.freeze({
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name,
    organizationId: "org-a",
    actorUserId: "u-super",
    serviceMode,
    impersonatedBy: null,
    payload: Object.freeze(payload),
  });
}

const STARTED_PAYLOAD = {
  targetUserId: "u-target",
  reason: "TICKET-42",
  sessionId: "s-1",
  expiresAt: "2026-12-13T10:30:00.000Z",
};

const STOPPED_PAYLOAD = {
  targetUserId: "u-target",
  sessionId: "s-1",
  durationSeconds: 120,
  endedBy: "actor",
};

beforeEach(() => {
  trackAudit.mockReset();
  trackAudit.mockResolvedValue(undefined);
});

describe("impersonation audit subscribers", () => {
  it.each([
    ["users.impersonation-started", "audit-logs.impersonation-started"],
    ["users.impersonation-stopped", "audit-logs.impersonation-stopped"],
  ])("%s has exactly one subscriber with the id %s", (name, id) => {
    expect(only(name).id).toBe(id);
  });

  it("users.impersonation-started files impersonation.started for the target with target, reason and expiry", async () => {
    await only("users.impersonation-started").run(
      event("users.impersonation-started", STARTED_PAYLOAD, true),
    );

    expect(trackAudit).toHaveBeenCalledTimes(1);
    const filed = trackAudit.mock.calls[0]?.[0];
    expect(filed).toMatchObject({
      organizationId: "org-a",
      actorUserId: "u-super",
      serviceMode: true,
      action: "impersonation.started",
      entityType: "user",
      entityId: "u-target",
    });
    expect(filed.newData).toEqual({
      targetUserId: "u-target",
      reason: "TICKET-42",
      expiresAt: "2026-12-13T10:30:00.000Z",
    });
    expect(filed.impersonatedBy ?? null).toBeNull();
  });

  it("users.impersonation-stopped files impersonation.stopped with target and duration and no reason", async () => {
    await only("users.impersonation-stopped").run(
      event("users.impersonation-stopped", STOPPED_PAYLOAD, true),
    );

    expect(trackAudit).toHaveBeenCalledTimes(1);
    const filed = trackAudit.mock.calls[0]?.[0];
    expect(filed).toMatchObject({
      organizationId: "org-a",
      actorUserId: "u-super",
      serviceMode: true,
      action: "impersonation.stopped",
      entityType: "user",
      entityId: "u-target",
    });
    expect(filed.newData).toEqual({
      targetUserId: "u-target",
      durationSeconds: 120,
    });
    expect(filed.impersonatedBy ?? null).toBeNull();
  });

  it("keeps serviceMode false for a member actor in both rows", async () => {
    await only("users.impersonation-started").run(
      event("users.impersonation-started", STARTED_PAYLOAD, false),
    );
    await only("users.impersonation-stopped").run(
      event("users.impersonation-stopped", STOPPED_PAYLOAD, false),
    );

    expect(trackAudit.mock.calls.map((call) => call[0].serviceMode)).toEqual([
      false,
      false,
    ]);
  });

  it("files each row in the event's organization", async () => {
    await only("users.impersonation-started").run({
      ...event("users.impersonation-started", STARTED_PAYLOAD, true),
      organizationId: "org-b",
    });

    expect(trackAudit.mock.calls[0]?.[0].organizationId).toBe("org-b");
  });
});
