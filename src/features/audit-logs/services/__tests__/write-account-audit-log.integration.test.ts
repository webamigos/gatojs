import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { testId } from "@/test/ids";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { writeAuditLog } from "../write-audit-log";

let alice: { id: string };
let bob: { id: string };
let carol: { id: string };

function accountRows() {
  return prisma.accountAuditLog.findMany({
    omit: { id: true, createdAt: true },
    orderBy: { action: "asc" },
  });
}

function organizationRowCount(): Promise<number> {
  return withoutTenantScope("test assertion", () => prisma.auditLog.count());
}

beforeEach(async () => {
  await resetDatabase();
  alice = await createUser({ email: "alice@a.example" });
  bob = await createUser({ email: "bob@b.example" });
  carol = await createUser({ email: "carol@c.example" });
  for (const [name, user] of [
    ["Org A", alice],
    ["Org B", bob],
  ] as const) {
    await createOrganization({
      name,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: user.id, role: "owner" }],
    });
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("account audit rows on a real database", () => {
  it("stores a redacted row with the defaults under a UUIDv7 id and no organization row", async () => {
    await writeAuditLog({
      organizationId: null,
      subjectUserId: alice.id,
      actorUserId: alice.id,
      action: "x.y",
      newData: { password: "p" },
    });

    expect(await accountRows()).toEqual([
      {
        subjectUserId: alice.id,
        actorUserId: alice.id,
        impersonatedBy: null,
        action: "x.y",
        oldData: null,
        newData: { password: "[REDACTED]" },
        channel: "WEB",
      },
    ]);
    const { id, createdAt } = await prisma.accountAuditLog.findFirstOrThrow();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(createdAt).toBeInstanceOf(Date);
    expect(await organizationRowCount()).toBe(0);
  });

  it("an organization event adds no account row", async () => {
    const organization = await prisma.organization.findFirstOrThrow({
      where: { name: "Org A" },
    });

    await writeAuditLog({
      organizationId: organization.id,
      actorUserId: alice.id,
      action: "member.role_changed",
      entityType: "member",
      entityId: "mem-1",
      oldData: { role: "member" },
      newData: { role: "admin" },
    });

    expect(
      await prisma.auditLog.findMany({
        where: { organizationId: organization.id },
        omit: { id: true, createdAt: true },
      }),
    ).toEqual([
      {
        organizationId: organization.id,
        userId: alice.id,
        action: "member.role_changed",
        entityType: "member",
        entityId: "mem-1",
        oldData: { role: "member" },
        newData: { role: "admin" },
        channel: "WEB",
        credentialId: null,
        correlationId: null,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    expect(await accountRows()).toEqual([]);
  });

  it("erasing a user removes the rows about them and only clears the actor of the rows they made about others", async () => {
    for (const [subject, actor, action] of [
      [carol, carol, "a.about-carol"],
      [carol, bob, "b.about-carol-by-bob"],
      [alice, carol, "c.about-alice-by-carol"],
      [alice, bob, "d.about-alice-by-bob"],
    ] as const) {
      await writeAuditLog({
        organizationId: null,
        subjectUserId: subject.id,
        actorUserId: actor.id,
        action,
      });
    }

    await prisma.user.delete({ where: { id: carol.id } });

    const rows = await accountRows();
    expect(
      rows.map(({ subjectUserId, actorUserId, action }) => ({
        subjectUserId,
        actorUserId,
        action,
      })),
    ).toEqual([
      {
        subjectUserId: alice.id,
        actorUserId: null,
        action: "c.about-alice-by-carol",
      },
      {
        subjectUserId: alice.id,
        actorUserId: bob.id,
        action: "d.about-alice-by-bob",
      },
    ]);
  });

  it("has a full index that starts with the actor, so erasing a user finds the rows they made", async () => {
    const leadingColumns = await prisma.$queryRaw<{ column: string }[]>`
      SELECT attribute.attname::text AS "column"
      FROM pg_index AS index
      JOIN pg_attribute AS attribute
        ON attribute.attrelid = index.indrelid
        AND attribute.attnum = index.indkey[0]
      WHERE index.indrelid = 'account_audit_logs'::regclass
        AND index.indisvalid
        AND index.indpred IS NULL
    `;

    expect(leadingColumns).toContainEqual({ column: "actor_user_id" });
  });

  it("the impersonator id stays after that administrator is deleted", async () => {
    await writeAuditLog({
      organizationId: null,
      subjectUserId: alice.id,
      actorUserId: alice.id,
      impersonatedBy: bob.id,
      action: "x.y",
    });

    await prisma.user.delete({ where: { id: bob.id } });

    expect(await accountRows()).toMatchObject([{ impersonatedBy: bob.id }]);
  });

  it("a row about an unknown user is refused", async () => {
    await expect(
      writeAuditLog({
        organizationId: null,
        subjectUserId: testId("nobody"),
        actorUserId: alice.id,
        action: "x.y",
      }),
    ).rejects.toMatchObject({ code: "P2003" });

    expect(await accountRows()).toEqual([]);
    expect(await organizationRowCount()).toBe(0);
  });
});
