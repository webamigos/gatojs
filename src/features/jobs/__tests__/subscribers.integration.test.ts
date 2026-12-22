import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { DomainEvent } from "@/shared/lib/events/define-events";
import type { JobOutboxEntry } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { insertOutboxRow } from "../outbox/insert";
import { subscribers } from "../subscribers";

type Subscriber = {
  id: string;
  run(event: DomainEvent): Promise<void> | void;
};

interface World {
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

function deletedSubscriber(): Subscriber {
  const registered = subscribers["organizations.deleted"] as
    Subscriber | readonly Subscriber[];
  return Array.isArray(registered)
    ? (registered as readonly Subscriber[])[0]
    : (registered as Subscriber);
}

function deletedEvent(organizationId: string): DomainEvent {
  return {
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "organizations.deleted",
    scope: "organization",
    organizationId,
    actorUserId: null,
    serviceMode: false,
    impersonatedBy: null,
    payload: { name: "Org" },
  };
}

function organizationEntry(organizationId: string): JobOutboxEntry {
  return {
    job: "invoices.render-pdf",
    organizationId,
    envelope: {
      v: 1,
      organizationId,
      actorUserId: null,
      serviceMode: false,
      cause: null,
      trace: null,
      failedReportedAt: null,
      payload: { invoiceId: "inv-1" },
    },
    keyHash: `render-${organizationId}`,
    coalesceKey: null,
    traceparent: null,
    delayMs: 0,
  };
}

async function allRows() {
  return withoutTenantScope("test: read every outbox row", () =>
    prisma.jobOutbox.findMany({ orderBy: { createdAt: "asc" } }),
  );
}

beforeEach(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  world = { orgA, orgB };
});

afterAll(async () => {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  await prisma.$disconnect();
});

describe("jobs subscriber of organizations.deleted on a real database", () => {
  it("writes one system outbox row for the deleted organization", async () => {
    await deletedSubscriber().run(deletedEvent(world.orgA.id));

    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      job: "jobs.purge-organization",
      organizationId: null,
      envelope: {
        organizationId: null,
        payload: { removedOrganizationId: world.orgA.id },
      },
    });
  });

  it("keeps the purge row after the organization's cascade while its own rows are gone", async () => {
    await insertOutboxRow(organizationEntry(world.orgA.id));
    await insertOutboxRow(organizationEntry(world.orgB.id));
    await prisma.organization.delete({ where: { id: world.orgA.id } });

    await deletedSubscriber().run(deletedEvent(world.orgA.id));

    const rows = await allRows();
    expect(rows.map((row) => [row.job, row.organizationId]).sort()).toEqual(
      [
        ["invoices.render-pdf", world.orgB.id],
        ["jobs.purge-organization", null],
      ].sort(),
    );
  });

  it("keeps the purge row when the organization is deleted after the row is written", async () => {
    await deletedSubscriber().run(deletedEvent(world.orgA.id));

    await prisma.organization.delete({ where: { id: world.orgA.id } });

    const rows = await allRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].job).toBe("jobs.purge-organization");
  });

  it("does not touch the other organization's outbox rows", async () => {
    await insertOutboxRow(organizationEntry(world.orgB.id));

    await deletedSubscriber().run(deletedEvent(world.orgA.id));
    await prisma.organization.delete({ where: { id: world.orgA.id } });

    const rows = await allRows();
    expect(
      rows.filter((row) => row.organizationId === world.orgB.id),
    ).toHaveLength(1);
  });
});
