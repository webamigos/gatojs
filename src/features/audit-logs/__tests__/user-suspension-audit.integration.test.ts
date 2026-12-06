import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { emitEvent } from "@/shared/lib/events";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let orgA: { id: string };
let orgB: { id: string };
let admin: { id: string };
let target: { id: string };

beforeEach(async () => {
  await resetDatabase();
  admin = await createUser({ email: "admin@a.example", role: "admin" });
  target = await createUser({ email: "target@a.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: target.id, role: "member" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("audit-logs rows from suspension events on real Postgres", () => {
  it("users.banned from org A writes one row visible in A and none in B", async () => {
    await emitEvent(
      { organizationId: orgA.id, actorUserId: admin.id, serviceMode: false },
      "users.banned",
      { userId: target.id, reason: "spam", expiresAt: null },
    );

    const rowsA = await prisma.auditLog.findMany({
      where: { organizationId: orgA.id },
    });
    const rowsB = await prisma.auditLog.findMany({
      where: { organizationId: orgB.id },
    });
    expect(rowsB).toHaveLength(0);
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0]).toMatchObject({
      action: "user.suspended",
      entityType: "user",
      entityId: target.id,
      userId: admin.id,
      serviceMode: false,
      newData: { reason: "spam", expiresAt: null },
    });
  });

  it.each([
    ["users.unbanned", "user.unsuspended"],
    ["users.sessions-revoked", "user.sessions_revoked"],
    ["users.password-reset-sent", "user.password_reset_sent"],
  ] as const)(
    "%s from a service-mode origin in org B writes %s only in B",
    async (name, action) => {
      await emitEvent(
        { organizationId: orgB.id, actorUserId: admin.id, serviceMode: true },
        name,
        { userId: target.id },
      );

      expect(
        await prisma.auditLog.count({ where: { organizationId: orgA.id } }),
      ).toBe(0);
      const rowsB = await prisma.auditLog.findMany({
        where: { organizationId: orgB.id },
      });
      expect(rowsB).toHaveLength(1);
      expect(rowsB[0]).toMatchObject({
        action,
        entityType: "user",
        entityId: target.id,
        serviceMode: true,
      });
      expect(
        await withoutTenantScope("test assertion", () =>
          prisma.auditLog.count(),
        ),
      ).toBe(1);
    },
  );
});
