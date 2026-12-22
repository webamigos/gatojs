import { describe, expect, it } from "vitest";
import type {
  DevtoolsEntry,
  EventEntryData,
} from "@/shared/lib/devtools/kinds";
import { eventRow, eventSubscribers } from "../events";

const eventData = (
  overrides: Partial<EventEntryData> = {},
): EventEntryData => ({
  id: "0190a000-0000-7000-8000-000000000001",
  name: "users.invited",
  organizationId: "org-1",
  actorUserId: "user-1",
  serviceMode: false,
  impersonatedBy: null,
  payload: {},
  depth: 0,
  rejected: null,
  subscribers: [
    { id: "audit.log", module: "audit-logs", durationMs: 2, outcome: "ok" },
    {
      id: "mail.welcome",
      module: "mail",
      durationMs: 5,
      outcome: "error",
      error: { name: "SmtpError", message: "connection refused" },
    },
  ],
  ...overrides,
});

const eventEntry = (data: EventEntryData): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: "r1",
  page: "/dashboard",
  kind: "event",
  module: null,
  durationMs: 7,
  data,
});

describe("eventRow", () => {
  it("counts subscribers and failed ones", () => {
    expect(eventRow(eventEntry(eventData()))).toMatchObject({
      title: "users.invited",
      badge: "failed",
      subtitle: {
        key: "events.subscribers",
        values: { total: 2, failed: 1 },
      },
    });
  });

  it("does not count ok or queued subscribers as failed", () => {
    const row = eventRow(
      eventEntry(
        eventData({
          subscribers: [
            { id: "a", module: "m", durationMs: 1, outcome: "ok" },
            { id: "b", module: "m", durationMs: 1, outcome: "queued" },
            {
              id: "c",
              module: "m",
              durationMs: 1,
              outcome: "error",
              error: { name: "E", message: "x" },
            },
          ],
        }),
      ),
    );

    expect(row.subtitle).toEqual({
      key: "events.subscribers",
      values: { total: 3, failed: 1 },
    });
  });

  it("shows ok when every subscriber succeeded", () => {
    const row = eventRow(
      eventEntry(
        eventData({
          subscribers: [
            { id: "a", module: "m", durationMs: 1, outcome: "ok" },
            { id: "b", module: "m", durationMs: 1, outcome: "ok" },
          ],
        }),
      ),
    );

    expect(row.badge).toBe("ok");
    expect(row.subtitle).toEqual({
      key: "events.subscribers",
      values: { total: 2, failed: 0 },
    });
  });

  it("shows the rejected badge for a rejected event", () => {
    const row = eventRow(
      eventEntry(eventData({ rejected: "invalid-payload", subscribers: [] })),
    );

    expect(row.badge).toBe("rejected");
  });
});

describe("eventSubscribers", () => {
  it("lists each subscriber with its outcome and error message in recorded order", () => {
    expect(eventSubscribers(eventEntry(eventData()))).toMatchObject([
      { id: "audit.log", module: "audit-logs", outcome: "ok", error: null },
      {
        id: "mail.welcome",
        module: "mail",
        outcome: "error",
        error: "connection refused",
      },
    ]);
  });
});
