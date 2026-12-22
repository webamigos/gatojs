// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { DomainEvent } from "@/shared/lib/events/define-events";

const database = vi.hoisted(() => {
  const client = {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $executeRawUnsafe: vi.fn(),
    $queryRaw: vi.fn(),
    jobOutbox: {
      create: vi.fn(),
      createMany: vi.fn(),
      createManyAndReturn: vi.fn(),
      findFirstOrThrow: vi.fn(),
    },
  };
  return client;
});

const logged = vi.hoisted(() => ({
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: database }));
vi.mock("@/shared/lib/logger", () => ({ logger: logged }));

import { subscribers } from "../subscribers";

type Subscriber = {
  id: string;
  run(event: DomainEvent): Promise<void> | void;
};

function deletedSubscriber(): Subscriber {
  const registered = subscribers["organizations.deleted"] as
    Subscriber | readonly Subscriber[];
  return Array.isArray(registered)
    ? (registered as readonly Subscriber[])[0]
    : (registered as Subscriber);
}

function deletedEvent(
  organizationId: string,
  overrides: Partial<DomainEvent> = {},
): DomainEvent {
  return {
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "organizations.deleted",
    scope: "organization",
    organizationId,
    actorUserId: "user-1",
    serviceMode: false,
    impersonatedBy: null,
    payload: { name: "Org" },
    ...overrides,
  };
}

function useWorkingDatabase(): void {
  database.$transaction.mockImplementation(
    async (callback: (client: typeof database) => Promise<unknown>) =>
      callback(database),
  );
  database.$executeRaw.mockResolvedValue(1);
  database.jobOutbox.createManyAndReturn.mockResolvedValue([
    { id: "outbox-1" },
  ]);
}

function writtenRows(): Array<Record<string, unknown>> {
  return database.jobOutbox.createManyAndReturn.mock.calls.flatMap(
    ([args]) => (args as { data: Array<Record<string, unknown>> }).data,
  );
}

describe("jobs subscriber of organizations.deleted", () => {
  it("subscribes to organizations.deleted with an id", () => {
    expect(Object.keys(subscribers)).toEqual(["organizations.deleted"]);
    expect(deletedSubscriber().id).toMatch(/^jobs\./);
  });

  it("writes one outbox row for jobs.purge-organization with the removed organization id and no organization origin", async () => {
    useWorkingDatabase();

    await deletedSubscriber().run(deletedEvent("org-a"));

    const rows = writtenRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      job: "jobs.purge-organization",
      organizationId: null,
      envelope: {
        v: 1,
        organizationId: null,
        payload: { removedOrganizationId: "org-a" },
      },
    });
  });

  it("carries exactly the removed organization id in the payload", async () => {
    useWorkingDatabase();

    await deletedSubscriber().run(deletedEvent("org-b"));

    const [row] = writtenRows();
    expect((row.envelope as { payload: unknown }).payload).toStrictEqual({
      removedOrganizationId: "org-b",
    });
  });

  it("does not use the event's organization as the row origin even in service mode", async () => {
    useWorkingDatabase();

    await deletedSubscriber().run(
      deletedEvent("org-a", { serviceMode: true, actorUserId: "root-1" }),
    );

    const [row] = writtenRows();
    expect(row.organizationId).toBeNull();
    expect(
      (row.envelope as { organizationId: unknown }).organizationId,
    ).toBeNull();
  });

  it("writes nothing for other organizations than the deleted one", async () => {
    useWorkingDatabase();

    await deletedSubscriber().run(deletedEvent("org-a"));

    expect(JSON.stringify(writtenRows())).not.toContain("org-b");
    expect(database.jobOutbox.createManyAndReturn).toHaveBeenCalledTimes(1);
  });

  it("logs an enqueue failure as an error and still resolves", async () => {
    useWorkingDatabase();
    database.jobOutbox.createManyAndReturn.mockRejectedValue(
      new Error("outbox unavailable"),
    );

    await expect(
      deletedSubscriber().run(deletedEvent("org-a")),
    ).resolves.toBeUndefined();

    expect(logged.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.error.mock.calls[0])).toContain(
      "outbox unavailable",
    );
  });

  it("logs the removed organization id when the enqueue fails so the purge can be repeated by hand", async () => {
    useWorkingDatabase();
    database.$transaction.mockRejectedValue(new Error("db down"));

    await deletedSubscriber().run(deletedEvent("org-a"));

    expect(JSON.stringify(logged.error.mock.calls[0])).toContain("org-a");
  });

  it("does not log an error when the enqueue succeeds", async () => {
    useWorkingDatabase();

    await deletedSubscriber().run(deletedEvent("org-a"));

    expect(logged.error).not.toHaveBeenCalled();
  });
});
